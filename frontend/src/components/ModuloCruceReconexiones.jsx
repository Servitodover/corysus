import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  GitCompare,
  Search,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const COLUMNAS_CRUCE = [
  { key: 'periodoAsignacion', label: 'Período Asig.', tipo: 'string', align: 'left' },
  { key: 'ciclo', label: 'Ciclo', tipo: 'number', align: 'left' },
  { key: 'producto', label: 'Producto', tipo: 'number', align: 'left' },
  { key: 'contrato', label: 'Contrato Usu.', tipo: 'number', align: 'left' },
  { key: 'tipoOrigen', label: 'Tipo', tipo: 'string', align: 'left' },
  { key: 'ordenOrigen', label: 'Orden Origen', tipo: 'number', align: 'left' },
  { key: 'cuadrillaOrigen', label: 'Cuadrilla Orig.', tipo: 'string', align: 'left' },
  { key: 'tecnicoOrigen', label: 'Técnico Orig.', tipo: 'string', align: 'left' },
  { key: 'valorDeuda', label: 'Valor Deuda', tipo: 'number', align: 'right' },
  { key: 'saldoMora', label: 'Saldo Mora', tipo: 'number', align: 'right' },
  { key: 'valorPagoNeto', label: 'Pago', tipo: 'number', align: 'right' },
  { key: 'valorFinanciado', label: 'Financiado', tipo: 'number', align: 'right' },
  { key: 'fechaOrigen', label: 'Fecha Orig.', tipo: 'date', align: 'left' },
  { key: 'estadoCruce', label: 'Estado Recon.', tipo: 'string', align: 'left' },
  { key: 'ordenReconexion', label: 'Orden Recon.', tipo: 'number', align: 'left' },
  { key: 'cuadrillaReconexion', label: 'Cuadrilla Recon.', tipo: 'string', align: 'left' },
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
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const y = partes.find((p) => p.type === 'year')?.value;
  const m = partes.find((p) => p.type === 'month')?.value;
  const day = partes.find((p) => p.type === 'day')?.value;
  return y && m && day ? `${y}-${m}-${day}` : '';
}

function normalizarPeriodo(valor) {
  if (!valor) return '';
  const limpio = String(valor).trim().replace(/\s+/g, ' ');
  const mMesAnio = /^(\d{1,2})[\s\/\-](\d{4})$/.exec(limpio);
  if (mMesAnio) return `${mMesAnio[1].padStart(2, '0')} ${mMesAnio[2]}`;
  const mAnioMes = /^(\d{4})[\s\/\-](\d{1,2})$/.exec(limpio);
  if (mAnioMes) return `${mAnioMes[2].padStart(2, '0')} ${mAnioMes[1]}`;
  return limpio.toUpperCase();
}

function periodoDesdeFechaAsignacion(o) {
  const ymd = fechaEnBogotaYmd(o?.fecha_asignacion);
  if (!ymd) return '';
  const [yyyy, mm] = ymd.split('-');
  return `${mm} ${yyyy}`;
}

