import os
import logging
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import oracledb
import pandas as pd
import psycopg2
from psycopg2.extras import execute_values
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
LOG_DIR = BASE_DIR / "logs"
LOG_DIR.mkdir(exist_ok=True)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[
        logging.FileHandler(LOG_DIR / "sync_cedenar.log", encoding="utf-8"),
        logging.StreamHandler()
    ]
)

load_dotenv(dotenv_path=BASE_DIR / ".env")
oracledb.defaults.program = "SQLDeveloper"

BOGOTA_TZ = ZoneInfo("America/Bogota")
COLS_PROTEGIDAS_P005 = {"order_id", "impreso_p005", "fecha_impresion_p005", "acta_p005_id"}


def get_oracle_conn():
    conn = oracledb.connect(
        user=os.getenv("ORACLE_USER"),
        password=os.getenv("ORACLE_PASSWORD"),
        dsn=os.getenv("ORACLE_DSN")
    )
    conn.module = "SQL Developer"
    return conn


def get_pg_conn():
    password = os.getenv("SUPABASE_DB_PASSWORD")
    if not password:
        raise ValueError("Debes configurar SUPABASE_DB_PASSWORD en el archivo F:\\corysus\\.env")

    return psycopg2.connect(
        host=os.getenv("SUPABASE_DB_HOST", "aws-0-us-east-2.pooler.supabase.com"),
        port=int(os.getenv("SUPABASE_DB_PORT", 5432)),
        dbname=os.getenv("SUPABASE_DB_NAME", "postgres"),
        user=os.getenv("SUPABASE_DB_USER", "postgres.idlbvlhcwuvnwkywdnut"),
        password=password,
        sslmode="require"
    )


def query_pg_df(pg_conn, sql: str, params=None) -> pd.DataFrame:
    with pg_conn.cursor() as cur:
        cur.execute(sql, params)
        cols = [desc[0] for desc in cur.description]
        rows = cur.fetchall()
    return pd.DataFrame(rows, columns=cols)


def limpiar_valor(val):
    if val is None or pd.isna(val):
        return None
    if isinstance(val, pd.Timestamp):
        return val.to_pydatetime()
    return val


def auditar_cambios_oracle_vs_pg(pg_conn, df_nuevo: pd.DataFrame):
    """Compara las órdenes traídas de Oracle con el estado actual en Supabase antes del UPSERT."""
    order_ids = [int(x) for x in df_nuevo["order_id"].dropna().unique()]
    if not order_ids:
        return

    actuales_df = query_pg_df(
        pg_conn,
        """
        SELECT
            order_id,
            operating_unit_id,
            desunidad,
            estado_orden,
            fecha_legalizacion,
            impreso_p005,
            acta_p005_id
        FROM public.ordenes_operativas
        WHERE order_id = ANY(%s)
        """,
        (order_ids,)
    )

    if actuales_df.empty:
        logging.info(f"Validación Oracle->PG: {len(order_ids)} órdenes nuevas (0 existentes previas).")
        return

    actuales_map = {int(r["order_id"]): r for _, r in actuales_df.iterrows()}

    nuevas = 0
    cambios_unidad = 0
    cambios_estado_o_leg = 0
    reasignadas_ya_impresas = []

    for _, row in df_nuevo.iterrows():
        oid = int(row["order_id"])
        prev = actuales_map.get(oid)
        if prev is None:
            nuevas += 1
            continue

        uni_nueva = int(row["operating_unit_id"]) if pd.notna(row.get("operating_unit_id")) else None
        uni_prev = int(prev["operating_unit_id"]) if pd.notna(prev.get("operating_unit_id")) else None
        des_nueva = str(row.get("desunidad") or "").strip()
        des_prev = str(prev.get("desunidad") or "").strip()

        cambio_uni = (uni_nueva != uni_prev) or (des_nueva != des_prev)
        if cambio_uni:
            cambios_unidad += 1
            if bool(prev.get("impreso_p005")):
                reasignadas_ya_impresas.append((oid, uni_prev, des_prev, uni_nueva, des_nueva))

        est_nuevo = str(row.get("estado_orden") or "").strip()
        est_prev = str(prev.get("estado_orden") or "").strip()
        leg_nueva = pd.Timestamp(row["fecha_legalizacion"]).isoformat() if pd.notna(row.get("fecha_legalizacion")) else None
        leg_prev = pd.Timestamp(prev["fecha_legalizacion"]).isoformat() if pd.notna(prev.get("fecha_legalizacion")) else None

        if (est_nuevo != est_prev) or (leg_nueva != leg_prev):
            cambios_estado_o_leg += 1

    logging.info(
        f"Validación Oracle->PG: {nuevas} nuevas | {len(actuales_map)} ya existentes | "
        f"{cambios_unidad} con cambio de cuadrilla/unidad | {cambios_estado_o_leg} con cambio de estado/legalización."
    )

    if reasignadas_ya_impresas:
        logging.warning(
            f"ALERTA AUDITORÍA P005: {len(reasignadas_ya_impresas)} orden(es) YA IMPRESAS cambiaron de cuadrilla en Oracle. "
            f"Ejemplos: {reasignadas_ya_impresas[:10]}"
        )


