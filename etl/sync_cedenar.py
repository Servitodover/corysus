import os
import re
import sys
import time
import socket
import subprocess
import winsound
import tkinter as tk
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

# ID numérico único (64-bit) para el advisory lock distribuido en PostgreSQL.
# Si otra máquina o proceso en la misma máquina intenta correr el ETL,
# Supabase/PostgreSQL rechazará la segunda ejecución sin tocar las tablas.
ADVISORY_LOCK_KEY = 702202601


def extraer_host_puerto_oracle(dsn: str):
    """Extrae el host/IP y puerto desde ORACLE_DSN (soporta formato host:puerto/servicio o TNS)."""
    if not dsn:
        return None, 1521

    # Formato estándar Easy Connect: 10.x.x.x:1521/servicio
    match_easy = re.search(r"([a-zA-Z0-9\.\-_]+):(\d+)", dsn)
    if match_easy:
        return match_easy.group(1), int(match_easy.group(2))

    # Formato TNS completo: (HOST = 10.x.x.x)...(PORT = 1521)
    match_host = re.search(r"HOST\s*=\s*([^\)\s]+)", dsn, re.IGNORECASE)
    match_port = re.search(r"PORT\s*=\s*(\d+)", dsn, re.IGNORECASE)
    if match_host:
        puerto = int(match_port.group(1)) if match_port else 1521
        return match_host.group(1), puerto

    return None, 1521


def reproducir_alarma_sonora():
    """Emite una secuencia de tonos de alerta audibles en Windows."""
    try:
        for _ in range(3):
            winsound.Beep(1200, 350)
            winsound.Beep(850, 350)
    except Exception:
        winsound.MessageBeep(winsound.MB_ICONHAND)