function periodoDesdeFechaPago(o) {
  const raw = o?.fecha_pago || o?.fecha_aplicacion;
  const ymd = fechaEnBogotaYmd(raw);
  if (!ymd) return '';
  const [yyyy, mm] = ymd.split('-');
  return `${mm} ${yyyy}`;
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

function esCausalFallo(causalNorm) {
  if (!causalNorm) return false;
  return (
    causalNorm.includes('FALL') ||
    causalNorm.includes('NO EJECUT') ||
    causalNorm.includes('NO EFECT') ||
    causalNorm.includes('NO EXIT') ||
    causalNorm.includes('NO PROCED') ||
    causalNorm.includes('RECHAZ') ||
    causalNorm.includes('IMPOSIB') ||
    causalNorm.includes('ERROR')
  );
}

function esReconexionExitosa(rec) {
  if (!rec) return false;
  const est = normalizarTexto(rec.estado_orden);
  const cau = normalizarTexto(rec.estado_causal);
  if (est.includes('ANUL') || cau.includes('ANULAD') || esCausalFallo(cau)) return false;
  return Boolean(
    rec.fecha_legalizacion ||
      rec.final_ejecucion ||
      est.includes('LEGAL') ||
      est.includes('EJECUT') ||
      est.includes('CUMPL') ||
      est.includes('CERRAD')
  );
}

function obtenerTecnico(o) {
  const nom = String(o.nombre_tecnico || '').trim();
  if (nom) return nom;
  const usr = String(o.usuario_legaliza || '').trim();
  if (usr) return usr;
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

function perteneceAContratoComercial(o, contratoActivo) {
  if (!contratoActivo) return true;
  if (o?.contrato_id && contratoActivo.id) {
    return String(o.contrato_id) === String(contratoActivo.id);
  }
  const ref =
    fechaEnBogotaYmd(o?.fecha_asignacion) ||
    fechaEnBogotaYmd(o?.fecha_legalizacion) ||
    fechaEnBogotaYmd(o?.fecha_cambio_estado);
  if (!ref) return true;
  const ini = String(contratoActivo.fecha_inicio || '').slice(0, 10);
  const fin = String(contratoActivo.fecha_fin || '').slice(0, 10);
  if (ini && ref < ini) return false;
  if (fin && ref > fin) return false;
  return true;
}

function valorParaOrden(fila, key) {
  if (key === 'ordenReconexion') return fila.tieneReconexion ? fila.ordenReconexion : null;
  if (key === 'cuadrillaReconexion') return fila.tieneReconexion ? fila.cuadrillaReconexion : '';
  if (key === 'tecnicoReconexion') return fila.tieneReconexion ? fila.tecnicoReconexion : '';
  if (key === 'fechaReconexion') return fila.tieneReconexion ? fila.fechaReconexion : null;
  return fila[key];
}

export default function ModuloCruceReconexiones({
  ordenes = [],
  zonaActiva,
  contratoActivo = null
}) {
  const periodoActual = useMemo(() => obtenerPeriodoActualBogota(), []);

  const [registrosZona, setRegistrosZona] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  const [busqueda, setBusqueda] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState('TODOS');
  const [filtroContratoUsu, setFiltroContratoUsu] = useState('TODOS');
  const [filtroCiclo, setFiltroCiclo] = useState('TODOS');
  const [filtroTipoOrigen, setFiltroTipoOrigen] = useState('TODOS');
  const [filtroTecnicoOrigen, setFiltroTecnicoOrigen] = useState('TODOS');
  const [estadoReconexion, setEstadoReconexion] = useState('TODOS');
  const [modoVista, setModoVista] = useState('DETALLE');
  const [contratosExpandidos, setContratosExpandidos] = useState(() => new Set());

  const [ordenColumna, setOrdenColumna] = useState({
    key: 'valorDeuda',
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
            'order_id, zona_id, contrato_id, zona_operativa_desc, ciclo, descripcion_ciclo, producto, contrato, periodo_factura, direccion, barrio, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, estado_causal, fecha_asignacion, fecha_legalizacion, final_ejecucion, fecha_cambio_estado, fecha_pago, fecha_aplicacion, valor_pago, valor_financiado, valor_deuda, saldo_mora'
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
  }, [zonaActiva?.zona_id, zonaActiva?.id, contratoActivo?.id]);

  const fuenteBruta = useMemo(() => {
    const base = registrosZona.length > 0 ? registrosZona : ordenes;
    if (!contratoActivo) return base;
    return base.filter((o) => perteneceAContratoComercial(o, contratoActivo));
  }, [registrosZona, ordenes, contratoActivo]);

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

    const origenesDesc = [...origenes].sort((a, b) => {
      const diff = obtenerTimestamp(b) - obtenerTimestamp(a);
      if (diff !== 0) return diff;
      return Number(b.order_id || 0) - Number(a.order_id || 0);
    });

    const reconComputadaPorId = new Set();

    const pares = origenesDesc.map((orig) => {
      const tOrig = obtenerTimestamp(orig);
      const prodOrig =
        orig.producto !== null && orig.producto !== undefined ? String(orig.producto).trim() : '';
      const candidatas = prodOrig ? mapaReconexionesPorProducto.get(prodOrig) || [] : [];

      const reconCercana =
        candidatas.find((rec) => {
          const tRec = obtenerTimestamp(rec);
          return tOrig === 0 || tRec === 0 || tRec >= tOrig;
        }) || null;

      const keyRec = reconCercana?.order_id != null ? String(reconCercana.order_id) : '';
      const esComputadaResumen = Boolean(reconCercana && keyRec && !reconComputadaPorId.has(keyRec));
      if (esComputadaResumen) {
        reconComputadaPorId.add(keyRec);
      }

      const tRec = reconCercana ? obtenerTimestamp(reconCercana) : null;
      const diasTranscurridos =
        reconCercana && tOrig > 0 && tRec > 0
          ? Math.max(0, Math.round(((tRec - tOrig) / 86400000) * 10) / 10)
          : null;

      const periodoAsignacion =
        periodoDesdeFechaAsignacion(orig) || normalizarPeriodo(orig.periodo_factura);
      const periodoCartera = normalizarPeriodo(orig.periodo_factura);
      const periodoPago = periodoDesdeFechaPago(orig);
      const valorPagoNeto = Number(orig.valor_pago) || 0;
      const valorFinanciado = Number(orig.valor_financiado) || 0;

      const estadoCruce = !reconCercana
        ? 'SIN_RECONEXION'
        : esReconexionExitosa(reconCercana)
          ? 'EXITOSA'
          : 'PENDIENTE';

      return {
        id: `${orig.order_id}_${reconCercana?.order_id || 'SIN'}`,
        zonaOperativaDesc: orig.zona_operativa_desc || zonaActiva?.zona_nombre || '',
        periodoAsignacion,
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
        cuadrillaOrigen: orig.desunidad || 'SIN CUADRILLA',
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
        tieneReconexion: Boolean(reconCercana),
        reconComputadaResumen: esComputadaResumen,
        estadoCruce,
        ordenReconexion: reconCercana?.order_id || null,
        cuadrillaReconexion: reconCercana?.desunidad || '-',
        tecnicoReconexion: reconCercana ? obtenerTecnico(reconCercana) : '-',
        estadoReconexion: reconCercana?.estado_orden || 'Sin reconexión generada',
        fechaReconexion: reconCercana
          ? reconCercana.fecha_legalizacion ||
            reconCercana.fecha_cambio_estado ||
            reconCercana.final_ejecucion ||
            reconCercana.fecha_asignacion ||
            null
          : null,
        diasTranscurridos
      };
    });

    pares.sort((a, b) => {
      const cmpPer = compararPeriodoDesc(a.periodoAsignacion, b.periodoAsignacion);
      if (cmpPer !== 0) return cmpPer;
      return (Number(b.valorDeuda) || 0) - (Number(a.valorDeuda) || 0);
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
      if (p.periodoAsignacion) set.add(p.periodoAsignacion);
      if (p.periodoPago) set.add(p.periodoPago);
    }
    return ['TODOS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [paresOrigenReconexion, periodoActual]);

  const contratosUsuDisponibles = useMemo(() => {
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
      if (!mapa.has(p.ciclo)) mapa.set(p.ciclo, p.cicloEtiqueta);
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
        const coincideAsignacion = p.periodoAsignacion === filtroPeriodo;
        const coincidePago = p.periodoPago === filtroPeriodo && p.valorPagoNeto > 0;
        if (!coincideAsignacion && !coincidePago) return false;
      }
      if (filtroContratoUsu !== 'TODOS' && String(p.contrato || '') !== filtroContratoUsu) {
        return false;
      }
      if (filtroCiclo !== 'TODOS' && p.ciclo !== filtroCiclo) return false;
      if (filtroTipoOrigen !== 'TODOS' && p.tipoOrigen !== filtroTipoOrigen) return false;
      if (estadoReconexion === 'EXITOSA' && p.estadoCruce !== 'EXITOSA') return false;
      if (estadoReconexion === 'PENDIENTE' && p.estadoCruce !== 'PENDIENTE') return false;
      if (estadoReconexion === 'SIN_RECONEXION' && p.estadoCruce !== 'SIN_RECONEXION') return false;
      if (filtroTecnicoOrigen !== 'TODOS' && p.tecnicoOrigen !== filtroTecnicoOrigen) {
        return false;
      }

      if (q) {
        const match =
          String(p.periodoAsignacion || '').toLowerCase().includes(q) ||
          String(p.periodoCartera || '').toLowerCase().includes(q) ||
          String(p.ciclo || '').toLowerCase().includes(q) ||
          String(p.tipoOrigen || '').toLowerCase().includes(q) ||
          String(p.ordenOrigen || '').toLowerCase().includes(q) ||
          String(p.ordenReconexion || '').toLowerCase().includes(q) ||
          String(p.contrato || '').toLowerCase().includes(q) ||
          String(p.producto || '').toLowerCase().includes(q) ||
          String(p.cuadrillaOrigen || '').toLowerCase().includes(q) ||
          String(p.tecnicoOrigen || '').toLowerCase().includes(q) ||
          String(p.cuadrillaReconexion || '').toLowerCase().includes(q) ||
          String(p.tecnicoReconexion || '').toLowerCase().includes(q) ||
          String(p.direccion || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const colDef = COLUMNAS_CRUCE.find((c) => c.key === ordenColumna.key) || COLUMNAS_CRUCE[0];
    const factor = ordenColumna.dir === 'asc' ? 1 : -1;

    return [...filtradas].sort((a, b) => {
      if (colDef.key === 'periodoAsignacion') {
        return compararPeriodoDesc(a.periodoAsignacion, b.periodoAsignacion) * factor;
      }

      const valA = valorParaOrden(a, colDef.key);
      const valB = valorParaOrden(b, colDef.key);

      if (colDef.tipo === 'number') {
        const vacioA = valA === null || valA === undefined || valA === '';
        const vacioB = valB === null || valB === undefined || valB === '';
        if (vacioA && vacioB) return 0;
        if (vacioA) return 1;
        if (vacioB) return -1;
        const cmp = Number(valA) - Number(valB);
        if (cmp !== 0) return cmp * factor;
        return (Number(a.ordenOrigen || 0) - Number(b.ordenOrigen || 0)) * factor;
      }

      if (colDef.tipo === 'date') {
        const timeA = valA ? new Date(valA).getTime() : null;
        const timeB = valB ? new Date(valB).getTime() : null;
        if (timeA === null && timeB === null) return 0;
        if (timeA === null) return 1;
        if (timeB === null) return -1;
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
    filtroContratoUsu,
    filtroCiclo,
    filtroTipoOrigen,
    filtroTecnicoOrigen,
    estadoReconexion,
    ordenColumna
  ]);

  const resumenFiltrado = useMemo(() => {
    const suspensiones = filasFiltradas.filter((p) => p.tipoOrigen === 'SUSPENSION');
    const seguimientos = filasFiltradas.filter((p) => p.tipoOrigen === 'SEGUIMIENTO');
    const computadas = filasFiltradas.filter((p) => p.reconComputadaResumen);
    const exitosas = computadas.filter((p) => p.estadoCruce === 'EXITOSA');
    const pendientes = computadas.filter((p) => p.estadoCruce === 'PENDIENTE');
    const sinRecon = filasFiltradas.filter((p) => p.estadoCruce === 'SIN_RECONEXION');
    const conRecon = filasFiltradas.filter((p) => p.tieneReconexion);

    const periodosPresentes = new Set(
      filasFiltradas.map((p) => p.periodoAsignacion).filter(Boolean)
    );
    const esMultiperiodo = filtroPeriodo === 'TODOS' && periodosPresentes.size > 1;
    const ultimoPeriodo = Array.from(periodosPresentes).sort(compararPeriodoDesc)[0] || null;

    const filasCarteraRef =
      filtroPeriodo !== 'TODOS'
        ? filasFiltradas.filter((p) => p.periodoAsignacion === filtroPeriodo)
        : esMultiperiodo && ultimoPeriodo
          ? filasFiltradas.filter((p) => p.periodoAsignacion === ultimoPeriodo)
          : filasFiltradas;

    const filasPagoRef =
      filtroPeriodo === 'TODOS'
        ? filasFiltradas
        : filasFiltradas.filter((p) => p.periodoPago === filtroPeriodo);

    const totalDeuda = filasCarteraRef.reduce((acc, p) => acc + (Number(p.valorDeuda) || 0), 0);
    const totalMora = filasCarteraRef.reduce((acc, p) => acc + (Number(p.saldoMora) || 0), 0);
    const totalPago = filasPagoRef.reduce((acc, p) => acc + (Number(p.valorPagoNeto) || 0), 0);
    const totalFinanciado = filasCarteraRef.reduce(
      (acc, p) => acc + (Number(p.valorFinanciado) || 0),
      0
    );

    const deudaSinRecon = sinRecon.reduce((acc, p) => acc + (Number(p.valorDeuda) || 0), 0);

    return {
      totalAnalizadas: filasFiltradas.length,
      totalSuspensiones: suspensiones.length,
      totalSeguimientos: seguimientos.length,
      exitosas: exitosas.length,
      pendientes: pendientes.length,
      sinRecon: sinRecon.length,
      conRecon: conRecon.length,
      computadas: computadas.length,
      deudaSinRecon,
      esMultiperiodo,
      ultimoPeriodo,
      totalDeuda,
      totalMora,
      totalPago,
      totalFinanciado,
      estadosSuspension: agruparConteos(suspensiones, (p) => p.estadoOrigen),
      estadosSeguimiento: agruparConteos(seguimientos, (p) => p.estadoOrigen),
      estadosReconexionVinculada: agruparConteos(computadas, (p) => p.estadoReconexion),
      totalReconexionesFuente: reconexionesFuente.length
    };
  }, [filasFiltradas, reconexionesFuente.length, filtroPeriodo]);

  const resumenPorPeriodo = useMemo(() => {
    const mapa = new Map();
    const ensure = (periodo) => {
      const key = periodo || 'SIN_ASIGNACION';
      if (!mapa.has(key)) {
        mapa.set(key, {
          periodo: key,
          deuda: 0,
          mora: 0,
          pago: 0,
          financiado: 0,
          ordenes: 0,
          sinRecon: 0
        });
      }
      return mapa.get(key);
    };

    for (const f of filasFiltradas) {
      const perAsig = f.periodoAsignacion || 'SIN_ASIGNACION';
      const entry = ensure(perAsig);
      entry.deuda += Number(f.valorDeuda) || 0;
      entry.mora += Number(f.saldoMora) || 0;
      entry.financiado += Number(f.valorFinanciado) || 0;
      entry.ordenes += 1;
      if (!f.tieneReconexion) entry.sinRecon += 1;

      if (f.valorPagoNeto > 0) {
        const pEntry = ensure(f.periodoPago || perAsig);
        pEntry.pago += Number(f.valorPagoNeto) || 0;
      }
    }

    return Array.from(mapa.values()).sort((a, b) => compararPeriodoDesc(a.periodo, b.periodo));
  }, [filasFiltradas]);

  const resumenPorContratoUsu = useMemo(() => {
    const mapa = new Map();
    for (const f of filasFiltradas) {
      const key =
        f.contrato !== null && f.contrato !== undefined && String(f.contrato).trim() !== ''
          ? String(f.contrato).trim()
          : 'SIN_CONTRATO';
      if (!mapa.has(key)) {
        mapa.set(key, {
          contrato: key,
          deuda: 0,
          mora: 0,
          pago: 0,
          financiado: 0,
          ordenes: 0,
          sinRecon: 0,
          periodos: new Map()
        });
      }
      const c = mapa.get(key);
      c.deuda += Number(f.valorDeuda) || 0;
      c.mora += Number(f.saldoMora) || 0;
      c.financiado += Number(f.valorFinanciado) || 0;
      c.pago += Number(f.valorPagoNeto) || 0;
      c.ordenes += 1;
      if (!f.tieneReconexion) c.sinRecon += 1;

      const pKey = f.periodoAsignacion || 'SIN_ASIGNACION';
      if (!c.periodos.has(pKey)) {
        c.periodos.set(pKey, {
          periodo: pKey,
          deuda: 0,
          mora: 0,
          pago: 0,
          financiado: 0,
          ordenes: 0,
          sinRecon: 0
        });
      }
      const p = c.periodos.get(pKey);
      p.deuda += Number(f.valorDeuda) || 0;
      p.mora += Number(f.saldoMora) || 0;
      p.financiado += Number(f.valorFinanciado) || 0;
      p.ordenes += 1;
      if (!f.tieneReconexion) p.sinRecon += 1;
      if (f.valorPagoNeto > 0) p.pago += Number(f.valorPagoNeto) || 0;
    }

    return Array.from(mapa.values())
      .map((c) => ({
        ...c,
        periodosLista: Array.from(c.periodos.values()).sort((a, b) =>
          compararPeriodoDesc(a.periodo, b.periodo)
        )
      }))
      .sort((a, b) => b.deuda - a.deuda);
  }, [filasFiltradas]);

  function exportarExcel() {
    const wb = XLSX.utils.book_new();

    const resumenRows = resumenPorPeriodo.map((p) => ({
      PERIODO_ASIGNACION: p.periodo,
      ORDENES_SUSP_SEG: p.ordenes,
      SIN_RECONEXION: p.sinRecon,
      VALOR_DEUDA: Number(p.deuda.toFixed(2)),
      SALDO_MORA: Number(p.mora.toFixed(2)),
      PAGO_NETO: Number(p.pago.toFixed(2)),
      FINANCIADO: Number(p.financiado.toFixed(2))
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumenRows), 'Resumen_Periodo');

    const detalleRows = filasFiltradas.map((f, i) => ({
      ITEM: i + 1,
      CONTRATO_COMERCIAL: contratoActivo?.numero_contrato || '',
      ZONA_OPERATIVA: f.zonaOperativaDesc ?? '',
      PERIODO_ASIGNACION: f.periodoAsignacion ?? '',
      PERIODO_CARTERA: f.periodoCartera ?? '',
      PERIODO_PAGO: f.periodoPago ?? '',
      CICLO: f.ciclo ?? '',
      TIPO_ORIGEN: f.tipoOrigen ?? '',
      ORDEN_ORIGEN: f.ordenOrigen ?? '',
      CONTRATO_USUARIO: f.contrato ?? '',
      PRODUCTO: f.producto ?? '',
      DIRECCION: f.direccion ?? '',
      CUADRILLA_ORIGEN: f.cuadrillaOrigen ?? '',
      TECNICO_ORIGEN: f.tecnicoOrigen ?? '',
      ESTADO_ORIGEN: f.estadoOrigen ?? '',
      FECHA_ORIGEN: formatearFecha(f.fechaOrigen),
      VALOR_DEUDA: f.valorDeuda !== null && f.valorDeuda !== undefined ? Number(f.valorDeuda) : '',
      SALDO_MORA: f.saldoMora !== null && f.saldoMora !== undefined ? Number(f.saldoMora) : '',
      PAGO_NETO: Number(f.valorPagoNeto || 0),
      FINANCIADO: Number(f.valorFinanciado || 0),
      FECHA_PAGO: formatearFecha(f.fechaPago),
      ESTADO_RECONEXION_CRUCE: f.estadoCruce,
      TIENE_RECONEXION: f.tieneReconexion ? 'SI' : 'NO',
      COMPUTADA_EN_RESUMEN: f.reconComputadaResumen ? 'SI' : 'NO',
      ORDEN_RECONEXION: f.ordenReconexion ?? '',
      CUADRILLA_RECONEXION: f.tieneReconexion ? f.cuadrillaReconexion : '',
      TECNICO_RECONEXION: f.tieneReconexion ? f.tecnicoReconexion : '',
      ESTADO_RECONEXION: f.estadoReconexion ?? '',
      FECHA_RECONEXION: f.tieneReconexion ? formatearFecha(f.fechaReconexion) : '',
      DIAS_ENTRE_ORIGEN_Y_RECON: f.diasTranscurridos ?? ''
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detalleRows), 'Cruce_Susp_Recon');

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    const contratoSlug = contratoActivo?.numero_contrato
      ? String(contratoActivo.numero_contrato).replace(/[^a-zA-Z0-9]+/g, '_')
      : 'TODOS';
    const perSlug = filtroPeriodo === 'TODOS' ? 'MULTIPERIODO' : filtroPeriodo.replace(/\s+/g, '_');
    const hoy = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `CRUCE_SUSP_RECON_${zonaSlug}_${contratoSlug}_${perSlug}_${hoy}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-8 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Origen: Suspensiones</p>
          <p className="text-2xl font-bold text-blue-400 mt-1">{resumenFiltrado.totalSuspensiones}</p>
          <p className="text-[11px] text-slate-500 mt-1">Seg.: {resumenFiltrado.totalSeguimientos}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Sin reconexión</p>
          <p className="text-2xl font-bold text-rose-400 mt-1">{resumenFiltrado.sinRecon}</p>
          <p className="text-[11px] text-slate-500 mt-1">
            Deuda: {formatearMoneda(resumenFiltrado.deudaSinRecon)}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Recon. Pendiente</p>
          <p className="text-2xl font-bold text-amber-300 mt-1">{resumenFiltrado.pendientes}</p>
          <p className="text-[11px] text-slate-500 mt-1">Ref. cruce: {resumenFiltrado.conRecon}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Recon. Exitosa</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{resumenFiltrado.exitosas}</p>
          <p className="text-[11px] text-slate-500 mt-1">Únicas: {resumenFiltrado.computadas}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">
            {resumenFiltrado.esMultiperiodo
              ? `Deuda (Corte ${resumenFiltrado.ultimoPeriodo})`
              : `Deuda (${filtroPeriodo})`}
          </p>
          <p className="text-lg font-bold text-slate-100 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalDeuda)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">No sumar entre meses</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Saldo Mora</p>
          <p className="text-lg font-bold text-amber-300 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalMora)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Excl. {totalAnuladasExcluidas} anul.</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Recaudo</p>
          <p className="text-lg font-bold text-emerald-300 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalPago)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Por fecha_pago</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Financiado</p>
          <p className="text-lg font-bold text-indigo-300 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalFinanciado)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Acuerdos</p>
        </div>
      </div>

      {/* Desglose por período de asignación */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">
            Resumen por Período de Asignación — Contrato {contratoActivo?.numero_contrato || 'Todos'}
          </h4>
          <button
            type="button"
            onClick={() => setFiltroPeriodo('TODOS')}
            className="text-[11px] text-indigo-300 hover:underline cursor-pointer"
          >
            Ver todos los períodos
          </button>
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
                <span className="text-[11px] text-rose-300 font-mono">{p.sinRecon} sin recon.</span>
              </div>
              <p className="text-sm font-mono font-bold text-white mt-1">
                {formatearMoneda(p.deuda)}
              </p>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                <span>Pago: {formatearMoneda(p.pago)}</span>
                <span>{p.ordenes} órd.</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Estados */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">
            Estados de Suspensiones y Seguimientos
          </h4>
          <div className="flex flex-wrap gap-2">
            {resumenFiltrado.estadosSuspension.map((item) => (
              <span
                key={`susp_${item.estado}`}
                className="inline-flex items-center gap-1.5 text-xs bg-blue-950/50 border border-blue-800/70 text-blue-200 px-2.5 py-1 rounded-lg"
              >
                <span>{item.estado}</span>
                <strong className="font-mono text-white">{item.cantidad}</strong>
              </span>
            ))}
            {resumenFiltrado.estadosSeguimiento.map((item) => (
              <span
                key={`seg_${item.estado}`}
                className="inline-flex items-center gap-1.5 text-xs bg-cyan-950/50 border border-cyan-800/70 text-cyan-200 px-2.5 py-1 rounded-lg"
              >
                <span>SEG: {item.estado}</span>
                <strong className="font-mono text-white">{item.cantidad}</strong>
              </span>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">
            Estados de Reconexiones Computadas (Únicas)
          </h4>
          <div className="flex flex-wrap gap-2">
            {resumenFiltrado.estadosReconexionVinculada.length === 0 ? (
              <span className="text-xs text-slate-500">Sin reconexiones vinculadas.</span>
            ) : (
              resumenFiltrado.estadosReconexionVinculada.map((item) => (
                <span
                  key={`rec_${item.estado}`}
                  className="inline-flex items-center gap-1.5 text-xs bg-emerald-950/50 border border-emerald-800/70 text-emerald-200 px-2.5 py-1 rounded-lg"
                >
                  <span>{item.estado}</span>
                  <strong className="font-mono text-white">{item.cantidad}</strong>
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Contenedor principal */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white flex items-center gap-2">
              <GitCompare size={16} className="text-blue-400" />
              Cruce Suspensión / Seguimiento vs. Reconexión — {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-xs text-slate-400">
              {cargando
                ? 'Consultando órdenes en Supabase...'
                : `${filasFiltradas.length} registro(s) • Reconexiones en zona: ${conteoInsumos.totalReconexiones} • Activas: ${conteoInsumos.totalOrdenesProp}`}
            </p>
            {errorCarga && <p className="text-xs text-rose-400 mt-1">{errorCarga}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setModoVista('DETALLE')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  modoVista === 'DETALLE'
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Grilla Cruce
              </button>
              <button
                type="button"
                onClick={() => setModoVista('CONTRATO_USU')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  modoVista === 'CONTRATO_USU'
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Por Contrato Usu.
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
                placeholder="Orden, cuadrilla, técnico, recon..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Período Asignación (MM YYYY)</label>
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
            <label className="block text-slate-400 mb-1">Contrato Usuario</label>
            <select
              value={filtroContratoUsu}
              onChange={(e) => setFiltroContratoUsu(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {contratosUsuDisponibles.map((c) => (
                <option key={c} value={c}>
                  {c === 'TODOS' ? 'Todos' : c}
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
            <label className="block text-slate-400 mb-1">Tipo / Estado Recon.</label>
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
                <option value="EXITOSA">Exitosa</option>
                <option value="PENDIENTE">Pendiente</option>
                <option value="SIN_RECONEXION">Sin recon.</option>
              </select>
            </div>
          </div>
        </div>

        {modoVista === 'CONTRATO_USU' ? (
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/95 text-slate-300 uppercase sticky top-0 z-10">
                <tr>
                  <th className="p-3">Contrato Usuario / Período</th>
                  <th className="p-3 text-right">Órdenes</th>
                  <th className="p-3 text-right">Sin Recon.</th>
                  <th className="p-3 text-right">Deuda</th>
                  <th className="p-3 text-right">Saldo Mora</th>
                  <th className="p-3 text-right">Recaudo</th>
                  <th className="p-3 text-right">Financiado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {resumenPorContratoUsu.map((c) => {
                  const abierta = contratosExpandidos.has(c.contrato);
                  return (
                    <>
                      <tr
                        key={`cu_${c.contrato}`}
                        onClick={() => toggleExpandirContrato(c.contrato)}
                        className="bg-slate-900/90 hover:bg-slate-800/70 cursor-pointer font-semibold"
                      >
                        <td className="p-3 font-mono text-white flex items-center gap-2">
                          {abierta ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          <span>Contrato {c.contrato}</span>
                        </td>
                        <td className="p-3 text-right font-mono">{c.ordenes}</td>
                        <td className="p-3 text-right font-mono text-rose-300">{c.sinRecon}</td>
                        <td className="p-3 text-right font-mono">{formatearMoneda(c.deuda)}</td>
                        <td className="p-3 text-right font-mono text-amber-300">{formatearMoneda(c.mora)}</td>
                        <td className="p-3 text-right font-mono text-emerald-300">{formatearMoneda(c.pago)}</td>
                        <td className="p-3 text-right font-mono text-indigo-300">{formatearMoneda(c.financiado)}</td>
                      </tr>
                      {abierta &&
                        c.periodosLista.map((p) => (
                          <tr key={`cup_${c.contrato}_${p.periodo}`} className="bg-slate-950/70 text-slate-300">
                            <td className="p-2.5 pl-10 font-mono text-indigo-300">Período {p.periodo}</td>
                            <td className="p-2.5 text-right font-mono">{p.ordenes}</td>
                            <td className="p-2.5 text-right font-mono text-rose-200">{p.sinRecon}</td>
                            <td className="p-2.5 text-right font-mono">{formatearMoneda(p.deuda)}</td>
                            <td className="p-2.5 text-right font-mono text-amber-200">{formatearMoneda(p.mora)}</td>
                            <td className="p-2.5 text-right font-mono text-emerald-200">{formatearMoneda(p.pago)}</td>
                            <td className="p-2.5 text-right font-mono text-indigo-200">{formatearMoneda(p.financiado)}</td>
                          </tr>
                        ))}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[62vh]">
            <table className="w-full min-w-[1680px] text-left text-xs">
              <thead className="bg-slate-800/95 text-slate-300 uppercase sticky top-0 z-10">
                <tr>
                  {COLUMNAS_CRUCE.map((col) => {
                    const activa = ordenColumna.key === col.key;
                    const esDerecha = col.align === 'right';
                    return (
                      <th
                        key={col.key}
                        onClick={() => toggleOrdenColumna(col.key)}
                        className={`p-3 cursor-pointer select-none hover:bg-slate-700/80 hover:text-white transition whitespace-nowrap ${
                          esDerecha ? 'text-right' : ''
                        }`}
                      >
                        <div className={`inline-flex items-center gap-1.5 ${esDerecha ? 'justify-end w-full' : ''}`}>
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
                {filasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={COLUMNAS_CRUCE.length} className="p-6 text-center text-slate-400">
                      {cargando ? 'Cargando registros...' : 'No hay suspensiones ni seguimientos para los filtros seleccionados.'}
                    </td>
                  </tr>
                ) : (
                  filasFiltradas.map((f) => {
                    const deudaAltaSinRecon =
                      !f.tieneReconexion && (Number(f.valorDeuda) || 0) >= 500000;
                    return (
                      <tr
                        key={f.id}
                        className={`hover:bg-slate-800/40 ${deudaAltaSinRecon ? 'bg-rose-950/20' : ''}`}
                      >
                        <td className="p-3 font-mono text-indigo-300 whitespace-nowrap">
                          {f.periodoAsignacion || '-'}
                        </td>
                        <td className="p-3 font-mono text-slate-300 whitespace-nowrap">{f.ciclo}</td>
                        <td className="p-3 font-mono text-emerald-300">{f.producto || '-'}</td>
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
                        <td className="p-3 font-mono text-blue-400 font-semibold" title={f.actividadOrigen}>
                          {f.ordenOrigen}
                        </td>
                        <td className="p-3 text-slate-200 whitespace-nowrap">{f.cuadrillaOrigen}</td>
                        <td className="p-3 text-white whitespace-nowrap">{f.tecnicoOrigen}</td>
                        <td className="p-3 text-right font-mono text-slate-100 whitespace-nowrap">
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
                        <td className="p-3 whitespace-nowrap">{formatearFecha(f.fechaOrigen)}</td>
                        <td className="p-3 whitespace-nowrap">
                          {f.estadoCruce === 'EXITOSA' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-semibold">
                              <CheckCircle2 size={12} /> Exitosa
                            </span>
                          )}
                          {f.estadoCruce === 'PENDIENTE' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 font-semibold">
                              <Clock size={12} /> Pendiente
                            </span>
                          )}
                          {f.estadoCruce === 'SIN_RECONEXION' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 font-semibold">
                              <AlertCircle size={12} /> Sin reconexión
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-emerald-300">
                          {f.tieneReconexion ? (
                            <>
                              {f.ordenReconexion}
                              {!f.reconComputadaResumen && (
                                <span className="ml-1.5 text-[10px] text-slate-400">(ref.)</span>
                              )}
                            </>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="p-3 text-slate-300 whitespace-nowrap">
                          {f.tieneReconexion ? f.cuadrillaReconexion : '-'}
                        </td>
                        <td className="p-3 text-slate-200 whitespace-nowrap">
                          {f.tieneReconexion ? f.tecnicoReconexion : '-'}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {f.tieneReconexion ? formatearFecha(f.fechaReconexion) : '-'}
                        </td>
                        <td className="p-3 text-right font-mono text-slate-300">
                          {f.diasTranscurridos !== null ? f.diasTranscurridos : '-'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