def sincronizar_cedenar():
    ahora_bogota = datetime.now(BOGOTA_TZ)
    hoy = ahora_bogota.date()
    # Mañana (hoy + 1 día) para que '< TO_DATE(:fecha_fin, DD/MM/YYYY)' cubra TODO el día de hoy hasta 23:59:59
    fecha_fin_str = (hoy + timedelta(days=1)).strftime("%d/%m/%Y")

    with get_pg_conn() as pg_conn:
        zonas_df = query_pg_df(pg_conn, """
            SELECT
                z.id::text AS zona_id,
                z.empresa_id::text AS empresa_id,
                z.nombre AS zona_nombre,
                z.operating_zone_id_oracle,
                MIN(c.fecha_inicio) AS fecha_inicio
            FROM public.zonas z
            INNER JOIN public.empresas e ON e.id = z.empresa_id AND e.activa = TRUE
            INNER JOIN public.contratos c ON c.zona_id = z.id AND c.empresa_id = z.empresa_id AND c.activo = TRUE
            WHERE z.activa = TRUE
              AND z.operating_zone_id_oracle IS NOT NULL
            GROUP BY z.id, z.empresa_id, z.nombre, z.operating_zone_id_oracle
        """)

        cuadrillas_df = query_pg_df(pg_conn, """
            SELECT
                id::text AS cuadrilla_id,
                zona_id::text AS zona_id,
                operating_unit_id_oracle
            FROM public.cuadrillas
            WHERE activa = TRUE
              AND operating_unit_id_oracle IS NOT NULL
        """)

    if zonas_df.empty or cuadrillas_df.empty:
        logging.warning("No hay zonas con contratos activos o cuadrillas activas en Supabase.")
        return

    sql_path = BASE_DIR / "sql" / "oracle_cedenar.sql"
    sql_template = sql_path.read_text(encoding="utf-8").strip().rstrip(";")

    zonas_df["fecha_ini_str"] = zonas_df["fecha_inicio"].apply(
        lambda d: pd.to_datetime(d).strftime("%d/%m/%Y")
    )

    with get_oracle_conn() as ora_conn, get_pg_conn() as pg_conn:
        for fecha_ini_str, grupo_zonas in zonas_df.groupby("fecha_ini_str"):
            zonas_ids = set(grupo_zonas["zona_id"])
            cuadrillas_grupo = cuadrillas_df[cuadrillas_df["zona_id"].isin(zonas_ids)]

            if cuadrillas_grupo.empty:
                logging.warning(f"Sin cuadrillas activas para zonas: {list(grupo_zonas['zona_nombre'])}")
                continue

            zonas_oracle = [str(int(z)) for z in grupo_zonas["operating_zone_id_oracle"].unique()]
            cuadrillas_oracle = [str(int(c)) for c in cuadrillas_grupo["operating_unit_id_oracle"].unique()]

            sql_oracle = (
                sql_template
                .replace("__ZONAS_PLACEHOLDER__", ", ".join(zonas_oracle))
                .replace("__CUADRILLAS_PLACEHOLDER__", ", ".join(cuadrillas_oracle))
            )

            logging.info(
                f"Sincronizando Oracle -> Zonas: {list(grupo_zonas['zona_nombre'])} ({zonas_oracle}) | "
                f"Cuadrillas activas: {len(cuadrillas_oracle)} | Rango: {fecha_ini_str} hasta hoy ({hoy.strftime('%d/%m/%Y')})..."
            )

            with ora_conn.cursor() as cursor:
                cursor.arraysize = 5000
                cursor.execute(sql_oracle, {"fecha_ini": fecha_ini_str, "fecha_fin": fecha_fin_str})
                cols = [c[0].lower() for c in cursor.description]
                rows = cursor.fetchall()

            if not rows:
                logging.info(f"Sin órdenes encontradas para {list(grupo_zonas['zona_nombre'])}.")
                continue

            df = pd.DataFrame(rows, columns=cols).drop_duplicates(subset=["order_id"], keep="last")

            df = df.merge(
                grupo_zonas[["zona_id", "empresa_id", "operating_zone_id_oracle"]],
                left_on="operating_zone_id",
                right_on="operating_zone_id_oracle",
                how="inner"
            ).drop(columns=["operating_zone_id_oracle"])

            df = df.merge(
                cuadrillas_grupo[["cuadrilla_id", "zona_id", "operating_unit_id_oracle"]],
                left_on=["zona_id", "operating_unit_id"],
                right_on=["zona_id", "operating_unit_id_oracle"],
                how="left"
            ).drop(columns=["operating_unit_id_oracle"])

            auditar_cambios_oracle_vs_pg(pg_conn, df)

            columnas = list(df.columns)
            valores = [
                tuple(limpiar_valor(val) for val in row)
                for row in df.itertuples(index=False, name=None)
            ]

            update_cols = [
                f"{c} = EXCLUDED.{c}" for c in columnas if c not in COLS_PROTEGIDAS_P005
            ] + ["actualizado_en = NOW()"]

            insert_sql = f"""
                INSERT INTO public.ordenes_operativas ({', '.join(columnas)})
                VALUES %s
                ON CONFLICT (order_id) DO UPDATE SET {', '.join(update_cols)};
            """

            with pg_conn.cursor() as cur:
                execute_values(cur, insert_sql, valores, page_size=1000)
            pg_conn.commit()

            logging.info(f"Completado: {len(valores)} órdenes cargadas/actualizadas para {list(grupo_zonas['zona_nombre'])}.")


if __name__ == "__main__":
    sincronizar_cedenar()