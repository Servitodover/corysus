import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  GitCompare,
  Search,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  RefreshCw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const COLUMNAS_CRUCE = [
  { key: 'periodoCartera', label: 'Período', tipo: 'string', align: 'left' },
  { key: 'ciclo', label: 'Ciclo', tipo: 'number', align: 'left' },
  { key: 'producto', label: 'Producto', tipo: 'number', align: 'left' },
  { key: 'contrato', label: 'Contrato', tipo: 'number', align: 'left' },
  { key: 'tipoOrigen', label: 'Tipo', tipo: 'string', align: 'left' },
  { key: 'ordenOrigen', label: 'Orden Origen', tipo: 'number', align: 'left' },
  { key: 'valorDeuda', label: 'Valor Deuda', tipo: 'number', align: 'right' },
  { key: 'saldoMora', label: 'Saldo en Mora', tipo: 'number', align: 'right' },
  { key: 'valorPagoNeto', label: 'Pago', tipo: 'number', align: 'right' },
  { key: 'valorFinanciado', label: 'Financiado', tipo: 'number', align: 'right' },
  { key: 'tecnicoOrigen', label: 'Técnico Origen', tipo: 'string', align: 'left' },
  { key: 'fechaOrigen', label: 'Fecha Origen', tipo: 'date', align: 'left' },
  { key: 'ordenReconexion', label: 'Reconexión', tipo: 'number', align: 'left' },
  { key: 'tecnicoReconexion', label: 'Técnico Recon.', tipo: 'string', align: 'left' },
  { key: 'fechaReconexion', label: 'Fecha Recon.', tipo: 'date', align: 'left' },
  { key: 'diasTranscurridos', label: 'Días', tipo: 'number', align: 'right' }
];

