import { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Calendar,
  BarChart3,
  Layers,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  CalendarRange
} from 'lucide-react';
import { exportarInformeEditable } from '../utils/exportarInformeEditable';

const BOGOTA_TZ = 'America/Bogota';

const formatoCOP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
});

const MESES = [
  { value: '01', label: 'Enero' },
  { value: '02', label: 'Febrero' },
  { value: '03', label: 'Marzo' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Mayo' },
  { value: '06', label: 'Junio' },
  { value: '07', label: 'Julio' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' }
];

function obtenerHoyBogota() {
  const partes = new Intl.DateTimeFormat('es-CO', {
    timeZone: BOGOTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const anio = partes.find((p) => p.type === 'year')?.value || '2026';
  const mes = partes.find((p) => p.type === 'month')?.value || '12';
  const dia = partes.find((p) => p.type === 'day')?.value || '31';
  return { anio, mes, dia };
}

function rangoMes(anio, mesStr) {
  const y = Number(anio);
  const m = Number(mesStr);
  const inicio = `${y}-${String(m).padStart(2, '0')}-01`;
  const ultimoDia = new Date(y, m, 0).getDate();
  const fin = `${y}-${String(m).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;
  return { inicio, fin };
}

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function normalizarPeriodoMmYyyy(raw) {
  if (!raw) return '';
  const limpio = String(raw).trim().replace(/\s+/g, ' ');
  const mMesAnio = /^(\d{1,2})[\s\/\-](\d{4})$/.exec(limpio);
  if (mMesAnio) return `${mMesAnio[1].padStart(2, '0')} ${mMesAnio[2]}`;
  const mAnioMes = /^(\d{4})[\s\/\-](\d{1,2})$/.exec(limpio);
  if (mAnioMes) return `${mAnioMes[2].padStart(2, '0')} ${mAnioMes[1]}`;
  return limpio.toUpperCase();
}

function compararPeriodoAsc(a, b) {
  const parse = (p) => {
    const m = /^(\d{2})\s+(\d{4})$/.exec(String(p || '').trim());
    return m ? Number(m[2]) * 100 + Number(m[1]) : 999999;
  };
  const va = parse(a);
  const vb = parse(b);
  if (va !== vb) return va - vb;
  return String(a || '').localeCompare(String(b || ''), 'es');
}

function compararPeriodoDesc(a, b) {
  return compararPeriodoAsc(b, a);
}

function esOrdenAnulada(o) {
  const est = normalizarTexto(o?.estado_orden);
  const cau = normalizarTexto(o?.estado_causal);
  return est.includes('ANUL') || cau.includes('ANULAD');
}

function esReconexion(o) {
  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  return (
    folio.includes('RECONEX') ||
    folio.includes('RECO') ||
    desc.includes('RECONEX') ||
    desc.includes('RECO')
  );
}

function esSuspensionOSeguimiento(o) {
  if (esReconexion(o)) return false;
  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  return (
    folio.includes('SUSPEN') ||
    desc.includes('SUSPEN') ||
    folio.includes('SEGUIM') ||
    desc.includes('SEGUIM')
  );
}

function esSeguimiento(o) {
  const combinado = `${normalizarTexto(o?.actividad_folio)} ${normalizarTexto(o?.actividad_desc)}`;
  return combinado.includes('SEGUIM');
}

function esRural(o) {
  return normalizarTexto(o?.zona_geografica).includes('RURAL');
}

function esCuadrillaEspecial(unidad) {
  const u = normalizarTexto(unidad);
  return u.includes('ESPECIAL') || u.includes('CARTERA') || u.includes('SEGUIM');
}

function obtenerFechaReferencia(o) {
  return (
    o?.fecha_legalizacion ||
    o?.final_ejecucion ||
    o?.fecha_cambio_estado ||
    o?.fecha_asignacion ||
    null
  );
}

function obtenerFechaPagoRef(o) {
  return o?.fecha_pago || o?.fecha_aplicacion || null;
}

function fechaEnBogotaYmd(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const matchIso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (matchIso && !s.includes('T') && !s.includes('+') && !s.includes('Z')) {
    return matchIso[1];
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const y = partes.find((p) => p.type === 'year')?.value;
  const m = partes.find((p) => p.type === 'month')?.value;
  const day = partes.find((p) => p.type === 'day')?.value;
  return y && m && day ? `${y}-${m}-${day}` : '';
}

function obtenerPeriodoMesActa(o) {
  const per = normalizarPeriodoMmYyyy(o?.periodo_factura);
  if (per) return per.replace(/\s+/g, '-');
  const ymd = fechaEnBogotaYmd(obtenerFechaReferencia(o));
  if (!ymd) return 'SIN-PERIODO';
  const [yyyy, mm] = ymd.split('-');
  return `${mm}-${yyyy}`;
}

function obtenerPeriodoPagoMmYyyy(o) {
  const ymd = fechaEnBogotaYmd(obtenerFechaPagoRef(o));
  if (!ymd) return '';
  const [yyyy, mm] = ymd.split('-');
  return `${mm} ${yyyy}`;
}

function GraficoBarrasPct({ titulo, filas, colorClass = 'bg-emerald-500' }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">{titulo}</h4>
      {filas.length === 0 ? (
        <p className="text-xs text-slate-500">Sin datos en el rango seleccionado.</p>
      ) : (
        <div className="space-y-2.5">
          {filas.slice(0, 12).map((f) => {
            const pct = Math.max(0, Math.min(100, (f.valor || 0) * 100));
            return (
              <div key={f.unidad} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] gap-2">
                  <span className="text-slate-300 truncate" title={f.unidad}>
                    {f.unidad}
                  </span>
                  <span className="font-mono text-white font-semibold shrink-0">
                    {pct.toFixed(1)}%
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className={`${colorClass} h-2 rounded-full transition-all`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function GraficoPieArea({ urbanas, rurales, anuladas }) {
  const total = Math.max(1, urbanas + rurales + anuladas);
  const pUrb = (urbanas / total) * 100;
  const pRur = (rurales / total) * 100;
  const pAnu = (anuladas / total) * 100;

  const r = 42;
  const circ = 2 * Math.PI * r;
  const dashUrb = (pUrb / 100) * circ;
  const dashRur = (pRur / 100) * circ;
  const dashAnu = (pAnu / 100) * circ;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-center gap-5">
      <svg viewBox="0 0 120 120" className="w-28 h-28 shrink-0 -rotate-90">
        <circle cx="60" cy="60" r={r} fill="transparent" stroke="#1e293b" strokeWidth="16" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="transparent"
          stroke="#38bdf8"
          strokeWidth="16"
          strokeDasharray={`${dashUrb} ${circ}`}
          strokeDashoffset={0}
        />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="transparent"
          stroke="#f59e0b"
          strokeWidth="16"
          strokeDasharray={`${dashRur} ${circ}`}
          strokeDashoffset={-dashUrb}
        />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="transparent"
          stroke="#f43f5e"
          strokeWidth="16"
          strokeDasharray={`${dashAnu} ${circ}`}
          strokeDashoffset={-(dashUrb + dashRur)}
        />
      </svg>
      <div className="space-y-2 text-xs flex-1 w-full">
        <h4 className="font-bold uppercase tracking-wide text-slate-200">
          Distribución del Periodo
        </h4>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> Urbana efectiva
          </span>
          <strong className="font-mono text-white">
            {urbanas.toLocaleString('es-CO')} ({pUrb.toFixed(1)}%)
          </strong>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Rural efectiva
          </span>
          <strong className="font-mono text-white">
            {rurales.toLocaleString('es-CO')} ({pRur.toFixed(1)}%)
          </strong>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Anuladas / Fallos
          </span>
          <strong className="font-mono text-white">
            {anuladas.toLocaleString('es-CO')} ({pAnu.toFixed(1)}%)
          </strong>
        </div>
      </div>
    </div>
  );
}

export default function ModuloInformesActa({
  ordenes = [],
  zonaActiva,
  contratoActivo = null
}) {
  const hoyBogota = useMemo(() => obtenerHoyBogota(), []);
  const inicial = useMemo(
    () => rangoMes(hoyBogota.anio, hoyBogota.mes),
    [hoyBogota.anio, hoyBogota.mes]
  );

  const [plantilla, setPlantilla] = useState('ACTA_9'); // 'ACTA_9' | 'ACTIVIDADES'
  const [anioSel, setAnioSel] = useState(hoyBogota.anio);
  const [mesSel, setMesSel] = useState(hoyBogota.mes);
  const [fechaDesde, setFechaDesde] = useState(inicial.inicio);
  const [fechaHasta, setFechaHasta] = useState(inicial.fin);
  const [filtroPeriodo, setFiltroPeriodo] = useState(`${hoyBogota.mes} ${hoyBogota.anio}`);
  const [mostrarParams, setMostrarParams] = useState(false);
  const [mostrarBase, setMostrarBase] = useState(false);
  const [exportando, setExportando] = useState(false);

  const [diasHabiles, setDiasHabiles] = useState(21.5);
  const [factorNormal, setFactorNormal] = useState(36);
  const [factorEspecial, setFactorEspecial] = useState(12);
  const [factorRural, setFactorRural] = useState(2.13762759591693);

  function aplicarMes(nuevoAnio, nuevoMes) {
    const mesNorm = String(nuevoMes).padStart(2, '0');
    const anioNorm = String(nuevoAnio || hoyBogota.anio);
    setAnioSel(anioNorm);
    setMesSel(mesNorm);
    const { inicio, fin } = rangoMes(anioNorm, mesNorm);
    setFechaDesde(inicio);
    setFechaHasta(fin);
    setFiltroPeriodo(`${mesNorm} ${anioNorm}`);
  }

  useEffect(() => {
    const base = rangoMes(hoyBogota.anio, hoyBogota.mes);
    setAnioSel(hoyBogota.anio);
    setMesSel(hoyBogota.mes);
    setFechaDesde(base.inicio);
    setFechaHasta(base.fin);
    setFiltroPeriodo(`${hoyBogota.mes} ${hoyBogota.anio}`);
  }, [zonaActiva?.zona_id, contratoActivo?.id, hoyBogota.anio, hoyBogota.mes]);

  const periodosDisponibles = useMemo(() => {
    const set = new Set([`${hoyBogota.mes} ${hoyBogota.anio}`]);
    for (const o of ordenes) {
      const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
      const perPag = obtenerPeriodoPagoMmYyyy(o);
      if (perCar) set.add(perCar);
      if (perPag) set.add(perPag);
    }
    return ['TODOS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [ordenes, hoyBogota.mes, hoyBogota.anio]);

  const ordenesFiltradas = useMemo(() => {
    return ordenes.filter((o) => {
      if (filtroPeriodo !== 'TODOS') {
        const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
        const perPag = obtenerPeriodoPagoMmYyyy(o);
        const pago = esReconexion(o) ? 0 : Number(o?.valor_pago) || 0;
        const coincideCartera = perCar === filtroPeriodo;
        const coincidePago = perPag === filtroPeriodo && pago > 0;
        if (!coincideCartera && !coincidePago) return false;
      } else {
        const ymd = fechaEnBogotaYmd(obtenerFechaReferencia(o));
        if (!ymd && (fechaDesde || fechaHasta)) return false;
        if (fechaDesde && ymd < fechaDesde) return false;
        if (fechaHasta && ymd > fechaHasta) return false;
      }

      return true;
    });
  }, [ordenes, filtroPeriodo, fechaDesde, fechaHasta]);

  const { filasCuadrilla, desglosePeriodos, kpis, ultimoPeriodoCorte, esMultiperiodo } = useMemo(() => {
    const productosConPago = new Set();
    const productosConReconexion = new Set();
    const gruposSuspSeg = new Map();
    const efectivoPorOrden = new Map();
    const zonaFallback = String(zonaActiva?.zona_id || 'SIN_ZONA').trim();

    ordenesFiltradas.forEach((o, idx) => {
      if (esOrdenAnulada(o)) return;
      const idOrden = String(o?.order_id ?? idx);
      const prod =
        o?.producto !== null && o?.producto !== undefined ? String(o.producto).trim() : '';
      const esRec = esReconexion(o);
      const pagoRaw = esRec ? 0 : Number(o?.valor_pago) || 0;
      const fin = Number(o?.valor_financiado) || 0;
      const recBruto = pagoRaw + fin;
      const deuda = esRec ? 0 : Number(o?.valor_deuda) || 0;
      const mora = esRec ? 0 : Number(o?.saldo_mora) || 0;
      const carteraRef = deuda > 0 ? deuda : mora;

      if (prod && (pagoRaw > 0 || fin > 0)) productosConPago.add(prod);
      if (prod && esRec) {
        productosConReconexion.add(prod);
        return;
      }

      if (esSuspensionOSeguimiento(o)) {
        const zona = String(o?.zona_id || zonaFallback).trim();
        const periodo = obtenerPeriodoMesActa(o);
        const key = prod ? `Z_${zona}_PROD_${prod}_PER_${periodo}` : `ORD_${idOrden}`;
        if (!gruposSuspSeg.has(key)) gruposSuspSeg.set(key, []);
        gruposSuspSeg.get(key).push({
          o,
          idOrden,
          pago: pagoRaw,
          fin,
          rec: recBruto,
          carteraRef,
          esSeg: esSeguimiento(o)
        });
      } else {
        efectivoPorOrden.set(idOrden, {
          carteraRef,
          pago: pagoRaw,
          fin,
          rec: recBruto
        });
      }
    });

    for (const grupo of gruposSuspSeg.values()) {
      grupo.sort((a, b) => {
        const tA = new Date(obtenerFechaReferencia(a.o) || 0).getTime() || 0;
        const tB = new Date(obtenerFechaReferencia(b.o) || 0).getTime() || 0;
        if (tA !== tB) return tB - tA;
        if (a.esSeg !== b.esSeg) return b.esSeg ? 1 : -1;
        return Number(b.o?.order_id || 0) - Number(a.o?.order_id || 0);
      });

      const ganadora = grupo[0];
      const pago = Math.max(0, ...grupo.map((x) => x.pago));
      const fin = Math.max(0, ...grupo.map((x) => x.fin));

      efectivoPorOrden.set(ganadora.idOrden, {
        carteraRef: ganadora.carteraRef,
        pago,
        fin,
        rec: pago + fin
      });
    }

    // Desglose por período (MM YYYY) para evitar sumar carteras entre meses
    const mapaPeriodos = new Map();
    const asegurarPeriodo = (per) => {
      const clave = per || 'SIN-PERIODO';
      if (!mapaPeriodos.has(clave)) {
        mapaPeriodos.set(clave, {
          periodo: clave,
          ordenes: 0,
          cartera: 0,
          pagos: 0,
          financiado: 0,
          recaudado: 0,
          pctRecaudo: null
        });
      }
      return mapaPeriodos.get(clave);
    };

    const mapa = new Map();
    let totalUrb = 0;
    let totalRur = 0;
    let totalAnu = 0;
    let totalPagos = 0;
    let totalFinanciado = 0;
    let totalRecaudado = 0;

    ordenesFiltradas.forEach((o, idx) => {
      const idOrden = String(o?.order_id ?? idx);
      const unidad = String(o?.desunidad || 'SIN DESUNIDAD').trim() || 'SIN DESUNIDAD';
      if (!mapa.has(unidad)) {
        mapa.set(unidad, {
          unidad,
          esEspecial: esCuadrillaEspecial(unidad),
          totalSuspEjec: 0,
          urbEfectivas: 0,
          ruralEfectivas: 0,
          suspEfectivas: 0,
          reconPago: 0,
          anuladas: 0,
          carteraAnuladas: 0,
          carteraEntregada: 0,
          valorPagos: 0,
          valorFinanciado: 0,
          valorRecaudado: 0
        });
      }
      const acc = mapa.get(unidad);

      if (esOrdenAnulada(o)) {
        const deuda = Number(o?.valor_deuda) || 0;
        const mora = Number(o?.saldo_mora) || 0;
        const carteraAnu = deuda > 0 ? deuda : mora;
        acc.anuladas += 1;
        acc.carteraAnuladas += carteraAnu;
        totalAnu += 1;
        return;
      }

      const ef = efectivoPorOrden.get(idOrden) || { carteraRef: 0, pago: 0, fin: 0, rec: 0 };
      const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura) || 'SIN-PERIODO';
      const perPag = obtenerPeriodoPagoMmYyyy(o);

      const pCar = asegurarPeriodo(perCar);
      pCar.ordenes += 1;
      pCar.cartera += ef.carteraRef;
      pCar.financiado += ef.fin;
      if (ef.pago > 0) {
        const pPag = asegurarPeriodo(perPag || perCar);
        pPag.pagos += ef.pago;
      }

      const incluirCartera = filtroPeriodo === 'TODOS' || perCar === filtroPeriodo;
      const incluirPago = filtroPeriodo === 'TODOS' || perPag === filtroPeriodo;

      const deudaEfectiva = incluirCartera ? ef.carteraRef : 0;
      const pagoEfectivo = incluirPago ? ef.pago : 0;
      const finEfectivo = incluirCartera ? ef.fin : 0;

      if (esSuspensionOSeguimiento(o)) {
        acc.totalSuspEjec += 1;
        acc.carteraEntregada += deudaEfectiva;

        const rural = esRural(o);
        if (rural) {
          acc.ruralEfectivas += 1;
          totalRur += 1;
        } else {
          acc.urbEfectivas += 1;
          totalUrb += 1;
        }
        acc.suspEfectivas += 1;

        const prod =
          o?.producto !== null && o?.producto !== undefined ? String(o.producto).trim() : '';
        if (
          pagoEfectivo > 0 ||
          finEfectivo > 0 ||
          (prod && (productosConPago.has(prod) || productosConReconexion.has(prod)))
        ) {
          acc.reconPago += 1;
        }
      }

      acc.valorPagos += pagoEfectivo;
      acc.valorFinanciado += finEfectivo;
      acc.valorRecaudado += pagoEfectivo + finEfectivo;
      totalPagos += pagoEfectivo;
      totalFinanciado += finEfectivo;
      totalRecaudado += pagoEfectivo + finEfectivo;
    });

    const listaPeriodos = Array.from(mapaPeriodos.values()).sort((a, b) =>
      compararPeriodoAsc(a.periodo, b.periodo)
    );
    for (const p of listaPeriodos) {
      p.recaudado = p.pagos + p.financiado;
      p.pctRecaudo = p.cartera > 0 ? p.recaudado / p.cartera : null;
    }

    const multi = filtroPeriodo === 'TODOS' && listaPeriodos.length > 1;
    const ultimoPer = listaPeriodos.length > 0 ? listaPeriodos[listaPeriodos.length - 1] : null;

    const totalCarteraKpi = multi
      ? ultimoPer?.cartera || 0
      : listaPeriodos.reduce((s, p) => s + p.cartera, 0);

    const filas = Array.from(mapa.values()).sort(
      (a, b) => b.totalSuspEjec - a.totalSuspEjec || a.unidad.localeCompare(b.unidad, 'es')
    );

    const metaNormalTotal = (Number(diasHabiles) || 0) * (Number(factorNormal) || 0);

    return {
      filasCuadrilla: filas,
      desglosePeriodos: listaPeriodos,
      ultimoPeriodoCorte: ultimoPer,
      esMultiperiodo: multi,
      kpis: {
        totalOrdenes: ordenesFiltradas.length,
        totalUrb,
        totalRur,
        totalAnu,
        totalCartera: totalCarteraKpi,
        totalPagos,
        totalFinanciado,
        totalRecaudado,
        pctRecaudo: !multi && totalCarteraKpi > 0 ? totalRecaudado / totalCarteraKpi : null,
        metaNormalTotal
      }
    };
  }, [ordenesFiltradas, filtroPeriodo, diasHabiles, factorNormal, zonaActiva?.zona_id]);

  const totalesTabla = useMemo(() => {
    return filasCuadrilla.reduce(
      (acc, f) => {
        acc.urb += f.urbEfectivas;
        acc.rural += f.ruralEfectivas;
        acc.ejec += f.totalSuspEjec;
        acc.recon += f.reconPago;
        acc.cartera += f.carteraEntregada;
        acc.pagos += f.valorPagos;
        acc.fin += f.valorFinanciado;
        acc.recaudado += f.valorRecaudado;
        acc.anuladas += f.anuladas;
        return acc;
      },
      { urb: 0, rural: 0, ejec: 0, recon: 0, cartera: 0, pagos: 0, fin: 0, recaudado: 0, anuladas: 0 }
    );
  }, [filasCuadrilla]);

  const seriesEfectividad = useMemo(
    () =>
      filasCuadrilla.map((f) => ({
        unidad: f.unidad,
        valor: f.suspEfectivas > 0 ? f.reconPago / f.suspEfectivas : 0
      })),
    [filasCuadrilla]
  );

  const seriesRecaudo = useMemo(
    () =>
      filasCuadrilla.map((f) => ({
        unidad: f.unidad,
        valor: f.carteraEntregada > 0 ? f.valorRecaudado / f.carteraEntregada : 0
      })),
    [filasCuadrilla]
  );

  const seriesFallos = useMemo(
    () =>
      filasCuadrilla.map((f) => {
        const denom = f.totalSuspEjec + f.anuladas;
        return {
          unidad: f.unidad,
          valor: denom > 0 ? f.anuladas / denom : 0
        };
      }),
    [filasCuadrilla]
  );

  async function handleExportar() {
    setExportando(true);
    try {
      await exportarInformeEditable({
        zonaActiva,
        fechaDesde,
        fechaHasta,
        periodo: filtroPeriodo,
        contrato: contratoActivo?.numero_contrato || 'TODOS',
        filasCuadrilla,
        ordenesFiltradas,
        parametros: {
          diasHabiles,
          factorNormal,
          factorEspecial,
          factorRural
        }
      });
    } finally {
      setExportando(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Barra de filtros y exportación */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <BarChart3 size={18} className="text-blue-400" />
              Informes de Acta — {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-xs text-slate-400">
              Contrato comercial:{' '}
              <strong className="text-indigo-300">
                {contratoActivo
                  ? `${contratoActivo.numero_contrato} (${String(contratoActivo.fecha_inicio).slice(0, 10)} a ${String(contratoActivo.fecha_fin).slice(0, 10)})`
                  : 'Todos los contratos'}
              </strong>{' '}
              • Período: <strong className="text-slate-200">{filtroPeriodo}</strong> •{' '}
              {kpis.totalOrdenes.toLocaleString('es-CO')} órdenes base
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-800 p-1 border border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setPlantilla('ACTA_9')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  plantilla === 'ACTA_9' ? 'bg-blue-600 text-white' : 'text-slate-300'
                }`}
              >
                Acta 9 (Ejecución y Recaudo)
              </button>
              <button
                type="button"
                onClick={() => setPlantilla('ACTIVIDADES')}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  plantilla === 'ACTIVIDADES' ? 'bg-blue-600 text-white' : 'text-slate-300'
                }`}
              >
                Informe Actividades (Urb/Rur)
              </button>
            </div>

            <button
              type="button"
              onClick={() => setMostrarParams((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-2 rounded-lg cursor-pointer"
            >
              <SlidersHorizontal size={14} /> Parámetros
            </button>

            <button
              type="button"
              onClick={handleExportar}
              disabled={exportando || filasCuadrilla.length === 0}
              className="inline-flex items-center gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
            >
              <FileSpreadsheet size={15} />
              {exportando ? 'Generando...' : 'Exportar Excel Editable'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs pt-3 border-t border-slate-800">
          <div>
            <label className="block text-slate-400 mb-1">Período (MM YYYY)</label>
            <select
              value={filtroPeriodo}
              onChange={(e) => {
                const val = e.target.value;
                setFiltroPeriodo(val);
                const m = /^(\d{2})\s+(\d{4})$/.exec(val);
                if (m) {
                  setMesSel(m[1]);
                  setAnioSel(m[2]);
                  const r = rangoMes(m[2], m[1]);
                  setFechaDesde(r.inicio);
                  setFechaHasta(r.fin);
                }
              }}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {periodosDisponibles.map((p) => (
                <option key={p} value={p}>
                  {p === 'TODOS' ? 'Todos (cuenta de cobro)' : p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={12} /> Mes / Año
            </label>
            <div className="flex gap-1.5">
              <select
                value={mesSel}
                onChange={(e) => aplicarMes(anioSel, e.target.value)}
                className="w-1/2 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-white"
              >
                {MESES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="2020"
                max="2035"
                value={anioSel}
                onChange={(e) => aplicarMes(e.target.value || hoyBogota.anio, mesSel)}
                className="w-1/2 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Fecha inicio</label>
            <input
              type="date"
              value={fechaDesde}
              disabled={filtroPeriodo !== 'TODOS'}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Fecha fin</label>
            <input
              type="date"
              value={fechaHasta}
              disabled={filtroPeriodo !== 'TODOS'}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => aplicarMes(hoyBogota.anio, hoyBogota.mes)}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 cursor-pointer"
            >
              <RotateCcw size={13} /> Mes actual
            </button>
          </div>
        </div>

        {mostrarParams && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-slate-950/70 border border-slate-800 rounded-lg p-3">
            <div>
              <label className="block text-slate-400 mb-1">Días hábiles</label>
              <input
                type="number"
                step="0.5"
                value={diasHabiles}
                onChange={(e) => setDiasHabiles(Number(e.target.value) || 0)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Factor Cuadrilla Normal</label>
              <input
                type="number"
                step="1"
                value={factorNormal}
                onChange={(e) => setFactorNormal(Number(e.target.value) || 0)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Factor Cuadrilla Especial</label>
              <input
                type="number"
                step="1"
                value={factorEspecial}
                onChange={(e) => setFactorEspecial(Number(e.target.value) || 0)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Factor Ponderación Rural</label>
              <input
                type="number"
                step="0.01"
                value={factorRural}
                onChange={(e) => setFactorRural(Number(e.target.value) || 0)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-white font-mono"
              />
            </div>
          </div>
        )}
      </div>

      {/* Cuadro resumen por período (multiperíodo) */}
      {desglosePeriodos.length > 1 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-indigo-300 flex items-center gap-1.5">
              <CalendarRange size={15} /> Desglose por Período (sin sumar carteras entre meses)
            </span>
            <span className="text-slate-400">{desglosePeriodos.length} período(s)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/80 text-slate-300 uppercase">
                <tr>
                  <th className="p-2.5">Período</th>
                  <th className="p-2.5 text-right">Órdenes</th>
                  <th className="p-2.5 text-right">Cartera</th>
                  <th className="p-2.5 text-right">Caja (Pagos)</th>
                  <th className="p-2.5 text-right">Financiación</th>
                  <th className="p-2.5 text-right">Recaudado</th>
                  <th className="p-2.5 text-right">% Recaudo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {desglosePeriodos.map((p) => (
                  <tr key={p.periodo} className="hover:bg-slate-800/40">
                    <td className="p-2.5 font-mono text-indigo-300">{p.periodo}</td>
                    <td className="p-2.5 text-right font-mono">{p.ordenes}</td>
                    <td className="p-2.5 text-right font-mono text-amber-300">
                      {formatoCOP.format(p.cartera)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-emerald-300">
                      {formatoCOP.format(p.pagos)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-indigo-300">
                      {formatoCOP.format(p.financiado)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-emerald-400">
                      {formatoCOP.format(p.recaudado)}
                    </td>
                    <td className="p-2.5 text-right font-mono">
                      {p.pctRecaudo !== null ? `${(p.pctRecaudo * 100).toFixed(1)}%` : 'N/D'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Efectivas (Urb / Rur)</p>
          <p className="text-xl font-bold text-white font-mono mt-1">
            {(kpis.totalUrb + kpis.totalRur).toLocaleString('es-CO')}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Urb: {kpis.totalUrb.toLocaleString('es-CO')} • Rur: {kpis.totalRur.toLocaleString('es-CO')}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">
            {esMultiperiodo
              ? `Cartera (Corte ${ultimoPeriodoCorte?.periodo || '-'})`
              : 'Cartera Entregada'}
          </p>
          <p className="text-xl font-bold text-amber-300 font-mono mt-1">
            {formatoCOP.format(kpis.totalCartera)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Anuladas: {kpis.totalAnu}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Valor Recaudado</p>
          <p className="text-xl font-bold text-emerald-400 font-mono mt-1">
            {formatoCOP.format(kpis.totalRecaudado)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Caja: {formatoCOP.format(kpis.totalPagos)} • Fin.: {formatoCOP.format(kpis.totalFinanciado)}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">% Recaudo Periodo</p>
          <p className="text-xl font-bold text-cyan-400 font-mono mt-1">
            {kpis.pctRecaudo !== null ? `${(kpis.pctRecaudo * 100).toFixed(1)}%` : 'N/D'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {esMultiperiodo
              ? 'Ver por período arriba'
              : `Meta normal: ${kpis.metaNormalTotal.toFixed(0)} act.`}
          </p>
        </div>
      </div>

      {/* Gráficas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GraficoPieArea
          urbanas={kpis.totalUrb}
          rurales={kpis.totalRur}
          anuladas={kpis.totalAnu}
        />
        <GraficoBarrasPct
          titulo={
            plantilla === 'ACTA_9'
              ? 'Efectividad en Suspensión (Recon. / Susp.)'
              : 'Porcentaje de Recaudo por Cuadrilla'
          }
          filas={plantilla === 'ACTA_9' ? seriesEfectividad : seriesRecaudo}
          colorClass={plantilla === 'ACTA_9' ? 'bg-blue-500' : 'bg-emerald-500'}
        />
      </div>

      {plantilla === 'ACTA_9' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GraficoBarrasPct
            titulo="Porcentaje de Recaudo sobre Cartera"
            filas={seriesRecaudo}
            colorClass="bg-emerald-500"
          />
          <GraficoBarrasPct
            titulo="Porcentaje de Fallos / Anulaciones"
            filas={seriesFallos}
            colorClass="bg-rose-500"
          />
        </div>
      )}

      {/* Tabla principal */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm">
          {plantilla === 'ACTA_9'
            ? 'Cuadro Acta 9 — Ejecución, Efectividad y Recaudo por Unidad'
            : 'Informe de Actividades — Urbano / Rural, Pagos y Anuladas'}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/90 text-slate-300 uppercase">
              <tr>
                <th className="p-3">Unidad Operativa</th>
                <th className="p-3 text-right">Urb.</th>
                <th className="p-3 text-right">Rural</th>
                <th className="p-3 text-right">Total Ejec.</th>
                <th className="p-3 text-right">Recon. Pago</th>
                <th className="p-3 text-right">% Efect.</th>
                <th className="p-3 text-right">Cartera</th>
                <th className="p-3 text-right">Caja</th>
                <th className="p-3 text-right">Financ.</th>
                <th className="p-3 text-right">Recaudado</th>
                <th className="p-3 text-right">% Recaudo</th>
                <th className="p-3 text-right">Anuladas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filasCuadrilla.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-6 text-center text-slate-400">
                    No hay órdenes en el rango seleccionado.
                  </td>
                </tr>
              ) : (
                filasCuadrilla.map((f) => {
                  const pctEf = f.suspEfectivas > 0 ? (f.reconPago / f.suspEfectivas) * 100 : 0;
                  const pctRec =
                    f.carteraEntregada > 0 ? (f.valorRecaudado / f.carteraEntregada) * 100 : 0;
                  return (
                    <tr key={f.unidad} className="hover:bg-slate-800/40">
                      <td className="p-3 font-medium text-white whitespace-nowrap">{f.unidad}</td>
                      <td className="p-3 text-right font-mono">{f.urbEfectivas}</td>
                      <td className="p-3 text-right font-mono">{f.ruralEfectivas}</td>
                      <td className="p-3 text-right font-mono font-semibold text-blue-300">
                        {f.totalSuspEjec}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-300">{f.reconPago}</td>
                      <td className="p-3 text-right font-mono">{pctEf.toFixed(1)}%</td>
                      <td className="p-3 text-right font-mono text-amber-300 whitespace-nowrap">
                        {formatoCOP.format(f.carteraEntregada)}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-300 whitespace-nowrap">
                        {formatoCOP.format(f.valorPagos)}
                      </td>
                      <td className="p-3 text-right font-mono text-indigo-300 whitespace-nowrap">
                        {formatoCOP.format(f.valorFinanciado)}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-400 whitespace-nowrap">
                        {formatoCOP.format(f.valorRecaudado)}
                      </td>
                      <td className="p-3 text-right font-mono">{pctRec.toFixed(1)}%</td>
                      <td className="p-3 text-right font-mono text-rose-400">{f.anuladas}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filasCuadrilla.length > 0 && (
              <tfoot className="bg-slate-800/70 font-bold text-xs text-white">
                <tr>
                  <td className="p-3">TOTAL GENERAL</td>
                  <td className="p-3 text-right font-mono">{totalesTabla.urb}</td>
                  <td className="p-3 text-right font-mono">{totalesTabla.rural}</td>
                  <td className="p-3 text-right font-mono text-blue-300">{totalesTabla.ejec}</td>
                  <td className="p-3 text-right font-mono text-emerald-300">{totalesTabla.recon}</td>
                  <td className="p-3 text-right font-mono">
                    {totalesTabla.ejec > 0
                      ? `${((totalesTabla.recon / totalesTabla.ejec) * 100).toFixed(1)}%`
                      : '0.0%'}
                  </td>
                  <td className="p-3 text-right font-mono text-amber-300 whitespace-nowrap">
                    {formatoCOP.format(totalesTabla.cartera)}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-300 whitespace-nowrap">
                    {formatoCOP.format(totalesTabla.pagos)}
                  </td>
                  <td className="p-3 text-right font-mono text-indigo-300 whitespace-nowrap">
                    {formatoCOP.format(totalesTabla.fin)}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-400 whitespace-nowrap">
                    {formatoCOP.format(totalesTabla.recaudado)}
                  </td>
                  <td className="p-3 text-right font-mono">
                    {totalesTabla.cartera > 0
                      ? `${((totalesTabla.recaudado / totalesTabla.cartera) * 100).toFixed(1)}%`
                      : '0.0%'}
                  </td>
                  <td className="p-3 text-right font-mono text-rose-400">{totalesTabla.anuladas}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Respaldo de datos base filtrados */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setMostrarBase((v) => !v)}
          className="w-full p-4 flex items-center justify-between text-left text-sm font-semibold hover:bg-slate-800/40 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Layers size={16} className="text-amber-400" />
            Datos base del rango ({ordenesFiltradas.length.toLocaleString('es-CO')} órdenes — incluido en Excel)
          </span>
          {mostrarBase ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {mostrarBase && (
          <div className="overflow-x-auto max-h-80 border-t border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/90 text-slate-300 uppercase sticky top-0">
                <tr>
                  <th className="p-2.5">Orden</th>
                  <th className="p-2.5">Contrato</th>
                  <th className="p-2.5">Período</th>
                  <th className="p-2.5">Cuadrilla</th>
                  <th className="p-2.5">Actividad</th>
                  <th className="p-2.5">Estado</th>
                  <th className="p-2.5">Área</th>
                  <th className="p-2.5 text-right">Deuda</th>
                  <th className="p-2.5 text-right">Pago</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {ordenesFiltradas.slice(0, 200).map((o) => (
                  <tr key={o.order_id} className="hover:bg-slate-800/30">
                    <td className="p-2.5 font-mono text-blue-400">{o.order_id}</td>
                    <td className="p-2.5 font-mono">{o.contrato || '-'}</td>
                    <td className="p-2.5 font-mono text-indigo-300">
                      {normalizarPeriodoMmYyyy(o.periodo_factura) || '-'}
                    </td>
                    <td className="p-2.5">{o.desunidad || '-'}</td>
                    <td className="p-2.5">{o.actividad_folio || '-'}</td>
                    <td className="p-2.5">{o.estado_orden || '-'}</td>
                    <td className="p-2.5">{o.zona_geografica || '-'}</td>
                    <td className="p-2.5 text-right font-mono">
                      {formatoCOP.format(Number(o.valor_deuda) || 0)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-emerald-400">
                      {formatoCOP.format(esReconexion(o) ? 0 : Number(o.valor_pago) || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
