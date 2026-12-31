import { useEffect, useMemo, useState } from 'react';
import {
  Trophy,
  DollarSign,
  CreditCard,
  Layers,
  UserCheck,
  Users,
  Wallet,
  Percent,
  RotateCcw
} from 'lucide-react';

const BOGOTA_TZ = 'America/Bogota';

const formatoCOP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
});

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

function normalizarPeriodoMmYyyy(raw) {
  if (!raw) return '';
  const limpio = String(raw).trim().replace(/\s+/g, ' ');
  const mMesAnio = /^(\d{1,2})[\s\/\-](\d{4})$/.exec(limpio);
  if (mMesAnio) return `${mMesAnio[1].padStart(2, '0')} ${mMesAnio[2]}`;
  const mAnioMes = /^(\d{4})[\s\/\-](\d{1,2})$/.exec(limpio);
  if (mAnioMes) return `${mAnioMes[2].padStart(2, '0')} ${mAnioMes[1]}`;
  return limpio.toUpperCase();
}

function compararPeriodoDesc(a, b) {
  const parse = (p) => {
    const m = /^(\d{2})\s+(\d{4})$/.exec(String(p || '').trim());
    return m ? Number(m[2]) * 100 + Number(m[1]) : -1;
  };
  const va = parse(a);
  const vb = parse(b);
  if (va !== vb) return vb - va;
  return String(b || '').localeCompare(String(a || ''), 'es');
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

function obtenerPeriodoPagoMmYyyy(o) {
  const raw = o?.fecha_pago || o?.fecha_aplicacion;
  const ymd = fechaEnBogotaYmd(raw);
  if (!ymd) return '';
  const [yyyy, mm] = ymd.split('-');
  return `${mm} ${yyyy}`;
}

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function limpiarPrefijoCuadrilla(val) {
  return normalizarTexto(val)
    .replace(/^CE\s*[-–—:]?\s*/i, '')
    .trim();
}

function esOrdenAnulada(o) {
  const est = normalizarTexto(o?.estado_orden);
  const causal = normalizarTexto(o?.estado_causal);
  return est.includes('ANULAD') || causal.includes('ANULAD');
}

function clasificarTipoOrden(o) {
  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  const combinado = `${folio} ${desc}`;

  if (
    folio.includes('RECO') ||
    desc.includes('RECO') ||
    combinado.includes('RECONEX')
  ) {
    return 'RECONEXION';
  }
  if (combinado.includes('VISITA') || combinado.includes('RECUPE')) return 'VISITA';
  if (combinado.includes('SEGUIM')) return 'SEGUIMIENTO';
  if (combinado.includes('SUSPEN')) return 'SUSPENSION';
  return 'OTRA';
}

function obtenerTimestampOrden(o) {
  const raw =
    o?.fecha_legalizacion ||
    o?.final_ejecucion ||
    o?.fecha_cambio_estado ||
    o?.fecha_asignacion;
  if (!raw) return 0;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function obtenerPeriodoMes(o) {
  const per = normalizarPeriodoMmYyyy(o?.periodo_factura);
  if (per) return per.replace(/\s+/g, '-');

  const ymd = fechaEnBogotaYmd(
    o?.fecha_legalizacion ||
      o?.final_ejecucion ||
      o?.fecha_cambio_estado ||
      o?.fecha_asignacion
  );
  if (!ymd) return 'SIN-PERIODO';
  const [yyyy, mm] = ymd.split('-');
  return `${yyyy}-${mm}`;
}

function obtenerEtiquetaAgrupacion(o, agruparPor) {
  if (agruparPor === 'NOMBRE_TECNICO') {
    const tec = String(o.nombre_tecnico || '').trim();
    if (tec) return normalizarTexto(tec);
    const usr = String(o.usuario_legaliza || '').trim();
    if (usr) return normalizarTexto(usr);
    const cuad = String(o.desunidad || '').trim();
    return normalizarTexto(cuad) || 'SIN TECNICO';
  }
  const cuad = String(o.desunidad || '').trim();
  return normalizarTexto(cuad) || 'SIN DESUNIDAD';
}

function obtenerClaveAgrupacion(o, agruparPor) {
  const etiqueta = obtenerEtiquetaAgrupacion(o, agruparPor);
  if (agruparPor === 'NOMBRE_TECNICO') return etiqueta;
  return limpiarPrefijoCuadrilla(etiqueta) || etiqueta;
}

function calcularPctRecuperacion(recuperado, deuda, mora) {
  const base = deuda > 0 ? deuda : mora;
  if (!base || base <= 0) return null;
  return (recuperado / base) * 100;
}

function claseSemaforo(pct) {
  if (pct === null || Number.isNaN(pct)) return 'text-slate-400';
  if (pct >= 50) return 'text-emerald-400';
  if (pct >= 20) return 'text-amber-300';
  return 'text-rose-400';
}

function extraerValoresBrutos(o) {
  const esRec = clasificarTipoOrden(o) === 'RECONEXION';
  const pago = esRec ? 0 : Number(o?.valor_pago) || 0;
  const financiado = esRec ? 0 : Number(o?.valor_financiado) || 0;
  const recuperado = pago + financiado;
  const deuda = esRec ? 0 : Number(o?.valor_deuda) || 0;
  const mora = esRec ? 0 : Number(o?.saldo_mora) || 0;
  const tieneCartera =
    !esRec &&
    ((o?.valor_deuda !== undefined && o?.valor_deuda !== null) ||
      (o?.saldo_mora !== undefined && o?.saldo_mora !== null));

  return { pago, financiado, recuperado, deuda, mora, tieneCartera };
}

export default function DashboardCartera({ ordenes = [], zonaActiva }) {
  const hoyBogota = useMemo(() => obtenerHoyBogota(), []);
  const periodoActual = `${hoyBogota.mes} ${hoyBogota.anio}`;

  const [agruparPor, setAgruparPor] = useState('DESUNIDAD');
  const [filtroPeriodo, setFiltroPeriodo] = useState(periodoActual);
  const [filtroContrato, setFiltroContrato] = useState('TODOS');
  const [filtroResponsable, setFiltroResponsable] = useState('TODOS');
  const [actividadSel, setActividadSel] = useState('TODAS');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  useEffect(() => {
    setFiltroResponsable('TODOS');
  }, [agruparPor]);

  useEffect(() => {
    setFiltroPeriodo(periodoActual);
    setFiltroContrato('TODOS');
    setFiltroResponsable('TODOS');
    setActividadSel('TODAS');
    setDesde('');
    setHasta('');
  }, [zonaActiva?.zona_id, periodoActual]);

  const totalAnuladas = useMemo(
    () => ordenes.filter((o) => esOrdenAnulada(o)).length,
    [ordenes]
  );

  const ordenesActivas = useMemo(
    () => ordenes.filter((o) => !esOrdenAnulada(o)),
    [ordenes]
  );

  const periodosDisponibles = useMemo(() => {
    const set = new Set([periodoActual]);
    for (const o of ordenesActivas) {
      const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
      const perPag = obtenerPeriodoPagoMmYyyy(o);
      if (perCar) set.add(perCar);
      if (perPag) set.add(perPag);
    }
    return ['TODOS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [ordenesActivas, periodoActual]);

  const contratosDisponibles = useMemo(() => {
    const set = new Set();
    for (const o of ordenesActivas) {
      if (o?.contrato !== null && o?.contrato !== undefined && String(o.contrato).trim() !== '') {
        set.add(String(o.contrato).trim());
      }
    }
    return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))];
  }, [ordenesActivas]);

  // Resuelve qué orden recibe CARTERA (por periodo_factura) y RECUPERACIÓN (por fecha_pago/aplicacion):
  // - Reconexiones nunca suman pago, financiación ni cartera.
  // - Entre SUSPENSION y SEGUIMIENTO del mismo zona + producto + período/mes,
  //   solo la última acción (priorizando SEGUIMIENTO en empate) concentra los valores.
  // - Visitas y otras actividades no reconexión conservan sus propios valores.
  const mapaEfectivoPorOrden = useMemo(() => {
    const porProductoYPeriodo = new Map();

    ordenesActivas.forEach((o, idx) => {
      const tipo = clasificarTipoOrden(o);
      const idOrden = String(o?.order_id ?? idx);
      if (tipo === 'RECONEXION') return;

      const prod =
        o?.producto !== null && o?.producto !== undefined
          ? String(o.producto).trim()
          : '';
      const zona = o?.zona_id ? String(o.zona_id).trim() : '';
      const periodo = obtenerPeriodoMes(o);
      const key = prod
        ? `Z_${zona}_PROD_${prod}_PER_${periodo}`
        : `ORD_${idOrden}`;

      if (!porProductoYPeriodo.has(key)) {
        porProductoYPeriodo.set(key, []);
      }
      porProductoYPeriodo.get(key).push({ o, idOrden, tipo });
    });

    const efectivo = new Map();

    for (const grupo of porProductoYPeriodo.values()) {
      const suspYSeg = grupo.filter(
        (x) => x.tipo === 'SUSPENSION' || x.tipo === 'SEGUIMIENTO'
      );
      const independientes = grupo.filter(
        (x) => x.tipo === 'VISITA' || x.tipo === 'OTRA'
      );

      if (suspYSeg.length > 0) {
        suspYSeg.sort((a, b) => {
          const pesoA = a.tipo === 'SEGUIMIENTO' ? 1 : 0;
          const pesoB = b.tipo === 'SEGUIMIENTO' ? 1 : 0;
          const tA = obtenerTimestampOrden(a.o);
          const tB = obtenerTimestampOrden(b.o);
          if (tA !== tB) return tB - tA;
          if (pesoA !== pesoB) return pesoB - pesoA;
          return Number(b.o?.order_id || 0) - Number(a.o?.order_id || 0);
        });

        const ganadora = suspYSeg[0];
        let maxPago = 0;
        let maxFin = 0;
        let maxDeuda = 0;
        let maxMora = 0;
        let tieneCartera = false;

        for (const item of suspYSeg) {
          const v = extraerValoresBrutos(item.o);
          if (v.pago > maxPago) maxPago = v.pago;
          if (v.financiado > maxFin) maxFin = v.financiado;
          if (v.deuda > maxDeuda) maxDeuda = v.deuda;
          if (v.mora > maxMora) maxMora = v.mora;
          if (v.tieneCartera) tieneCartera = true;
        }

        efectivo.set(ganadora.idOrden, {
          pago: maxPago,
          financiado: maxFin,
          recuperado: maxPago + maxFin,
          deuda: maxDeuda,
          mora: maxMora,
          tieneCartera
        });
      }

      for (const item of independientes) {
        const v = extraerValoresBrutos(item.o);
        efectivo.set(item.idOrden, v);
      }
    }

    return efectivo;
  }, [ordenesActivas]);

  const actividades = useMemo(() => {
    const set = new Set(
      ordenesActivas.map((o) => (o.actividad_folio || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesActivas]);

  const opcionesResponsables = useMemo(() => {
    const mapa = new Map();
    for (const o of ordenesActivas) {
      const clave = obtenerClaveAgrupacion(o, agruparPor);
      const etiqueta = obtenerEtiquetaAgrupacion(o, agruparPor);
      if (!mapa.has(clave)) mapa.set(clave, etiqueta);
      else if (etiqueta.length > mapa.get(clave).length) mapa.set(clave, etiqueta);
    }
    return Array.from(mapa.entries())
      .map(([clave, etiqueta]) => ({ clave, etiqueta }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
  }, [ordenesActivas, agruparPor]);

  const rankingResponsables = useMemo(() => {
    const filtradas = ordenesActivas.filter((o) => {
      if (actividadSel !== 'TODAS' && (o.actividad_folio || '').trim() !== actividadSel) {
        return false;
      }
      if (filtroContrato !== 'TODOS' && String(o?.contrato || '').trim() !== filtroContrato) {
        return false;
      }
      if (filtroResponsable !== 'TODOS') {
        const clave = obtenerClaveAgrupacion(o, agruparPor);
        if (clave !== filtroResponsable) return false;
      }

      if (filtroPeriodo !== 'TODOS') {
        const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
        const perPag = obtenerPeriodoPagoMmYyyy(o);
        const pago = clasificarTipoOrden(o) === 'RECONEXION' ? 0 : Number(o?.valor_pago) || 0;
        const coincideCartera = perCar === filtroPeriodo;
        const coincidePago = perPag === filtroPeriodo && pago > 0;
        if (!coincideCartera && !coincidePago) return false;
      } else {
        const ymd = fechaEnBogotaYmd(o.fecha_legalizacion || o.fecha_asignacion);
        if (!ymd && (desde || hasta)) return false;
        if (desde && ymd < desde) return false;
        if (hasta && ymd > hasta) return false;
      }

      return true;
    });

    const porResponsable = new Map();

    filtradas.forEach((o, idx) => {
      const clave = obtenerClaveAgrupacion(o, agruparPor);
      const nombre = obtenerEtiquetaAgrupacion(o, agruparPor);
      const referenciaSecundaria =
        agruparPor === 'NOMBRE_TECNICO'
          ? normalizarTexto(o.desunidad || '')
          : normalizarTexto(o.nombre_tecnico || '');

      const idOrden = String(o?.order_id ?? idx);
      const efectivo = mapaEfectivoPorOrden.get(idOrden) || {
        pago: 0,
        financiado: 0,
        recuperado: 0,
        deuda: 0,
        mora: 0,
        tieneCartera: false
      };

      const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
      const perPag = obtenerPeriodoPagoMmYyyy(o);
      const incluirCartera = filtroPeriodo === 'TODOS' || perCar === filtroPeriodo;
      const incluirPago = filtroPeriodo === 'TODOS' || perPag === filtroPeriodo;

      const deudaEf = incluirCartera ? efectivo.deuda : 0;
      const moraEf = incluirCartera ? efectivo.mora : 0;
      const finEf = incluirCartera ? efectivo.financiado : 0;
      const pagoEf = incluirPago ? efectivo.pago : 0;
      const recEf = pagoEf + finEf;

      if (!porResponsable.has(clave)) {
        porResponsable.set(clave, {
          clave,
          responsable: nombre,
          secundarios: new Set(),
          ordenes: 0,
          ordenesConCartera: 0,
          ordenesRecuperadas: 0,
          deuda: 0,
          mora: 0,
          pagos: 0,
          financiado: 0,
          recuperado: 0
        });
      }

      const acc = porResponsable.get(clave);
      if (nombre.length > acc.responsable.length) {
        acc.responsable = nombre;
      }
      if (referenciaSecundaria) {
        acc.secundarios.add(referenciaSecundaria);
      }
      acc.ordenes += 1;
      if (incluirCartera && efectivo.tieneCartera) acc.ordenesConCartera += 1;
      if (recEf > 0) acc.ordenesRecuperadas += 1;
      acc.deuda += deudaEf;
      acc.mora += moraEf;
      acc.pagos += pagoEf;
      acc.financiado += finEf;
      acc.recuperado += recEf;
    });

    return Array.from(porResponsable.values())
      .map((item) => ({
        ...item,
        detalleSecundario:
          item.secundarios.size > 0 ? Array.from(item.secundarios).join(', ') : '-',
        pctRecuperacion: calcularPctRecuperacion(item.recuperado, item.deuda, item.mora)
      }))
      .sort((a, b) => b.recuperado - a.recuperado);
  }, [
    ordenesActivas,
    agruparPor,
    filtroContrato,
    filtroResponsable,
    actividadSel,
    filtroPeriodo,
    desde,
    hasta,
    mapaEfectivoPorOrden
  ]);

  const totales = useMemo(() => {
    const acc = rankingResponsables.reduce(
      (sum, item) => {
        sum.ordenes += item.ordenes;
        sum.ordenesConCartera += item.ordenesConCartera;
        sum.ordenesRecuperadas += item.ordenesRecuperadas;
        sum.deuda += item.deuda;
        sum.mora += item.mora;
        sum.pagos += item.pagos;
        sum.financiado += item.financiado;
        sum.recuperado += item.recuperado;
        return sum;
      },
      {
        ordenes: 0,
        ordenesConCartera: 0,
        ordenesRecuperadas: 0,
        deuda: 0,
        mora: 0,
        pagos: 0,
        financiado: 0,
        recuperado: 0
      }
    );
    return {
      ...acc,
      pctRecuperacion: calcularPctRecuperacion(acc.recuperado, acc.deuda, acc.mora)
    };
  }, [rankingResponsables]);

  const maxRecuperado = useMemo(() => {
    return Math.max(1, ...rankingResponsables.map((r) => r.recuperado));
  }, [rankingResponsables]);

  const lider = rankingResponsables[0];
  const esTecnico = agruparPor === 'NOMBRE_TECNICO';
  const etiquetaSingular = esTecnico ? 'Nombre Técnico' : 'Desunidad';
  const etiquetaPlural = esTecnico ? 'Nombres Técnicos' : 'Desunidades';

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white">
              Recuperación de Cartera por {etiquetaSingular} — {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-slate-400">
              Período: <strong className="text-slate-200">{filtroPeriodo}</strong> • Contrato:{' '}
              <strong className="text-slate-200">{filtroContrato}</strong> • Cartera por período vs. Pagos por fecha_pago + Financiaciones • Con cartera: {totales.ordenesConCartera}/{totales.ordenes} • Excluidas: {totalAnuladas} anuladas
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setFiltroPeriodo(periodoActual);
              setFiltroContrato('TODOS');
              setFiltroResponsable('TODOS');
              setActividadSel('TODAS');
              setDesde('');
              setHasta('');
            }}
            className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 cursor-pointer"
          >
            <RotateCcw size={13} /> Período actual ({periodoActual})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-slate-400 mb-1">Período (MM YYYY)</label>
            <select
              value={filtroPeriodo}
              onChange={(e) => setFiltroPeriodo(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {periodosDisponibles.map((per) => (
                <option key={per} value={per}>
                  {per === 'TODOS' ? 'Todos los períodos' : per}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Contrato</label>
            <select
              value={filtroContrato}
              onChange={(e) => setFiltroContrato(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {contratosDisponibles.map((c) => (
                <option key={c} value={c}>
                  {c === 'TODOS' ? 'Todos' : c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <UserCheck size={12} /> Agrupar por
            </label>
            <select
              value={agruparPor}
              onChange={(e) => setAgruparPor(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="DESUNIDAD">Desunidad (Cuadrilla)</option>
              <option value="NOMBRE_TECNICO">Nombre Técnico</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Users size={12} /> {etiquetaSingular}
            </label>
            <select
              value={filtroResponsable}
              onChange={(e) => setFiltroResponsable(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="TODOS">Todos</option>
              {opcionesResponsables.map((r) => (
                <option key={r.clave} value={r.clave}>
                  {r.etiqueta}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Actividad</label>
            <select
              value={actividadSel}
              onChange={(e) => setActividadSel(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {actividades.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Desde</label>
            <input
              type="date"
              value={desde}
              disabled={filtroPeriodo !== 'TODOS'}
              onChange={(e) => setDesde(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Hasta</label>
            <input
              type="date"
              value={hasta}
              disabled={filtroPeriodo !== 'TODOS'}
              onChange={(e) => setHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Valor Deuda ({filtroPeriodo})</span>
            <Wallet size={16} className="text-amber-400" />
          </div>
          <p className="text-lg font-bold text-amber-300 font-mono">
            {formatoCOP.format(totales.deuda)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Mora: {formatoCOP.format(totales.mora)}
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>% Recuperación</span>
            <Percent size={16} className="text-cyan-400" />
          </div>
          <p className={`text-xl font-bold font-mono ${claseSemaforo(totales.pctRecuperacion)}`}>
            {totales.pctRecuperacion !== null
              ? `${totales.pctRecuperacion.toFixed(1)}%`
              : 'N/D'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Recuperado / Cartera</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Total Cartera Recuperada</span>
            <DollarSign size={16} className="text-emerald-400" />
          </div>
          <p className="text-xl font-bold text-emerald-400 font-mono">
            {formatoCOP.format(totales.recuperado)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Sobre {totales.ordenes} órdenes</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Recuperado por Pagos</span>
            <CreditCard size={16} className="text-blue-400" />
          </div>
          <p className="text-xl font-bold text-blue-400 font-mono">
            {formatoCOP.format(totales.pagos)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Por fecha_pago</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Recuperado por Financiación</span>
            <Layers size={16} className="text-purple-400" />
          </div>
          <p className="text-xl font-bold text-purple-400 font-mono">
            {formatoCOP.format(totales.financiado)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Acuerdos / diferidos</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>{esTecnico ? 'Técnico Líder' : 'Desunidad Líder'}</span>
            <Trophy size={16} className="text-amber-400" />
          </div>
          <p className="text-sm font-bold text-white truncate">
            {lider ? lider.responsable : 'Sin datos'}
          </p>
          <p className="text-xs text-amber-400 font-semibold font-mono mt-1">
            {lider ? formatoCOP.format(lider.recuperado) : '$ 0'}
          </p>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm">
          Ranking de {etiquetaPlural} por Cartera Recuperada
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/90 text-slate-300 uppercase">
              <tr>
                <th className="p-3 w-12">#</th>
                <th className="p-3">{etiquetaSingular}</th>
                <th className="p-3">{esTecnico ? 'Desunidad Asociada' : 'Técnico(s)'}</th>
                <th className="p-3 text-right">Órdenes</th>
                <th className="p-3 text-right">Valor Deuda</th>
                <th className="p-3 text-right">Saldo en Mora</th>
                <th className="p-3 text-right">Pagos</th>
                <th className="p-3 text-right">Financiación</th>
                <th className="p-3 text-right">Total Recuperado</th>
                <th className="p-3 text-right">% Recup.</th>
                <th className="p-3 w-36">Participación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rankingResponsables.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-6 text-center text-slate-400">
                    No hay registros de cartera para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                rankingResponsables.map((fila, idx) => {
                  const pct = Math.round((fila.recuperado / maxRecuperado) * 100);
                  return (
                    <tr key={fila.clave} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-semibold text-white whitespace-nowrap">
                        {fila.responsable}
                      </td>
                      <td
                        className="p-3 text-slate-400 max-w-xs truncate"
                        title={fila.detalleSecundario}
                      >
                        {fila.detalleSecundario}
                      </td>
                      <td className="p-3 text-right font-mono">
                        {fila.ordenes}
                        <span className="block text-[10px] text-slate-500">
                          {fila.ordenesRecuperadas} rec.
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono text-slate-200 whitespace-nowrap">
                        {formatoCOP.format(fila.deuda)}
                      </td>
                      <td className="p-3 text-right font-mono text-amber-300 whitespace-nowrap">
                        {formatoCOP.format(fila.mora)}
                      </td>
                      <td className="p-3 text-right font-mono text-blue-300 whitespace-nowrap">
                        {formatoCOP.format(fila.pagos)}
                      </td>
                      <td className="p-3 text-right font-mono text-purple-300 whitespace-nowrap">
                        {formatoCOP.format(fila.financiado)}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                        {formatoCOP.format(fila.recuperado)}
                      </td>
                      <td
                        className={`p-3 text-right font-mono font-bold whitespace-nowrap ${claseSemaforo(fila.pctRecuperacion)}`}
                      >
                        {fila.pctRecuperacion !== null
                          ? `${fila.pctRecuperacion.toFixed(1)}%`
                          : 'N/D'}
                      </td>
                      <td className="p-3">
                        <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden">
                          <div
                            className="bg-emerald-500 h-2.5 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {rankingResponsables.length > 0 && (
              <tfoot className="bg-slate-800/70 font-bold text-xs text-white">
                <tr>
                  <td className="p-3" colSpan={3}>
                    TOTAL GENERAL
                  </td>
                  <td className="p-3 text-right font-mono">{totales.ordenes}</td>
                  <td className="p-3 text-right font-mono text-slate-200">
                    {formatoCOP.format(totales.deuda)}
                  </td>
                  <td className="p-3 text-right font-mono text-amber-300">
                    {formatoCOP.format(totales.mora)}
                  </td>
                  <td className="p-3 text-right font-mono text-blue-300">
                    {formatoCOP.format(totales.pagos)}
                  </td>
                  <td className="p-3 text-right font-mono text-purple-300">
                    {formatoCOP.format(totales.financiado)}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-400">
                    {formatoCOP.format(totales.recuperado)}
                  </td>
                  <td
                    className={`p-3 text-right font-mono ${claseSemaforo(totales.pctRecuperacion)}`}
                  >
                    {totales.pctRecuperacion !== null
                      ? `${totales.pctRecuperacion.toFixed(1)}%`
                      : 'N/D'}
                  </td>
                  <td className="p-3 font-mono text-slate-300">vs máx.</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