function obtenerPeriodoActualBogota() {
  const partes = new Intl.DateTimeFormat('es-CO', {
    timeZone: 'America/Bogota',
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(new Date());
  const mes = partes.find((p) => p.type === 'month')?.value || '12';
  const anio = partes.find((p) => p.type === 'year')?.value || '2026';
  return `${mes} ${anio}`;
}

function normalizarPeriodo(valor) {
  if (!valor) return '';
  return String(valor).trim().replace(/\s+/g, ' ');
}

function periodoDesdeFechaPago(o) {
  const raw = o?.fecha_pago || o?.fecha_aplicacion;
  if (!raw) return '';
  const match = /^(\d{4})-(\d{2})-\d{2}/.exec(String(raw).trim());
  if (match) return `${match[2]} ${match[1]}`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const partes = new Intl.DateTimeFormat('es-CO', {
    timeZone: 'America/Bogota',
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(d);
  const mes = partes.find((p) => p.type === 'month')?.value || '';
  const anio = partes.find((p) => p.type === 'year')?.value || '';
  return mes && anio ? `${mes} ${anio}` : '';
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

function obtenerTimestamp(o) {
  const raw =
    o.fecha_legalizacion ||
    o.fecha_cambio_estado ||
    o.final_ejecucion ||
    o.fecha_asignacion;
  if (!raw) return 0;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function formatearFecha(valor) {
  if (!valor) return '-';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return String(valor);
  return d.toLocaleDateString('es-CO');
}

function formatearMoneda(valor) {
  if (valor === null || valor === undefined || valor === '') return '-';
  const num = Number(valor);
  if (!Number.isFinite(num)) return '-';
  return `$${Math.round(num).toLocaleString('es-CO')}`;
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
  const estado = normalizarTexto(o?.estado_orden);
  const causal = normalizarTexto(o?.estado_causal);
  return estado.includes('ANULAD') || causal.includes('ANULAD');
}

function obtenerTecnico(o) {
  const nom = String(o.nombre_tecnico || '').trim();
  if (nom) return nom;
  const usr = String(o.usuario_legaliza || '').trim();
  if (usr) return usr;
  const uni = String(o.desunidad || '').trim();
  if (uni) return uni;
  return 'SIN TÉCNICO';
}

function obtenerCiclo(o) {
  if (o?.ciclo !== null && o?.ciclo !== undefined && String(o.ciclo).trim() !== '') {
    return String(o.ciclo).trim();
  }
  return 'SIN CICLO';
}

function obtenerEtiquetaCiclo(o) {
  const cod = obtenerCiclo(o);
  const desc = String(o?.descripcion_ciclo || '').trim();
  if (cod === 'SIN CICLO') return desc || 'SIN CICLO';
  return desc ? `${cod} - ${desc}` : cod;
}

function clasificarFolio(o) {
  const folio = normalizarTexto(o.actividad_folio);
  const desc = normalizarTexto(o.actividad_desc);
  const combinado = `${folio} ${desc}`;

  if (folio.includes('RECONEX') || folio.includes('RECO') || desc.includes('RECONEX')) {
    return 'RECONEXION';
  }
  if (combinado.includes('SEGUIM')) {
    return 'SEGUIMIENTO';
  }
  if (folio.includes('SUSPENS') || desc.includes('SUSPENS')) {
    return 'SUSPENSION';
  }
  return 'OTRA';
}

function agruparConteos(lista, selectorClave) {
  const mapa = new Map();
  for (const item of lista) {
    const clave = String(selectorClave(item) || 'SIN ESTADO').trim() || 'SIN ESTADO';
    mapa.set(clave, (mapa.get(clave) || 0) + 1);
  }
  return Array.from(mapa.entries())
    .map(([estado, cantidad]) => ({ estado, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad || a.estado.localeCompare(b.estado, 'es'));
}

function valorParaOrden(fila, key) {
  if (key === 'ordenReconexion') {
    return fila.tieneReconexion ? fila.ordenReconexion : null;
  }
  if (key === 'tecnicoReconexion') {
    return fila.tieneReconexion ? fila.tecnicoReconexion : '';
  }
  if (key === 'fechaReconexion') {
    return fila.tieneReconexion ? fila.fechaReconexion : null;
  }
  return fila[key];
}

export default function ModuloCruceReconexiones({ ordenes = [], zonaActiva }) {
  const periodoActual = useMemo(() => obtenerPeriodoActualBogota(), []);

  const [registrosZona, setRegistrosZona] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  const [busqueda, setBusqueda] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState(() => obtenerPeriodoActualBogota());
  const [filtroContrato, setFiltroContrato] = useState('TODOS');
  const [filtroCiclo, setFiltroCiclo] = useState('TODOS');
  const [filtroTipoOrigen, setFiltroTipoOrigen] = useState('TODOS');
  const [filtroTecnicoOrigen, setFiltroTecnicoOrigen] = useState('TODOS');
  const [estadoReconexion, setEstadoReconexion] = useState('TODOS');
  const [modoVista, setModoVista] = useState('CONTRATO_PERIODO');
  const [contratosExpandidos, setContratosExpandidos] = useState(() => new Set());

  const [ordenColumna, setOrdenColumna] = useState({
    key: 'periodoCartera',
    dir: 'desc'
  });

  async function cargarOrdenesZona() {
    const zonaId = zonaActiva?.zona_id || zonaActiva?.id;

    setCargando(true);
    setErrorCarga('');

    try {
      const acumulado = [];
      const tamPagina = 1000;
      let desde = 0;
      let seguir = true;

      while (seguir) {
        let query = supabase
          .from('ordenes_operativas')
          .select(
            'order_id, zona_id, zona_operativa_desc, ciclo, descripcion_ciclo, producto, contrato, periodo_factura, direccion, barrio, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, estado_causal, fecha_asignacion, fecha_legalizacion, final_ejecucion, fecha_cambio_estado, fecha_pago, fecha_aplicacion, valor_pago, valor_financiado, valor_deuda, saldo_mora'
          )
          .order('order_id', { ascending: true })
          .range(desde, desde + tamPagina - 1);

        if (zonaId) {
          query = query.eq('zona_id', zonaId);
        }

        const { data, error } = await query;
        if (error) throw error;

        if (data && data.length > 0) {
          acumulado.push(...data);
          desde += tamPagina;
          if (data.length < tamPagina) seguir = false;
        } else {
          seguir = false;
        }
      }

      setRegistrosZona(acumulado);
    } catch (err) {
      console.error('Error cargando órdenes para cruce:', err);
      setErrorCarga(err.message || 'Error al consultar órdenes en Supabase');
      setRegistrosZona(ordenes);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarOrdenesZona();
  }, [zonaActiva?.zona_id, zonaActiva?.id]);

  const fuenteBruta = registrosZona.length > 0 ? registrosZona : ordenes;

  const totalAnuladasExcluidas = useMemo(
    () => fuenteBruta.filter((o) => esOrdenAnulada(o)).length,
    [fuenteBruta]
  );

  const fuenteDatos = useMemo(
    () => fuenteBruta.filter((o) => !esOrdenAnulada(o)),
    [fuenteBruta]
  );

  const { paresOrigenReconexion, reconexionesFuente, conteoInsumos } = useMemo(() => {
    const origenes = [];
    const reconexiones = [];
    let totalSusp = 0;
    let totalSeg = 0;
    let totalOtras = 0;

    for (const o of fuenteDatos) {
      if (esOrdenAnulada(o)) continue;
      const tipo = clasificarFolio(o);
      if (tipo === 'SUSPENSION') {
        totalSusp += 1;
        origenes.push({ ...o, _tipoOrigen: 'SUSPENSION' });
      } else if (tipo === 'SEGUIMIENTO') {
        totalSeg += 1;
        origenes.push({ ...o, _tipoOrigen: 'SEGUIMIENTO' });
      } else if (tipo === 'RECONEXION') {
        reconexiones.push(o);
      } else {
        totalOtras += 1;
      }
    }

    const mapaReconexionesPorProducto = new Map();
    for (const rec of reconexiones) {
      const prod =
        rec.producto !== null && rec.producto !== undefined ? String(rec.producto).trim() : '';
      if (!prod) continue;
      if (!mapaReconexionesPorProducto.has(prod)) {
        mapaReconexionesPorProducto.set(prod, []);
      }
      mapaReconexionesPorProducto.get(prod).push(rec);
    }

    for (const lista of mapaReconexionesPorProducto.values()) {
      lista.sort((a, b) => {
        const diff = obtenerTimestamp(a) - obtenerTimestamp(b);
        if (diff !== 0) return diff;
        return Number(a.order_id || 0) - Number(b.order_id || 0);
      });
    }

    const pares = origenes.map((orig) => {
      const tOrig = obtenerTimestamp(orig);
      const prodOrig =
        orig.producto !== null && orig.producto !== undefined ? String(orig.producto).trim() : '';

      const candidatas = prodOrig ? mapaReconexionesPorProducto.get(prodOrig) || [] : [];

      const reconEncontrada =
        candidatas.find((rec) => {
          const tRec = obtenerTimestamp(rec);
          return tOrig === 0 || tRec === 0 || tRec >= tOrig;
        }) || null;

      const tRec = reconEncontrada ? obtenerTimestamp(reconEncontrada) : null;
      const diasTranscurridos =
        reconEncontrada && tOrig > 0 && tRec > 0
          ? Math.max(0, Math.round(((tRec - tOrig) / 86400000) * 10) / 10)
          : null;

      const periodoCartera = normalizarPeriodo(orig.periodo_factura);
      const periodoPago = periodoDesdeFechaPago(orig);
      const valorPagoNeto =
        orig._tipoOrigen === 'RECONEXION' ? 0 : Number(orig.valor_pago) || 0;
      const valorFinanciado = Number(orig.valor_financiado) || 0;

      return {
        id: `${orig.order_id}_${reconEncontrada?.order_id || 'SIN'}`,
        zonaOperativaDesc: orig.zona_operativa_desc || zonaActiva?.zona_nombre || '',
        periodoCartera,
        periodoPago,
        ciclo: obtenerCiclo(orig),
        cicloEtiqueta: obtenerEtiquetaCiclo(orig),
        descripcionCiclo: orig.descripcion_ciclo || '',
        tipoOrigen: orig._tipoOrigen,
        actividadOrigen: orig.actividad_desc || orig.actividad_folio || orig._tipoOrigen,
        ordenOrigen: orig.order_id,
        contrato: orig.contrato,
        producto: orig.producto,
        direccion: orig.direccion || orig.barrio || '-',
        cuadrillaOrigen: orig.desunidad || '-',
        tecnicoOrigen: obtenerTecnico(orig),
        estadoOrigen: orig.estado_orden || 'SIN ESTADO',
        valorDeuda: orig.valor_deuda ?? null,
        saldoMora: orig.saldo_mora ?? null,
        valorPagoNeto,
        valorFinanciado,
        fechaPago: orig.fecha_pago || orig.fecha_aplicacion || null,
        fechaOrigen:
          orig.fecha_legalizacion ||
          orig.fecha_cambio_estado ||
          orig.final_ejecucion ||
          orig.fecha_asignacion ||
          null,
        tieneReconexion: Boolean(reconEncontrada),
        ordenReconexion: reconEncontrada?.order_id || null,
        cuadrillaReconexion: reconEncontrada?.desunidad || '-',
        tecnicoReconexion: reconEncontrada ? obtenerTecnico(reconEncontrada) : 'SIN TÉCNICO',
        estadoReconexion: reconEncontrada?.estado_orden || 'Sin reconexión',
        fechaReconexion: reconEncontrada
          ? reconEncontrada.fecha_legalizacion ||
            reconEncontrada.fecha_cambio_estado ||
            reconEncontrada.final_ejecucion ||
            reconEncontrada.fecha_asignacion ||
            null
          : null,
        diasTranscurridos
      };
    });

    pares.sort((a, b) => {
      const cmpPer = compararPeriodoDesc(a.periodoCartera, b.periodoCartera);
      if (cmpPer !== 0) return cmpPer;
      const cmpCiclo = a.ciclo.localeCompare(b.ciclo, 'es', { numeric: true });
      if (cmpCiclo !== 0) return cmpCiclo;
      return Number(a.ordenOrigen || 0) - Number(b.ordenOrigen || 0);
    });

    return {
      paresOrigenReconexion: pares,
      reconexionesFuente: reconexiones,
      conteoInsumos: {
        totalOrdenesProp: fuenteDatos.length,
        totalSuspensiones: totalSusp,
        totalSeguimientos: totalSeg,
        totalReconexiones: reconexiones.length,
        totalOtras
      }
    };
  }, [fuenteDatos, zonaActiva?.zona_nombre]);

  const periodosDisponibles = useMemo(() => {
    const set = new Set([periodoActual]);
    for (const p of paresOrigenReconexion) {
      if (p.periodoCartera) set.add(p.periodoCartera);
      if (p.periodoPago) set.add(p.periodoPago);
    }
    return ['TODOS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [paresOrigenReconexion, periodoActual]);

  const contratosDisponibles = useMemo(() => {
    const set = new Set(
      paresOrigenReconexion
        .map((p) => (p.contrato !== null && p.contrato !== undefined ? String(p.contrato) : ''))
        .filter(Boolean)
    );
    return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))];
  }, [paresOrigenReconexion]);

  const ciclosDisponibles = useMemo(() => {
    const mapa = new Map();
    for (const p of paresOrigenReconexion) {
      if (!mapa.has(p.ciclo)) {
        mapa.set(p.ciclo, p.cicloEtiqueta);
      }
    }
    const ordenados = Array.from(mapa.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'es', { numeric: true })
    );
    return [['TODOS', 'TODOS'], ...ordenados];
  }, [paresOrigenReconexion]);

  const tecnicosDisponibles = useMemo(() => {
    const set = new Set(paresOrigenReconexion.map((p) => p.tecnicoOrigen).filter(Boolean));
    return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [paresOrigenReconexion]);

  function toggleOrdenColumna(key) {
    setOrdenColumna((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc'
    }));
  }

  function toggleExpandirContrato(contratoKey) {
    setContratosExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(contratoKey)) next.delete(contratoKey);
      else next.add(contratoKey);
      return next;
    });
  }

  const filasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtradas = paresOrigenReconexion.filter((p) => {
      if (filtroPeriodo !== 'TODOS') {
        const coincideCartera = p.periodoCartera === filtroPeriodo;
        const coincidePago = p.periodoPago === filtroPeriodo && p.valorPagoNeto > 0;
        if (!coincideCartera && !coincidePago) return false;
      }
      if (filtroContrato !== 'TODOS' && String(p.contrato || '') !== filtroContrato) {
        return false;
      }
      if (filtroCiclo !== 'TODOS' && p.ciclo !== filtroCiclo) return false;
      if (filtroTipoOrigen !== 'TODOS' && p.tipoOrigen !== filtroTipoOrigen) return false;
      if (estadoReconexion === 'CON_RECONEXION' && !p.tieneReconexion) return false;
      if (estadoReconexion === 'SIN_RECONEXION' && p.tieneReconexion) return false;
      if (filtroTecnicoOrigen !== 'TODOS' && p.tecnicoOrigen !== filtroTecnicoOrigen) {
        return false;
      }

      if (q) {
        const match =
          String(p.periodoCartera || '').toLowerCase().includes(q) ||
          String(p.periodoPago || '').toLowerCase().includes(q) ||
          String(p.ciclo || '').toLowerCase().includes(q) ||
          String(p.descripcionCiclo || '').toLowerCase().includes(q) ||
          String(p.tipoOrigen || '').toLowerCase().includes(q) ||
          String(p.actividadOrigen || '').toLowerCase().includes(q) ||
          String(p.ordenOrigen || '').toLowerCase().includes(q) ||
          String(p.ordenReconexion || '').toLowerCase().includes(q) ||
          String(p.contrato || '').toLowerCase().includes(q) ||
          String(p.producto || '').toLowerCase().includes(q) ||
          String(p.tecnicoOrigen || '').toLowerCase().includes(q) ||
          String(p.tecnicoReconexion || '').toLowerCase().includes(q) ||
          String(p.direccion || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });

    const colDef =
      COLUMNAS_CRUCE.find((c) => c.key === ordenColumna.key) || COLUMNAS_CRUCE[0];
    const factor = ordenColumna.dir === 'asc' ? 1 : -1;

    return [...filtradas].sort((a, b) => {
      if (colDef.key === 'periodoCartera') {
        return compararPeriodoDesc(a.periodoCartera, b.periodoCartera) * factor;
      }

      const valA = valorParaOrden(a, colDef.key);
      const valB = valorParaOrden(b, colDef.key);

      if (colDef.tipo === 'number') {
        const vacioA = valA === null || valA === undefined || valA === '';
        const vacioB = valB === null || valB === undefined || valB === '';
        if (vacioA && vacioB) return 0;
        if (vacioA) return 1;
        if (vacioB) return -1;

        const numA = Number(valA);
        const numB = Number(valB);
        if (Number.isFinite(numA) && Number.isFinite(numB)) {
          const cmp = numA - numB;
          if (cmp !== 0) return cmp * factor;
        } else {
          const cmp = String(valA).localeCompare(String(valB), 'es', { numeric: true });
          if (cmp !== 0) return cmp * factor;
        }
        return (Number(a.ordenOrigen || 0) - Number(b.ordenOrigen || 0)) * factor;
      }

      if (colDef.tipo === 'date') {
        const timeA = valA ? new Date(valA).getTime() : null;
        const timeB = valB ? new Date(valB).getTime() : null;
        const invA = timeA === null || Number.isNaN(timeA);
        const invB = timeB === null || Number.isNaN(timeB);
        if (invA && invB) return 0;
        if (invA) return 1;
        if (invB) return -1;
        const cmp = timeA - timeB;
        if (cmp !== 0) return cmp * factor;
        return (Number(a.ordenOrigen || 0) - Number(b.ordenOrigen || 0)) * factor;
      }

      const cmp = String(valA || '').localeCompare(String(valB || ''), 'es', {
        sensitivity: 'base'
      });
      if (cmp !== 0) return cmp * factor;
      return (Number(a.ordenOrigen || 0) - Number(b.ordenOrigen || 0)) * factor;
    });
  }, [
    paresOrigenReconexion,
    busqueda,
    filtroPeriodo,
    filtroContrato,
    filtroCiclo,
    filtroTipoOrigen,
    filtroTecnicoOrigen,
    estadoReconexion,
    ordenColumna
  ]);

  const resumenFiltrado = useMemo(() => {
    const suspensiones = filasFiltradas.filter((p) => p.tipoOrigen === 'SUSPENSION');
    const seguimientos = filasFiltradas.filter((p) => p.tipoOrigen === 'SEGUIMIENTO');
    const conRecon = filasFiltradas.filter((p) => p.tieneReconexion);
    const sinRecon = filasFiltradas.filter((p) => !p.tieneReconexion);
    const seguimientosConRecon = seguimientos.filter((p) => p.tieneReconexion).length;

    const filasCarteraPeriodo =
      filtroPeriodo === 'TODOS'
        ? filasFiltradas
        : filasFiltradas.filter((p) => p.periodoCartera === filtroPeriodo);

    const filasPagoPeriodo =
      filtroPeriodo === 'TODOS'
        ? filasFiltradas
        : filasFiltradas.filter((p) => p.periodoPago === filtroPeriodo);

    const totalDeuda = filasCarteraPeriodo.reduce(
      (acc, p) => acc + (Number(p.valorDeuda) || 0),
      0
    );
    const totalMora = filasCarteraPeriodo.reduce(
      (acc, p) => acc + (Number(p.saldoMora) || 0),
      0
    );
    const totalPago = filasPagoPeriodo.reduce(
      (acc, p) => acc + (Number(p.valorPagoNeto) || 0),
      0
    );
    const totalFinanciado = filasCarteraPeriodo.reduce(
      (acc, p) => acc + (Number(p.valorFinanciado) || 0),
      0
    );

    const q = busqueda.trim().toLowerCase();
    const reconexionesEnContexto = reconexionesFuente.filter((r) => {
      if (filtroPeriodo !== 'TODOS') {
        const perOrd = normalizarPeriodo(r.periodo_factura);
        const perPag = periodoDesdeFechaPago(r);
        if (perOrd !== filtroPeriodo && perPag !== filtroPeriodo) return false;
      }
      if (filtroContrato !== 'TODOS' && String(r.contrato || '') !== filtroContrato) {
        return false;
      }
      if (filtroCiclo !== 'TODOS' && obtenerCiclo(r) !== filtroCiclo) return false;
      if (filtroTecnicoOrigen !== 'TODOS' && obtenerTecnico(r) !== filtroTecnicoOrigen) {
        return false;
      }
      if (q) {
        const match =
          String(r.ciclo || '').toLowerCase().includes(q) ||
          String(r.descripcion_ciclo || '').toLowerCase().includes(q) ||
          String(r.order_id || '').toLowerCase().includes(q) ||
          String(r.contrato || '').toLowerCase().includes(q) ||
          String(r.producto || '').toLowerCase().includes(q) ||
          String(r.nombre_tecnico || '').toLowerCase().includes(q) ||
          String(r.direccion || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const ordenesReconUnicasVinculadas = new Set(
      conRecon.map((p) => p.ordenReconexion).filter((id) => id !== null && id !== undefined)
    ).size;

    return {
      totalAnalizadas: filasFiltradas.length,
      totalSuspensiones: suspensiones.length,
      totalSeguimientos: seguimientos.length,
      conRecon: conRecon.length,
      sinRecon: sinRecon.length,
      seguimientosConRecon,
      ordenesReconUnicasVinculadas,
      totalReconexionesFuente: reconexionesEnContexto.length,
      totalDeuda,
      totalMora,
      totalPago,
      totalFinanciado,
      estadosSuspension: agruparConteos(suspensiones, (p) => p.estadoOrigen),
      estadosSeguimiento: agruparConteos(seguimientos, (p) => p.estadoOrigen),
      estadosReconexionVinculada: agruparConteos(conRecon, (p) => p.estadoReconexion),
      estadosReconexionFuente: agruparConteos(
        reconexionesEnContexto,
        (r) => r.estado_orden || 'SIN ESTADO'
      )
    };
  }, [
    filasFiltradas,
    reconexionesFuente,
    filtroPeriodo,
    filtroContrato,
    filtroCiclo,
    filtroTecnicoOrigen,
    busqueda
  ]);

  const resumenPorPeriodo = useMemo(() => {
    const mapa = new Map();

    const ensure = (periodo) => {
      const key = periodo || 'SIN_PERIODO';
      if (!mapa.has(key)) {
        mapa.set(key, {
          periodo: key,
          deuda: 0,
          mora: 0,
          pago: 0,
          financiado: 0,
          ordenes: 0
        });
      }
      return mapa.get(key);
    };

    for (const f of filasFiltradas) {
      if (f.periodoCartera) {
        const entry = ensure(f.periodoCartera);
        entry.deuda += Number(f.valorDeuda) || 0;
        entry.mora += Number(f.saldoMora) || 0;
        entry.financiado += Number(f.valorFinanciado) || 0;
        entry.ordenes += 1;
      } else {
        const entry = ensure('SIN_PERIODO');
        entry.deuda += Number(f.valorDeuda) || 0;
        entry.mora += Number(f.saldoMora) || 0;
        entry.financiado += Number(f.valorFinanciado) || 0;
        entry.ordenes += 1;
      }

      if (f.valorPagoNeto > 0) {
        const pEntry = ensure(f.periodoPago || f.periodoCartera || 'SIN_PERIODO');
        pEntry.pago += Number(f.valorPagoNeto) || 0;
      }
    }

    return Array.from(mapa.values()).sort((a, b) =>
      compararPeriodoDesc(a.periodo, b.periodo)
    );
  }, [filasFiltradas]);

  const resumenPorContrato = useMemo(() => {
    const mapaContrato = new Map();

    for (const f of filasFiltradas) {
      const contratoKey =
        f.contrato !== null && f.contrato !== undefined && String(f.contrato).trim() !== ''
          ? String(f.contrato).trim()
          : 'SIN_CONTRATO';
      const periodoCarteraKey = f.periodoCartera || 'SIN_PERIODO';
      const periodoPagoKey = f.periodoPago || f.periodoCartera || 'SIN_PERIODO';

      if (!mapaContrato.has(contratoKey)) {
        mapaContrato.set(contratoKey, {
          contrato: contratoKey,
          deuda: 0,
          mora: 0,
          pago: 0,
          financiado: 0,
          ordenes: 0,
          periodos: new Map()
        });
      }

      const cEntry = mapaContrato.get(contratoKey);
      cEntry.deuda += Number(f.valorDeuda) || 0;
      cEntry.mora += Number(f.saldoMora) || 0;
      cEntry.financiado += Number(f.valorFinanciado) || 0;
      cEntry.pago += Number(f.valorPagoNeto) || 0;
      cEntry.ordenes += 1;

      if (!cEntry.periodos.has(periodoCarteraKey)) {
        cEntry.periodos.set(periodoCarteraKey, {
          periodo: periodoCarteraKey,
          deuda: 0,
          mora: 0,
          pago: 0,
          financiado: 0,
          ordenes: 0,
          filas: []
        });
      }
      const pCar = cEntry.periodos.get(periodoCarteraKey);
      pCar.deuda += Number(f.valorDeuda) || 0;
      pCar.mora += Number(f.saldoMora) || 0;
      pCar.financiado += Number(f.valorFinanciado) || 0;
      pCar.ordenes += 1;
      pCar.filas.push(f);

      if (f.valorPagoNeto > 0 && periodoPagoKey !== periodoCarteraKey) {
        if (!cEntry.periodos.has(periodoPagoKey)) {
          cEntry.periodos.set(periodoPagoKey, {
            periodo: periodoPagoKey,
            deuda: 0,
            mora: 0,
            pago: 0,
            financiado: 0,
            ordenes: 0,
            filas: []
          });
        }
        cEntry.periodos.get(periodoPagoKey).pago += Number(f.valorPagoNeto) || 0;
      } else if (f.valorPagoNeto > 0) {
        pCar.pago += Number(f.valorPagoNeto) || 0;
      }
    }

    return Array.from(mapaContrato.values())
      .map((c) => ({
        ...c,
        periodosLista: Array.from(c.periodos.values()).sort((a, b) =>
          compararPeriodoDesc(a.periodo, b.periodo)
        )
      }))
      .sort((a, b) => b.deuda - a.deuda || a.contrato.localeCompare(b.contrato, 'es', { numeric: true }));
  }, [filasFiltradas]);

  function exportarExcel() {
    const wb = XLSX.utils.book_new();

    const resumenRows = [];
    for (const c of resumenPorContrato) {
      resumenRows.push({
        NIVEL: 'GENERAL_CONTRATO',
        CONTRATO: c.contrato,
        PERIODO: 'TODOS_EN_FILTRO',
        ORDENES: c.ordenes,
        VALOR_DEUDA: Number(c.deuda.toFixed(2)),
        SALDO_MORA: Number(c.mora.toFixed(2)),
        PAGO_NETO: Number(c.pago.toFixed(2)),
        FINANCIADO: Number(c.financiado.toFixed(2))
      });
      for (const p of c.periodosLista) {
        resumenRows.push({
          NIVEL: 'PERIODO',
          CONTRATO: c.contrato,
          PERIODO: p.periodo,
          ORDENES: p.ordenes,
          VALOR_DEUDA: Number(p.deuda.toFixed(2)),
          SALDO_MORA: Number(p.mora.toFixed(2)),
          PAGO_NETO: Number(p.pago.toFixed(2)),
          FINANCIADO: Number(p.financiado.toFixed(2))
        });
      }
    }
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(resumenRows),
      'Resumen_Contrato_Periodo'
    );

    const detalleRows = filasFiltradas.map((f, i) => ({
      ITEM: i + 1,
      ZONA_OPERATIVA: f.zonaOperativaDesc ?? '',
      PERIODO_CARTERA: f.periodoCartera ?? '',
      PERIODO_PAGO: f.periodoPago ?? '',
      CICLO: f.ciclo ?? '',
      DESCRIPCION_CICLO: f.descripcionCiclo ?? '',
      TIPO_ORIGEN: f.tipoOrigen ?? '',
      ACTIVIDAD_ORIGEN: f.actividadOrigen ?? '',
      CONTRATO: f.contrato ?? '',
      PRODUCTO: f.producto ?? '',
      DIRECCION: f.direccion ?? '',
      ORDEN_ORIGEN: f.ordenOrigen ?? '',
      VALOR_DEUDA: f.valorDeuda !== null && f.valorDeuda !== undefined ? Number(f.valorDeuda) : '',
      SALDO_MORA: f.saldoMora !== null && f.saldoMora !== undefined ? Number(f.saldoMora) : '',
      PAGO_NETO: Number(f.valorPagoNeto || 0),
      FINANCIADO: Number(f.valorFinanciado || 0),
      FECHA_PAGO: formatearFecha(f.fechaPago),
      TECNICO_ORIGEN: f.tecnicoOrigen ?? '',
      CUADRILLA_ORIGEN: f.cuadrillaOrigen ?? '',
      FECHA_ORIGEN: formatearFecha(f.fechaOrigen),
      ESTADO_ORIGEN: f.estadoOrigen ?? '',
      TIENE_RECONEXION: f.tieneReconexion ? 'SI' : 'NO',
      ORDEN_RECONEXION: f.ordenReconexion ?? '',
      TECNICO_RECONEXION: f.tieneReconexion ? f.tecnicoReconexion : '',
      CUADRILLA_RECONEXION: f.tieneReconexion ? f.cuadrillaReconexion : '',
      FECHA_RECONEXION: f.tieneReconexion ? formatearFecha(f.fechaReconexion) : '',
      ESTADO_RECONEXION: f.estadoReconexion ?? '',
      DIAS_ENTRE_ORIGEN_Y_RECON: f.diasTranscurridos ?? ''
    }));

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(detalleRows),
      'Detalle_Cruces'
    );

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    const perSlug = filtroPeriodo === 'TODOS' ? 'HISTORICO' : filtroPeriodo.replace(/\s+/g, '_');
    const hoy = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `SUSP_SEG_RECONEXIONES_${zonaSlug}_${perSlug}_${hoy}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-8 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Suspensiones</p>
          <p className="text-2xl font-bold text-blue-400 mt-1">
            {resumenFiltrado.totalSuspensiones}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Seg.: {resumenFiltrado.totalSeguimientos}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Reconex. vinculadas</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">
            {resumenFiltrado.ordenesReconUnicasVinculadas}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Cruces: {resumenFiltrado.conRecon} ({resumenFiltrado.seguimientosConRecon} seg.)
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Reconex. en contexto</p>
          <p className="text-2xl font-bold text-cyan-400 mt-1">
            {resumenFiltrado.totalReconexionesFuente}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Período: {filtroPeriodo}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Sin reconexión</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{resumenFiltrado.sinRecon}</p>
          <p className="text-[11px] text-slate-500 mt-1">Sobre {resumenFiltrado.totalAnalizadas}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Contratos activos</p>
          <p className="text-2xl font-bold text-white mt-1">{resumenPorContrato.length}</p>
          <p className="text-[11px] text-slate-500 mt-1">Excl. {totalAnuladasExcluidas} anul.</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Deuda ({filtroPeriodo})</p>
          <p className="text-lg font-bold text-slate-100 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalDeuda)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Mora: {formatearMoneda(resumenFiltrado.totalMora)}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Recaudo ({filtroPeriodo})</p>
          <p className="text-lg font-bold text-emerald-300 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalPago)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Por fecha_pago</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Financiado ({filtroPeriodo})</p>
          <p className="text-lg font-bold text-indigo-300 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalFinanciado)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Acuerdos / diferidos</p>
        </div>
      </div>

      {/* Acumulado por período */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">
            Acumulado por Período (Cartera por periodo_factura • Recaudo por fecha_pago)
          </h4>
          <span className="text-[11px] text-slate-400">
            Período actual Bogotá: <strong className="text-white">{periodoActual}</strong>
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {resumenPorPeriodo.map((p) => (
            <button
              key={p.periodo}
              type="button"
              onClick={() => setFiltroPeriodo(p.periodo)}
              className={`text-left rounded-lg border p-3 transition cursor-pointer ${
                filtroPeriodo === p.periodo
                  ? 'bg-blue-950/50 border-blue-600'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-indigo-300">{p.periodo}</span>
                <span className="text-[11px] text-slate-400">{p.ordenes} órd.</span>
              </div>
              <p className="text-sm font-mono font-bold text-white mt-1">
                {formatearMoneda(p.deuda)}
              </p>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                <span>Pago: {formatearMoneda(p.pago)}</span>
                <span>Fin: {formatearMoneda(p.financiado)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Estados */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">
              Estados de Suspensiones (y Seguimientos)
            </h4>
            <span className="text-[11px] text-slate-400">
              {resumenFiltrado.totalSuspensiones} susp. • {resumenFiltrado.totalSeguimientos} seg.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {resumenFiltrado.estadosSuspension.length === 0 ? (
              <span className="text-xs text-slate-500">Sin suspensiones en el filtro.</span>
            ) : (
              resumenFiltrado.estadosSuspension.map((item) => (
                <span
                  key={`susp_${item.estado}`}
                  className="inline-flex items-center gap-1.5 text-xs bg-blue-950/50 border border-blue-800/70 text-blue-200 px-2.5 py-1 rounded-lg"
                >
                  <span>{item.estado}</span>
                  <strong className="font-mono text-white">{item.cantidad}</strong>
                </span>
              ))
            )}
          </div>
          {resumenFiltrado.estadosSeguimiento.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <p className="text-[11px] text-slate-400">Seguimientos por estado:</p>
              <div className="flex flex-wrap gap-2">
                {resumenFiltrado.estadosSeguimiento.map((item) => (
                  <span
                    key={`seg_${item.estado}`}
                    className="inline-flex items-center gap-1.5 text-[11px] bg-cyan-950/50 border border-cyan-800/70 text-cyan-200 px-2 py-0.5 rounded-md"
                  >
                    <span>{item.estado}</span>
                    <strong className="font-mono text-white">{item.cantidad}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">
              Estados de Reconexiones
            </h4>
            <span className="text-[11px] text-slate-400">
              {resumenFiltrado.conRecon} vinculadas • {resumenFiltrado.sinRecon} sin recon.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {resumenFiltrado.estadosReconexionVinculada.length === 0 ? (
              <span className="text-xs text-slate-500">Sin reconexiones vinculadas en el filtro.</span>
            ) : (
              resumenFiltrado.estadosReconexionVinculada.map((item) => (
                <span
                  key={`rec_v_${item.estado}`}
                  className="inline-flex items-center gap-1.5 text-xs bg-emerald-950/50 border border-emerald-800/70 text-emerald-200 px-2.5 py-1 rounded-lg"
                >
                  <span>{item.estado}</span>
                  <strong className="font-mono text-white">{item.cantidad}</strong>
                </span>
              ))
            )}
          </div>
          {resumenFiltrado.estadosReconexionFuente.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <p className="text-[11px] text-slate-400">
                Universo de reconexiones en contexto por estado:
              </p>
              <div className="flex flex-wrap gap-2">
                {resumenFiltrado.estadosReconexionFuente.map((item) => (
                  <span
                    key={`rec_f_${item.estado}`}
                    className="inline-flex items-center gap-1.5 text-[11px] bg-slate-800 border border-slate-700 text-slate-200 px-2 py-0.5 rounded-md"
                  >
                    <span>{item.estado}</span>
                    <strong className="font-mono text-emerald-300">{item.cantidad}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Contenedor principal */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white flex items-center gap-2">
              <GitCompare size={16} className="text-blue-400" />
              Comparativa Suspensión / Seguimiento vs. Reconexión —{' '}
              {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-xs text-slate-400">
              {cargando
                ? 'Consultando órdenes de la zona en Supabase...'
                : `Mostrando ${filasFiltradas.length} registro(s) • Período: ${filtroPeriodo} • Activas: ${conteoInsumos.totalOrdenesProp} (${conteoInsumos.totalSuspensiones} susp., ${conteoInsumos.totalSeguimientos} seg., ${conteoInsumos.totalReconexiones} recon.)`}
            </p>
            {errorCarga && <p className="text-xs text-rose-400 mt-1">{errorCarga}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setModoVista('CONTRATO_PERIODO')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  modoVista === 'CONTRATO_PERIODO'
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Contrato + Período
              </button>
              <button
                type="button"
                onClick={() => setModoVista('DETALLE')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  modoVista === 'DETALLE'
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Detalle Grilla
              </button>
            </div>

            <button
              type="button"
              onClick={cargarOrdenesZona}
              disabled={cargando}
              className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-medium px-3 py-1.5 rounded-lg cursor-pointer"
            >
              <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} /> Actualizar
            </button>

            <button
              type="button"
              onClick={exportarExcel}
              disabled={filasFiltradas.length === 0}
              className="flex items-center gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer"
            >
              <FileSpreadsheet size={14} /> Exportar Excel ({filasFiltradas.length})
            </button>
          </div>
        </div>

        {/* Filtros */}
        <div className="p-4 bg-slate-950/50 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Buscar</label>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Contrato, producto, orden, técnico..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Período (MM YYYY)</label>
            <select
              value={filtroPeriodo}
              onChange={(e) => setFiltroPeriodo(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {periodosDisponibles.map((per) => (
                <option key={per} value={per}>
                  {per === 'TODOS' ? 'Todos los períodos (acumulado)' : per}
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
                  {c === 'TODOS' ? 'Todos los contratos' : c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Ciclo</label>
            <select
              value={filtroCiclo}
              onChange={(e) => setFiltroCiclo(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {ciclosDisponibles.map(([valor, etiqueta]) => (
                <option key={valor} value={valor}>
                  {etiqueta}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Técnico Origen</label>
            <select
              value={filtroTecnicoOrigen}
              onChange={(e) => setFiltroTecnicoOrigen(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {tecnicosDisponibles.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Tipo / Reconexión</label>
            <div className="flex gap-1.5">
              <select
                value={filtroTipoOrigen}
                onChange={(e) => setFiltroTipoOrigen(e.target.value)}
                className="w-1/2 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-white"
              >
                <option value="TODOS">Susp+Seg</option>
                <option value="SUSPENSION">Susp.</option>
                <option value="SEGUIMIENTO">Seg.</option>
              </select>
              <select
                value={estadoReconexion}
                onChange={(e) => setEstadoReconexion(e.target.value)}
                className="w-1/2 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-white"
              >
                <option value="TODOS">Todos</option>
                <option value="CON_RECONEXION">C/ Rec.</option>
                <option value="SIN_RECONEXION">Sin Rec.</option>
              </select>
            </div>
          </div>
        </div>

        {/* Vista Contrato + Período */}
        {modoVista === 'CONTRATO_PERIODO' ? (
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/95 text-slate-300 uppercase sticky top-0 z-10">
                <tr>
                  <th className="p-3">Contrato / Período</th>
                  <th className="p-3 text-right">Órdenes</th>
                  <th className="p-3 text-right">Deuda</th>
                  <th className="p-3 text-right">Saldo Mora</th>
                  <th className="p-3 text-right">Recaudo</th>
                  <th className="p-3 text-right">Financiado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {cargando ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-400">
                      Cargando resumen por contrato y período...
                    </td>
                  </tr>
                ) : resumenPorContrato.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-400">
                      No hay contratos en el filtro seleccionado.
                    </td>
                  </tr>
                ) : (
                  resumenPorContrato.map((c) => {
                    const abierta = contratosExpandidos.has(c.contrato);
                    return (
                      <>
                        <tr
                          key={`c_${c.contrato}`}
                          onClick={() => toggleExpandirContrato(c.contrato)}
                          className="bg-slate-900/90 hover:bg-slate-800/70 cursor-pointer font-semibold"
                        >
                          <td className="p-3 font-mono text-white flex items-center gap-2">
                            {abierta ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            <span>Contrato {c.contrato}</span>
                            <span className="text-[11px] font-normal text-slate-400">
                              ({c.periodosLista.length} período(s))
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono text-slate-200">{c.ordenes}</td>
                          <td className="p-3 text-right font-mono text-slate-100">
                            {formatearMoneda(c.deuda)}
                          </td>
                          <td className="p-3 text-right font-mono text-amber-300">
                            {formatearMoneda(c.mora)}
                          </td>
                          <td className="p-3 text-right font-mono text-emerald-300">
                            {formatearMoneda(c.pago)}
                          </td>
                          <td className="p-3 text-right font-mono text-indigo-300">
                            {formatearMoneda(c.financiado)}
                          </td>
                        </tr>
                        {abierta &&
                          c.periodosLista.map((p) => (
                            <tr
                              key={`cp_${c.contrato}_${p.periodo}`}
                              className="bg-slate-950/70 text-slate-300"
                            >
                              <td className="p-2.5 pl-10 font-mono text-indigo-300">
                                Período {p.periodo}
                              </td>
                              <td className="p-2.5 text-right font-mono">{p.ordenes}</td>
                              <td className="p-2.5 text-right font-mono">
                                {formatearMoneda(p.deuda)}
                              </td>
                              <td className="p-2.5 text-right font-mono text-amber-200">
                                {formatearMoneda(p.mora)}
                              </td>
                              <td className="p-2.5 text-right font-mono text-emerald-200">
                                {formatearMoneda(p.pago)}
                              </td>
                              <td className="p-2.5 text-right font-mono text-indigo-200">
                                {formatearMoneda(p.financiado)}
                              </td>
                            </tr>
                          ))}
                      </>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Vista Detalle Grilla */
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/95 text-slate-300 uppercase sticky top-0 z-10">
                <tr>
                  {COLUMNAS_CRUCE.map((col) => {
                    const activa = ordenColumna.key === col.key;
                    const esDerecha = col.align === 'right';
                    return (
                      <th
                        key={col.key}
                        onClick={() => toggleOrdenColumna(col.key)}
                        title={`Ordenar por ${col.label}`}
                        className={`p-3 cursor-pointer select-none hover:bg-slate-700/80 hover:text-white transition whitespace-nowrap ${
                          esDerecha ? 'text-right' : ''
                        }`}
                      >
                        <div
                          className={`inline-flex items-center gap-1.5 ${
                            esDerecha ? 'justify-end w-full' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          {activa ? (
                            ordenColumna.dir === 'asc' ? (
                              <ArrowUp size={13} className="text-blue-400" />
                            ) : (
                              <ArrowDown size={13} className="text-blue-400" />
                            )
                          ) : (
                            <ArrowUpDown size={12} className="text-slate-500" />
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {cargando ? (
                  <tr>
                    <td colSpan={COLUMNAS_CRUCE.length} className="p-6 text-center text-slate-400">
                      Cargando registros desde Supabase...
                    </td>
                  </tr>
                ) : filasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={COLUMNAS_CRUCE.length} className="p-6 text-center text-slate-400">
                      No hay registros que coincidan con el filtro seleccionado.
                    </td>
                  </tr>
                ) : (
                  filasFiltradas.map((f) => (
                    <tr key={f.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-indigo-300 whitespace-nowrap">
                        {f.periodoCartera || '-'}
                      </td>
                      <td
                        className="p-3 font-mono font-semibold text-indigo-300 whitespace-nowrap"
                        title={f.descripcionCiclo || f.ciclo}
                      >
                        {f.ciclo}
                      </td>
                      <td className="p-3 font-mono font-semibold text-emerald-300">
                        {f.producto || '-'}
                      </td>
                      <td className="p-3 font-mono text-slate-200">{f.contrato || '-'}</td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            f.tipoOrigen === 'SEGUIMIENTO'
                              ? 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                              : 'bg-blue-950 text-blue-300 border border-blue-800'
                          }`}
                        >
                          {f.tipoOrigen}
                        </span>
                      </td>
                      <td
                        className="p-3 font-mono text-blue-400 font-semibold"
                        title={f.actividadOrigen}
                      >
                        {f.ordenOrigen}
                      </td>
                      <td className="p-3 text-right font-mono text-slate-200 whitespace-nowrap">
                        {formatearMoneda(f.valorDeuda)}
                      </td>
                      <td className="p-3 text-right font-mono text-amber-300 whitespace-nowrap">
                        {formatearMoneda(f.saldoMora)}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-300 whitespace-nowrap">
                        {formatearMoneda(f.valorPagoNeto)}
                      </td>
                      <td className="p-3 text-right font-mono text-indigo-300 whitespace-nowrap">
                        {formatearMoneda(f.valorFinanciado)}
                      </td>
                      <td className="p-3">{f.tecnicoOrigen}</td>
                      <td className="p-3 whitespace-nowrap">{formatearFecha(f.fechaOrigen)}</td>
                      <td className="p-3 font-mono">
                        {f.tieneReconexion ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <CheckCircle2 size={13} /> {f.ordenReconexion}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <Clock size={13} /> Pendiente
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        {f.tieneReconexion ? f.tecnicoReconexion : '-'}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {f.tieneReconexion ? formatearFecha(f.fechaReconexion) : '-'}
                      </td>
                      <td className="p-3 text-right font-mono text-slate-300">
                        {f.diasTranscurridos !== null ? f.diasTranscurridos : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