def mostrar_alerta_visual_grande(titulo: str, detalle: str):
    """Muestra una ventana emergente grande, roja y siempre visible encima de todo."""
    try:
        root = tk.Tk()
        root.title(titulo)
        root.configure(bg="#990000")
        root.attributes("-topmost", True)
        root.resizable(False, False)

        ancho, alto = 760, 420
        x = (root.winfo_screenwidth() // 2) - (ancho // 2)
        y = (root.winfo_screenheight() // 2) - (alto // 2)
        root.geometry(f"{ancho}x{alto}+{x}+{y}")

        frame = tk.Frame(root, bg="#990000", padx=30, pady=25)
        frame.pack(expand=True, fill="both")

        lbl_icono = tk.Label(
            frame,
            text="⚠️ ALERTA CRÍTICA DE VPN ⚠️",
            font=("Segoe UI", 24, "bold"),
            fg="#FFFF00",
            bg="#990000"
        )
        lbl_icono.pack(pady=(0, 15))

        lbl_mensaje = tk.Label(
            frame,
            text=detalle,
            font=("Segoe UI", 16, "bold"),
            fg="#FFFFFF",
            bg="#990000",
            wraplength=680,
            justify="center"
        )
        lbl_mensaje.pack(pady=(0, 25))

        btn_cerrar = tk.Button(
            frame,
            text="ENTENDIDO (CERRAR ALERTA)",
            font=("Segoe UI", 14, "bold"),
            bg="#FFFFFF",
            fg="#990000",
            activebackground="#DDDDDD",
            padx=20,
            pady=10,
            cursor="hand2",
            command=root.destroy
        )
        btn_cerrar.pack()

        root.lift()
        root.focus_force()
        root.mainloop()
    except Exception as e:
        logging.error(f"No se pudo abrir la ventana visual de alerta: {e}")


def verificar_vpn_y_oracle():
    """Valida que OpenVPN tenga el túnel activo y haya conexión hacia Oracle antes de iniciar."""
    salida_procesos = subprocess.check_output(
        'tasklist /FI "IMAGENAME eq openvpn.exe"',
        shell=True,
        encoding="cp850",
        errors="ignore"
    )
    if "openvpn.exe" not in salida_procesos.lower():
        motivo = (
            "LA VPN (OPENVPN GUI) NO ESTÁ CONECTADA.\n\n"
            "El túnel VPN está cerrado o desconectado.\n"
            "Conecta el perfil en OpenVPN GUI para reanudar la sincronización de Cedenar."
        )
        logging.error("ABORTADO: OpenVPN (openvpn.exe) no está activo.")
        reproducir_alarma_sonora()
        mostrar_alerta_visual_grande("ERROR DE CONEXIÓN VPN - SYNC CEDENAR", motivo)
        sys.exit(1)

    dsn = os.getenv("ORACLE_DSN", "")
    host_oracle, puerto_oracle = extraer_host_puerto_oracle(dsn)
    if host_oracle:
        try:
            with socket.create_connection((host_oracle, puerto_oracle), timeout=5):
                pass
        except (socket.timeout, ConnectionRefusedError, OSError):
            motivo = (
                f"SIN ACCESO AL SERVIDOR ORACLE ({host_oracle}:{puerto_oracle}).\n\n"
                "OpenVPN está abierto, pero el túnel no responde o cayó la red.\n"
                "Verifica la conexión VPN y el acceso a Cedenar."
            )
            logging.error(f"ABORTADO: No hay respuesta TCP desde {host_oracle}:{puerto_oracle}.")
            reproducir_alarma_sonora()
            mostrar_alerta_visual_grande("FALLO DE TÚNEL ORACLE - SYNC CEDENAR", motivo)
            sys.exit(1)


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


def adquirir_advisory_lock(lock_conn) -> bool:
    """
    Intenta adquirir un advisory lock exclusivo a nivel de sesión en PostgreSQL.
    Coordina múltiples máquinas y procesos concurrentes usando Supabase como árbitro.
    El lock se libera explícitamente al finalizar o automáticamente si la conexión cae.
    """
    with lock_conn.cursor() as cur:
        cur.execute("SELECT pg_try_advisory_lock(%s);", (ADVISORY_LOCK_KEY,))
        return bool(cur.fetchone()[0])


def liberar_advisory_lock(lock_conn):
    """Libera explícitamente el advisory lock en PostgreSQL."""
    try:
        with lock_conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_unlock(%s);", (ADVISORY_LOCK_KEY,))
    except Exception as e:
        logging.warning(f"No se pudo liberar explícitamente el advisory lock (se liberará al cerrar sesión): {e}")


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


def normalizar_texto_limpio(val):
    if val is None or pd.isna(val):
        return None
    limpio = re.sub(r"\s+", " ", str(val).strip())
    return limpio or None


def _clasificar_actividad_pago(row) -> str:
    folio = normalizar_texto_limpio(row.get("actividad_folio")) or ""
    desc = normalizar_texto_limpio(row.get("actividad_desc")) or ""
    texto = f"{folio} {desc}".upper()
    if "RECONEX" in texto or "RECO" in folio.upper():
        return "RECONEXION"
    if "VISITA" in texto or "RECUPE" in texto:
        return "VISITA"
    if "SEGUIM" in texto:
        return "SEGUIMIENTO"
    if "SUSPEN" in texto:
        return "SUSPENSION"
    return "OTRA"


def organizar_pagos_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    """
    Evita duplicación de pagos antes del UPSERT:
    - Reconexiones quedan en 0 para no duplicar recaudo.
    - Pagos repetidos con la misma (zona_id, producto, fecha_pago_dia, valor_pago)
      se conservan únicamente en la orden más cercana a la fecha del pago.
    """
    if df.empty or "valor_pago" not in df.columns:
        return df

    df = df.copy()
    df["valor_pago"] = pd.to_numeric(df["valor_pago"], errors="coerce").fillna(0.0)
    if "valor_financiado" in df.columns:
        df["valor_financiado"] = pd.to_numeric(df["valor_financiado"], errors="coerce").fillna(0.0)

    tipos = df.apply(_clasificar_actividad_pago, axis=1)

    # 1. Cero en reconexiones
    mask_rec = tipos == "RECONEXION"
    df.loc[mask_rec, "valor_pago"] = 0.0
    if "valor_financiado" in df.columns:
        df.loc[mask_rec, "valor_financiado"] = 0.0

    # 2. Deduplicar pagos repetidos por (zona_id, producto, fecha_pago_dia, valor_pago)
    if "producto" in df.columns:
        fecha_pago_series = (
            pd.to_datetime(df["fecha_pago"], errors="coerce")
            if "fecha_pago" in df.columns
            else pd.Series(pd.NaT, index=df.index)
        )

        ref_col = None
        for cand in ("fecha_legalizacion", "final_ejecucion", "fecha_cambio_estado", "fecha_asignacion"):
            if cand in df.columns:
                ref_col = cand
                break

        grupos_pago = {}
        for idx in df.index:
            if tipos.at[idx] == "RECONEXION":
                continue
            monto = float(df.at[idx, "valor_pago"] or 0.0)
            if monto <= 0:
                continue
            prod = df.at[idx, "producto"]
            if pd.isna(prod) or str(prod).strip() == "":
                continue

            fp = fecha_pago_series.at[idx]
            ref_dt = pd.to_datetime(df.at[idx, ref_col], errors="coerce") if ref_col else pd.NaT
            if pd.notna(fp):
                f_clave = fp.strftime("%Y-%m-%d")
            elif pd.notna(ref_dt):
                f_clave = ref_dt.strftime("%Y-%m-%d")
            else:
                f_clave = "SIN_FECHA"

            zona_k = df.at[idx, "zona_id"] if "zona_id" in df.columns else ""
            key = (zona_k, str(prod).strip(), f_clave, round(monto, 2))
            grupos_pago.setdefault(key, []).append(idx)

        ajustados = 0
        for (_, _, f_clave, _), idxs in grupos_pago.items():
            if len(idxs) <= 1:
                continue

            fp_ref = pd.to_datetime(f_clave, errors="coerce")

            def _score_cercania(i):
                dt_ord = pd.to_datetime(df.at[i, ref_col], errors="coerce") if ref_col else pd.NaT
                if pd.notna(fp_ref) and pd.notna(dt_ord):
                    diff = abs((dt_ord - fp_ref).total_seconds())
                    no_anterior = 0 if dt_ord >= fp_ref else 1
                else:
                    diff = float("inf")
                    no_anterior = 1
                prioridad_tipo = 0 if tipos.at[i] in ("SUSPENSION", "SEGUIMIENTO") else 1
                oid = int(df.at[i, "order_id"]) if pd.notna(df.at[i, "order_id"]) else 0
                return (no_anterior, diff, prioridad_tipo, -oid)

            ganador = min(idxs, key=_score_cercania)
            for i in idxs:
                if i != ganador:
                    df.at[i, "valor_pago"] = 0.0
                    ajustados += 1

        if ajustados:
            logging.info(
                f"Organización de pagos: se limpiaron {ajustados} pago(s) duplicado(s) "
                "conservando solo la orden más cercana a la fecha del pago."
            )

    return df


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


def sincronizar_cedenar(pg_conn):
    ahora_bogota = datetime.now(BOGOTA_TZ)
    hoy = ahora_bogota.date()
    fecha_fin_str = (hoy + timedelta(days=1)).strftime("%d/%m/%Y")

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

    with get_oracle_conn() as ora_conn:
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

            if "desunidad" in df.columns:
                df["desunidad"] = df["desunidad"].apply(normalizar_texto_limpio)
            if "nombre_tecnico" in df.columns:
                df["nombre_tecnico"] = df["nombre_tecnico"].apply(normalizar_texto_limpio)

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

            df = organizar_pagos_dataframe(df)

            auditar_cambios_oracle_vs_pg(pg_conn, df)

            columnas = list(df.columns)
            valores = [
                tuple(limpiar_valor(val) for val in row)
                for row in df.itertuples(index=False, name=None)
            ]

            cols_actualizables = [c for c in columnas if c not in COLS_PROTEGIDAS_P005]
            update_cols = [
                f"{c} = EXCLUDED.{c}" for c in cols_actualizables
            ] + ["actualizado_en = NOW()"]

            condicion_cambio = " OR ".join(
                f"public.ordenes_operativas.{c} IS DISTINCT FROM EXCLUDED.{c}"
                for c in cols_actualizables
            )

            insert_sql = f"""
                INSERT INTO public.ordenes_operativas ({', '.join(columnas)})
                VALUES %s
                ON CONFLICT (order_id) DO UPDATE SET {', '.join(update_cols)}
                WHERE {condicion_cambio};
            """

            batch_size = 250
            with pg_conn.cursor() as cur:
                for i in range(0, len(valores), batch_size):
                    lote = valores[i:i + batch_size]
                    execute_values(cur, insert_sql, lote, page_size=batch_size)
                    pg_conn.commit()
                    if i + batch_size < len(valores):
                        time.sleep(0.5)

            logging.info(
                f"Completado: {len(valores)} órdenes procesadas (lotes de {batch_size}) "
                f"para {list(grupo_zonas['zona_nombre'])}."
            )


if __name__ == "__main__":
    pg_conn = None
    lock_adquirido = False
    try:
        pg_conn = get_pg_conn()
        pg_conn.autocommit = False

        if not adquirir_advisory_lock(pg_conn):
            logging.warning(
                "Ya hay otra sincronización de Cedenar en curso (esta u otra máquina). "
                "Se omite esta ejecución."
            )
            sys.exit(0)

        lock_adquirido = True
        pg_conn.commit()
        logging.info(
            f"Advisory lock ({ADVISORY_LOCK_KEY}) adquirido. "
            "Iniciando validación y sincronización..."
        )

        verificar_vpn_y_oracle()
        sincronizar_cedenar(pg_conn)
    finally:
        if pg_conn is not None:
            if lock_adquirido:
                liberar_advisory_lock(pg_conn)
            pg_conn.close()


