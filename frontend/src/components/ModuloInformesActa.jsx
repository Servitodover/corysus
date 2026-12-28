import { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Calendar,
  BarChart3,
  Layers,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  RotateCcw
} from 'lucide-react';
import { exportarInformeEditable } from '../utils/exportarInformeEditable';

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

function esOrdenAnulada(o) {
  const est = normalizarTexto(o?.estado_orden);
  const cau = normalizarTexto(o?.estado_causal);
  return est.includes('ANUL') || cau.includes('ANULAD');
}

function esReconexion(o) {
  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  return folio.includes('RECONEX') || desc.includes('RECONEX');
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

function obtenerPeriodoMesActa(o) {
  const per = String(o?.periodo_factura || '').trim();
  if (per) {
    const limpio = per.replace(/\s+/g, '-');
    if (/^\d{1,2}-\d{4}$/.test(limpio)) {
      const [mm, yyyy] = limpio.split('-');
      return `${yyyy}-${mm.padStart(2, '0')}`;
    }
    if (/^\d{4}-\d{1,2}$/.test(limpio)) {
      const [yyyy, mm] = limpio.split('-');
      return `${yyyy}-${mm.padStart(2, '0')}`;
    }
    return limpio.toUpperCase();
  }
  const ref = obtenerFechaReferencia(o);
  if (!ref) return 'SIN-PERIODO';
  const d = new Date(ref);
  if (Number.isNaN(d.getTime())) return 'SIN-PERIODO';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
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
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="transparent"
          stroke="#1e293b"
          strokeWidth="16"
        />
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

export default function ModuloInformesActa({ ordenes = [], zonaActiva }) {
  const hoy = new Date();
  const anioDefault = String(hoy.getFullYear());
  const mesDefault = String(hoy.getMonth() + 1).padStart(2, '0');
  const inicial = rangoMes(anioDefault, mesDefault);

  const [plantilla, setPlantilla] = useState('ACTA_9'); // 'ACTA_9' | 'ACTIVIDADES'
  const [anioSel, setAnioSel] = useState(anioDefault);
  const [mesSel, setMesSel] = useState(mesDefault);
  const [fechaDesde, setFechaDesde] = useState(inicial.inicio);
  const [fechaHasta, setFechaHasta] = useState(inicial.fin);
  const [mostrarParams, setMostrarParams] = useState(false);
  const [mostrarBase, setMostrarBase] = useState(false);
  const [exportando, setExportando] = useState(false);

  const [diasHabiles, setDiasHabiles] = useState(21.5);
  const [factorNormal, setFactorNormal] = useState(36);
  const [factorEspecial, setFactorEspecial] = useState(12);
  const [factorRural, setFactorRural] = useState(2.13762759591693);

  function aplicarMes(nuevoAnio, nuevoMes) {
    setAnioSel(nuevoAnio);
    setMesSel(nuevoMes);
    const { inicio, fin } = rangoMes(nuevoAnio, nuevoMes);
    setFechaDesde(inicio);
    setFechaHasta(fin);
  }

  useEffect(() => {
    const base = rangoMes(anioDefault, mesDefault);
    setFechaDesde(base.inicio);
    setFechaHasta(base.fin);
  }, [zonaActiva?.zona_id]);

  const ordenesFiltradas = useMemo(() => {
    const tDesde = fechaDesde ? new Date(`${fechaDesde}T00:00:00-05:00`).getTime() : null;
    const tHasta = fechaHasta ? new Date(`${fechaHasta}T23:59:59.999-05:00`).getTime() : null;

    return ordenes.filter((o) => {
      const ref = obtenerFechaReferencia(o);
      if (!ref) return !tDesde && !tHasta;
      const t = new Date(ref).getTime();
      if (Number.isNaN(t)) return false;
      if (tDesde !== null && t < tDesde) return false;
      if (tHasta !== null && t > tHasta) return false;
      return true;
    });
  }, [ordenes, fechaDesde, fechaHasta]);

  const { filasCuadrilla, kpis } = useMemo(() => {
    const productosConPago = new Set();
    const productosConReconexion = new Set();
    const gruposSuspSeg = new Map();
    const efectivoPorOrden = new Map();

    ordenesFiltradas.forEach((o, idx) => {
      if (esOrdenAnulada(o)) return;
      const idOrden = String(o?.order_id ?? idx);
      const prod =
        o?.producto !== null && o?.producto !== undefined ? String(o.producto).trim() : '';
      const pago = Number(o?.valor_pago) || 0;
      const fin = Number(o?.valor_financiado) || 0;
      const recBruto =
        o?.cartera_recuperada !== undefined && o?.cartera_recuperada !== null
          ? Number(o.cartera_recuperada) || 0
          : pago + fin;
      const deuda = Number(o?.valor_deuda) || 0;
      const mora = Number(o?.saldo_mora) || 0;
      const carteraRef = deuda > 0 ? deuda : mora;

      if (prod && (pago > 0 || fin > 0)) productosConPago.add(prod);
      if (prod && esReconexion(o)) {
        productosConReconexion.add(prod);
        return;
      }

      if (esSuspensionOSeguimiento(o)) {
        const zona = o?.zona_id ? String(o.zona_id).trim() : '';
        const periodo = obtenerPeriodoMesActa(o);
        const key = prod ? `Z_${zona}_PROD_${prod}_PER_${periodo}` : `ORD_${idOrden}`;
        if (!gruposSuspSeg.has(key)) gruposSuspSeg.set(key, []);
        gruposSuspSeg.get(key).push({
          o,
          idOrden,
          pago,
          fin,
          rec: recBruto,
          carteraRef,
          esSeg: esSeguimiento(o)
        });
      } else {
        efectivoPorOrden.set(idOrden, {
          carteraRef,
          pago,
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
      const carteraRef = Math.max(0, ...grupo.map((x) => x.carteraRef));
      const pago = Math.max(0, ...grupo.map((x) => x.pago));
      const fin = Math.max(0, ...grupo.map((x) => x.fin));
      const recMax = Math.max(0, ...grupo.map((x) => x.rec));

      efectivoPorOrden.set(ganadora.idOrden, {
        carteraRef,
        pago,
        fin,
        rec: recMax > 0 ? recMax : pago + fin
      });
    }

    const mapa = new Map();
    let totalUrb = 0;
    let totalRur = 0;
    let totalAnu = 0;
    let totalCartera = 0;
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

      if (esSuspensionOSeguimiento(o)) {
        acc.totalSuspEjec += 1;
        acc.carteraEntregada += ef.carteraRef;
        totalCartera += ef.carteraRef;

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
          ef.pago > 0 ||
          ef.fin > 0 ||
          (prod && (productosConPago.has(prod) || productosConReconexion.has(prod)))
        ) {
          acc.reconPago += 1;
        }
      }

      acc.valorPagos += ef.pago;
      acc.valorFinanciado += ef.fin;
      acc.valorRecaudado += ef.rec;
      totalRecaudado += ef.rec;
    });

    const filas = Array.from(mapa.values()).sort(
      (a, b) => b.totalSuspEjec - a.totalSuspEjec || a.unidad.localeCompare(b.unidad, 'es')
    );

    const metaNormalTotal = (Number(diasHabiles) || 0) * (Number(factorNormal) || 0);

    return {
      filasCuadrilla: filas,
      kpis: {
        totalOrdenes: ordenesFiltradas.length,
        totalUrb,
        totalRur,
        totalAnu,
        totalCartera,
        totalRecaudado,
        pctRecaudo: totalCartera > 0 ? totalRecaudado / totalCartera : 0,
        metaNormalTotal
      }
    };
  }, [ordenesFiltradas, diasHabiles, factorNormal]);

  const totalesTabla = useMemo(() => {
    return filasCuadrilla.reduce(
      (acc, f) => {
        acc.urb += f.urbEfectivas;
        acc.rural += f.ruralEfectivas;
        acc.ejec += f.totalSuspEjec;
        acc.recon += f.reconPago;
        acc.cartera += f.carteraEntregada;
        acc.recaudado += f.valorRecaudado;
        acc.anuladas += f.anuladas;
        return acc;
      },
      { urb: 0, rural: 0, ejec: 0, recon: 0, cartera: 0, recaudado: 0, anuladas: 0 }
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
              Periodo {fechaDesde} al {fechaHasta} • {kpis.totalOrdenes.toLocaleString('es-CO')} órdenes base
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
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={12} /> Mes (1.º a último día)
            </label>
            <select
              value={mesSel}
              onChange={(e) => aplicarMes(anioSel, e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {MESES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Año</label>
            <input
              type="number"
              min="2020"
              max="2035"
              value={anioSel}
              onChange={(e) => aplicarMes(e.target.value || anioDefault, mesSel)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Fecha inicio</label>
            <input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Fecha fin</label>
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => aplicarMes(anioDefault, mesDefault)}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 cursor-pointer"
            >
              <RotateCcw size={13} /> Mes actual completo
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
          <p className="text-xs text-slate-400">Cartera Entregada</p>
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
          <p className="text-[11px] text-slate-400 mt-1">Pagos + Financiación</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">% Recaudo Periodo</p>
          <p className="text-xl font-bold text-cyan-400 font-mono mt-1">
            {(kpis.pctRecaudo * 100).toFixed(1)}%
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Meta normal: {kpis.metaNormalTotal.toFixed(0)} act.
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
                <th className="p-3 text-right">Recaudado</th>
                <th className="p-3 text-right">% Recaudo</th>
                <th className="p-3 text-right">Anuladas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filasCuadrilla.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-6 text-center text-slate-400">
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

      {/* Respaldo de datos base filtrados (equivalente a susp 1-24 DIC2025) */}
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
                    <td className="p-2.5">{o.desunidad || '-'}</td>
                    <td className="p-2.5">{o.actividad_folio || '-'}</td>
                    <td className="p-2.5">{o.estado_orden || '-'}</td>
                    <td className="p-2.5">{o.zona_geografica || '-'}</td>
                    <td className="p-2.5 text-right font-mono">
                      {formatoCOP.format(Number(o.valor_deuda) || 0)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-emerald-400">
                      {formatoCOP.format(Number(o.valor_pago) || 0)}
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
