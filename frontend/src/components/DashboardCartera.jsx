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
  RotateCcw,
  CalendarRange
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

function obtenerPeriodoAsignacionMmYyyy(o) {
  const ymd = fechaEnBogotaYmd(o?.fecha_asignacion);
  if (!ymd) return '';
  const [yyyy, mm] = ymd.split('-');
  return `${mm} ${yyyy}`;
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
  const perAsig = obtenerPeriodoAsignacionMmYyyy(o);
  if (perAsig) return perAsig.replace(/\s+/g, '-');

  const per = normalizarPeriodoMmYyyy(o?.periodo_factura);
  if (per) return per.replace(/\s+/g, '-');

  const ymd = fechaEnBogotaYmd(
    o?.fecha_legalizacion ||
      o?.final_ejecucion ||
      o?.fecha_cambio_estado ||
      o?.fecha_asignacion
  );
  if (!ymd) return 'SIN-ASIGNACION';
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

export default function DashboardCartera({
  ordenes = [],
  zonaActiva,
  contratoActivo = null
}) {
  const hoyBogota = useMemo(() => obtenerHoyBogota(), []);
  const periodoActual = `${hoyBogota.mes} ${hoyBogota.anio}`;

  const [agruparPor, setAgruparPor] = useState('DESUNIDAD');
  const [modoConsolidacion, setModoConsolidacion] = useState('PERIODO');
  const [filtroPeriodo, setFiltroPeriodo] = useState(periodoActual);
  const [filtroResponsable, setFiltroResponsable] = useState('TODOS');
  const [actividadSel, setActividadSel] = useState('TODAS');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  useEffect(() => {
    setFiltroResponsable('TODOS');
  }, [agruparPor]);

  useEffect(() => {
    setFiltroPeriodo(periodoActual);
    setFiltroResponsable('TODOS');
    setActividadSel('TODAS');
    setDesde('');
    setHasta('');
  }, [zonaActiva?.zona_id, contratoActivo?.id, periodoActual]);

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
      const perAsig = obtenerPeriodoAsignacionMmYyyy(o);
      const perPag = obtenerPeriodoPagoMmYyyy(o);
      if (perAsig) set.add(perAsig);
      if (perPag) set.add(perPag);
    }
    return ['TODOS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [ordenesActivas, periodoActual]);

  const periodoEfectivo = modoConsolidacion === 'PERIODO' ? filtroPeriodo : 'TODOS';

  const mapaEfectivoPorOrden = useMemo(() => {
    const porProductoYPeriodo = new Map();
    const zonaFallback = String(zonaActiva?.zona_id || 'SIN_ZONA').trim();

    ordenesActivas.forEach((o, idx) => {
      const tipo = clasificarTipoOrden(o);
      const idOrden = String(o?.order_id ?? idx);
      if (tipo === 'RECONEXION') return;

      const prod =
        o?.producto !== null && o?.producto !== undefined
          ? String(o.producto).trim()
          : '';
      const zona = String(o?.zona_id || zonaFallback).trim();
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
        const vGanadora = extraerValoresBrutos(ganadora.o);
        let maxPago = 0;
        let maxFin = 0;
        let tieneCartera = false;

        for (const item of suspYSeg) {
          const v = extraerValoresBrutos(item.o);
          if (v.pago > maxPago) maxPago = v.pago;
          if (v.financiado > maxFin) maxFin = v.financiado;
          if (v.tieneCartera) tieneCartera = true;
        }

        efectivo.set(ganadora.idOrden, {
          pago: maxPago,
          financiado: maxFin,
          recuperado: maxPago + maxFin,
          deuda: vGanadora.deuda,
          mora: vGanadora.mora,
          tieneCartera
        });
      }

      for (const item of independientes) {
        efectivo.set(item.idOrden, extraerValoresBrutos(item.o));
      }
    }

    return efectivo;
  }, [ordenesActivas, zonaActiva?.zona_id]);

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

  const ordenesFiltradasBase = useMemo(() => {
    return ordenesActivas.filter((o) => {
      if (actividadSel !== 'TODAS' && (o.actividad_folio || '').trim() !== actividadSel) {
        return false;
      }
      if (filtroResponsable !== 'TODOS') {
        const clave = obtenerClaveAgrupacion(o, agruparPor);
        if (clave !== filtroResponsable) return false;
      }
      if (periodoEfectivo === 'TODOS') {
        const ymd = fechaEnBogotaYmd(o.fecha_asignacion || o.fecha_legalizacion);
        if (!ymd && (desde || hasta)) return false;
        if (desde && ymd < desde) return false;
        if (hasta && ymd > hasta) return false;
      }
      return true;
    });
  }, [ordenesActivas, actividadSel, filtroResponsable, agruparPor, periodoEfectivo, desde, hasta]);

  const desglosePorPeriodo = useMemo(() => {
    const mapa = new Map();
    const asegurar = (per) => {
      const clave = per || 'SIN-ASIGNACION';
      if (!mapa.has(clave)) {
        mapa.set(clave, {
          periodo: clave,
          ordenes: 0,
          deuda: 0,
          mora: 0,
          pagos: 0,
          financiado: 0,
          recuperado: 0
        });
      }
      return mapa.get(clave);
    };

    ordenesFiltradasBase.forEach((o, idx) => {
      const idOrden = String(o?.order_id ?? idx);
      const efectivo = mapaEfectivoPorOrden.get(idOrden) || {
        pago: 0,
        financiado: 0,
        recuperado: 0,
        deuda: 0,
        mora: 0,
        tieneCartera: false
      };

      const perAsig =
        obtenerPeriodoAsignacionMmYyyy(o) ||
        normalizarPeriodoMmYyyy(o?.periodo_factura) ||
        'SIN-ASIGNACION';
      const perPag = obtenerPeriodoPagoMmYyyy(o);

      const filaAsig = asegurar(perAsig);
      filaAsig.ordenes += 1;
      filaAsig.deuda += efectivo.deuda;
      filaAsig.mora += efectivo.mora;
      filaAsig.financiado += efectivo.financiado;

      if (efectivo.pago > 0) {
        const filaPag = asegurar(perPag || perAsig);
        filaPag.pagos += efectivo.pago;
      }
    });

    const lista = Array.from(mapa.values()).sort((a, b) =>
      compararPeriodoAsc(a.periodo, b.periodo)
    );
    for (const fila of lista) {
      fila.recuperado = fila.pagos + fila.financiado;
      fila.pctRecuperacion = calcularPctRecuperacion(fila.recuperado, fila.deuda, fila.mora);
    }
    return lista;
  }, [ordenesFiltradasBase, mapaEfectivoPorOrden]);

  const ultimoPeriodoCorte = useMemo(
    () => (desglosePorPeriodo.length > 0 ? desglosePorPeriodo[desglosePorPeriodo.length - 1] : null),
    [desglosePorPeriodo]
  );

  const rankingResponsables = useMemo(() => {
    const porResponsable = new Map();
    const divisorPromedio = Math.max(1, desglosePorPeriodo.length);

    ordenesFiltradasBase.forEach((o, idx) => {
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

      const perAsig =
        obtenerPeriodoAsignacionMmYyyy(o) || normalizarPeriodoMmYyyy(o?.periodo_factura);
      const perPag = obtenerPeriodoPagoMmYyyy(o);

      const incluirCartera =
        modoConsolidacion === 'PERIODO'
          ? periodoEfectivo === 'TODOS' || perAsig === periodoEfectivo
          : modoConsolidacion === 'DESGLOSE'
            ? false
            : ultimoPeriodoCorte
              ? perAsig === ultimoPeriodoCorte.periodo
              : false;

      const incluirPago =
        modoConsolidacion === 'PERIODO'
          ? periodoEfectivo === 'TODOS' || perPag === periodoEfectivo
          : true;

      const deudaEf = incluirCartera ? efectivo.deuda : 0;
      const moraEf = incluirCartera ? efectivo.mora : 0;
      const finEf = incluirCartera ? efectivo.financiado : 0;
      const pagoEf = incluirPago ? efectivo.pago : 0;
      const recEf = pagoEf + (modoConsolidacion === 'PERIODO' ? finEf : 0);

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
      if (nombre.length > acc.responsable.length) acc.responsable = nombre;
      if (referenciaSecundaria) acc.secundarios.add(referenciaSecundaria);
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
      .map((item) => {
        const pagosFinal =
          modoConsolidacion === 'PROMEDIO' ? item.pagos / divisorPromedio : item.pagos;
        const finFinal =
          modoConsolidacion === 'PROMEDIO' ? item.financiado / divisorPromedio : item.financiado;
        const recFinal = pagosFinal + finFinal;
        return {
          ...item,
          pagos: pagosFinal,
          financiado: finFinal,
          recuperado: recFinal,
          detalleSecundario:
            item.secundarios.size > 0 ? Array.from(item.secundarios).join(', ') : '-',
          pctRecuperacion:
            modoConsolidacion === 'DESGLOSE'
              ? null
              : calcularPctRecuperacion(recFinal, item.deuda, item.mora)
        };
      })
      .sort((a, b) => b.recuperado - a.recuperado);
  }, [
    ordenesFiltradasBase,
    agruparPor,
    mapaEfectivoPorOrden,
    modoConsolidacion,
    periodoEfectivo,
    desglosePorPeriodo.length,
    ultimoPeriodoCorte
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

    const deudaKpi =
      modoConsolidacion === 'DESGLOSE'
        ? ultimoPeriodoCorte?.deuda || 0
        : acc.deuda;
    const moraKpi =
      modoConsolidacion === 'DESGLOSE'
        ? ultimoPeriodoCorte?.mora || 0
        : acc.mora;

    return {
      ...acc,
      deudaKpi,
      moraKpi,
      pctRecuperacion:
        modoConsolidacion === 'DESGLOSE'
          ? null
          : calcularPctRecuperacion(acc.recuperado, deudaKpi, moraKpi)
    };
  }, [rankingResponsables, modoConsolidacion, ultimoPeriodoCorte]);

  const maxRecuperado = useMemo(
    () => Math.max(1, ...rankingResponsables.map((r) => r.recuperado)),
    [rankingResponsables]
  );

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
              Contrato comercial:{' '}
              <strong className="text-indigo-300">
                {contratoActivo
                  ? `${contratoActivo.numero_contrato} (${String(contratoActivo.fecha_inicio).slice(0, 10)} a ${String(contratoActivo.fecha_fin).slice(0, 10)})`
                  : 'Todos los contratos'}
              </strong>{' '}
              • Período asignación • Modo: <strong className="text-slate-200">{modoConsolidacion}</strong> • Excluidas:{' '}
              {totalAnuladas} anuladas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-800 p-0.5 text-xs">
              {[
                ['PERIODO', 'Por período'],
                ['DESGLOSE', 'Desglose multiperíodo'],
                ['FLUJO', 'Acumulado flujo'],
                ['PROMEDIO', 'Promedio mens.']
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setModoConsolidacion(key)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    modoConsolidacion === key
                      ? 'bg-blue-600 text-white font-medium'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setModoConsolidacion('PERIODO');
                setFiltroPeriodo(periodoActual);
                setFiltroResponsable('TODOS');
                setActividadSel('TODAS');
                setDesde('');
                setHasta('');
              }}
              className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 cursor-pointer"
            >
              <RotateCcw size={13} /> Actual ({periodoActual})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-slate-400 mb-1">Período Asignación (MM YYYY)</label>
            <select
              value={filtroPeriodo}
              disabled={modoConsolidacion !== 'PERIODO'}
              onChange={(e) => setFiltroPeriodo(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            >
              {periodosDisponibles.map((per) => (
                <option key={per} value={per}>
                  {per === 'TODOS' ? 'Todos los períodos' : per}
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
              disabled={periodoEfectivo !== 'TODOS'}
              onChange={(e) => setDesde(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Hasta</label>
            <input
              type="date"
              value={hasta}
              disabled={periodoEfectivo !== 'TODOS'}
              onChange={(e) => setHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>
        </div>
      </div>

      {desglosePorPeriodo.length > 1 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-indigo-300 flex items-center gap-1.5">
              <CalendarRange size={15} /> Desglose por Período de Asignación (sin sumar carteras entre meses)
            </span>
            <span className="text-slate-400">
              {desglosePorPeriodo.length} período(s) en el contrato/filtro
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/80 text-slate-300 uppercase">
                <tr>
                  <th className="p-2.5">Período Asig.</th>
                  <th className="p-2.5 text-right">Órdenes</th>
                  <th className="p-2.5 text-right">Valor Deuda</th>
                  <th className="p-2.5 text-right">Saldo Mora</th>
                  <th className="p-2.5 text-right">Pagos</th>
                  <th className="p-2.5 text-right">Financiación</th>
                  <th className="p-2.5 text-right">% Recup.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {desglosePorPeriodo.map((p) => (
                  <tr key={p.periodo} className="hover:bg-slate-800/40">
                    <td className="p-2.5 font-mono text-indigo-300">{p.periodo}</td>
                    <td className="p-2.5 text-right font-mono">{p.ordenes}</td>
                    <td className="p-2.5 text-right font-mono text-slate-100">
                      {formatoCOP.format(p.deuda)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-amber-300">
                      {formatoCOP.format(p.mora)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-blue-300">
                      {formatoCOP.format(p.pagos)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-purple-300">
                      {formatoCOP.format(p.financiado)}
                    </td>
                    <td className={`p-2.5 text-right font-mono font-bold ${claseSemaforo(p.pctRecuperacion)}`}>
                      {p.pctRecuperacion !== null ? `${p.pctRecuperacion.toFixed(1)}%` : 'N/D'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>
              {modoConsolidacion === 'DESGLOSE'
                ? `Corte (${ultimoPeriodoCorte?.periodo || '-'})`
                : `Valor Deuda (${periodoEfectivo})`}
            </span>
            <Wallet size={16} className="text-amber-400" />
          </div>
          <p className="text-lg font-bold text-amber-300 font-mono">
            {formatoCOP.format(totales.deudaKpi)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Mora: {formatoCOP.format(totales.moraKpi)}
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
          <p className="text-[11px] text-slate-400 mt-1">
            {modoConsolidacion === 'DESGLOSE' ? 'Ver por período arriba' : 'Recuperado / Cartera'}
          </p>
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
