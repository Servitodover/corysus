import os
from pathlib import Path
import oracledb
import pandas as pd
import psycopg2
from psycopg2.extras import execute_values
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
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
    if not password or password == "TU_CONTRASEÑA_REAL_AQUI":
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

def sincronizar_cedenar(fecha_ini: str, fecha_fin: str):
    with get_pg_conn() as pg_conn:
        zonas_df = query_pg_df(
            pg_conn,
            "SELECT id::text AS zona_id, empresa_id::text AS empresa_id, operating_zone_id_oracle FROM public.zonas WHERE activa = TRUE AND operating_zone_id_oracle IS NOT NULL"
        )
        cuadrillas_df = query_pg_df(
            pg_conn,
            "SELECT id::text AS cuadrilla_id, zona_id::text AS zona_id, operating_unit_id_oracle FROM public.cuadrillas WHERE activa = TRUE AND operating_unit_id_oracle IS NOT NULL"
        )

    if zonas_df.empty or cuadrillas_df.empty:
        raise ValueError("Verifica que Tumaco (332) y sus cuadrillas estén insertadas en Supabase.")

    zonas_oracle = [str(int(z)) for z in zonas_df["operating_zone_id_oracle"].unique()]
    cuadrillas_oracle = [str(int(c)) for c in cuadrillas_df["operating_unit_id_oracle"].unique()]

    sql_path = BASE_DIR / "sql" / "oracle_cedenar.sql"
    sql_template = sql_path.read_text(encoding="utf-8").strip().rstrip(";")
    sql_oracle = (
        sql_template
        .replace("__ZONAS_PLACEHOLDER__", ", ".join(zonas_oracle))
        .replace("__CUADRILLAS_PLACEHOLDER__", ", ".join(cuadrillas_oracle))
    )

    print(f"Extrayendo datos de Oracle CEDENAR | Zonas: {zonas_oracle} | Rango: {fecha_ini} a {fecha_fin}...")
    with get_oracle_conn() as ora_conn:
        with ora_conn.cursor() as cursor:
            cursor.arraysize = 5000
            cursor.execute(sql_oracle, {"fecha_ini": fecha_ini, "fecha_fin": fecha_fin})
            cols = [c[0].lower() for c in cursor.description]
            rows = cursor.fetchall()

    if not rows:
        print("No se encontraron órdenes para el rango consultado.")
        return

    df = pd.DataFrame(rows, columns=cols).drop_duplicates(subset=["order_id"], keep="last")

    # Cruzar UUIDs de empresa, zona y cuadrilla desde Supabase
    df = df.merge(
        zonas_df,
        left_on="operating_zone_id",
        right_on="operating_zone_id_oracle",
        how="inner"
    ).drop(columns=["operating_zone_id_oracle"])

    df = df.merge(
        cuadrillas_df[["cuadrilla_id", "zona_id", "operating_unit_id_oracle"]],
        left_on=["zona_id", "operating_unit_id"],
        right_on=["zona_id", "operating_unit_id_oracle"],
        how="left"
    ).drop(columns=["operating_unit_id_oracle"])

    columnas = list(df.columns)
    # Limpieza celda por celda: convierte pd.NaT / np.nan a None y pd.Timestamp a datetime nativo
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

    with get_pg_conn() as pg_conn:
        with pg_conn.cursor() as cur:
            execute_values(cur, insert_sql, valores, page_size=1000)
        pg_conn.commit()

    print(f"Sincronización completada: {len(valores)} órdenes de Tumaco cargadas/actualizadas en Supabase.")

if __name__ == "__main__":
    sincronizar_cedenar("25/11/2026", "04/12/2026")