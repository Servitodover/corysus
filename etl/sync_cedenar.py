import os
import logging
from datetime import datetime, timedelta
from pathlib import Path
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

def query_pg_df(pg_conn, sql: str) -> pd.DataFrame:
    with pg_conn.cursor() as cur:
        cur.execute(sql)
        cols = [desc[0] for desc in cur.description]
        rows = cur.fetchall()
    return pd.DataFrame(rows, columns=cols)

def limpiar_valor(val):
    if val is None or pd.isna(val):
        return None
    if isinstance(val, pd.Timestamp):
        return val.to_pydatetime()
    return val

def sincronizar_cedenar():
    hoy = datetime.now().date()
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

            columnas = list(df.columns)
            valores = [
                tuple(limpiar_valor(val) for val in row)
                for row in df.itertuples(index=False, name=None)
            ]

            update_cols = [f"{c} = EXCLUDED.{c}" for c in columnas if c != "order_id"] + ["actualizado_en = NOW()"]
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