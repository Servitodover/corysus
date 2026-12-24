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
  ArrowDown
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const COLUMNAS_CRUCE = [
  { key: 'ciclo', label: 'Ciclo', tipo: 'number', align: 'left' },
  { key: 'producto', label: 'Producto', tipo: 'number', align: 'left' },
  { key: 'contrato', label: 'Contrato', tipo: 'number', align: 'left' },
  { key: 'tipoOrigen', label: 'Tipo', tipo: 'string', align: 'left' },
  { key: 'ordenOrigen', label: 'Orden Origen', tipo: 'number', align: 'left' },
  { key: 'valorDeuda', label: 'Valor Deuda', tipo: 'number', align: 'right' },
  { key: 'saldoMora', label: 'Saldo en Mora', tipo: 'number', align: 'right' },
  { key: 'tecnicoOrigen', label: 'Técnico Origen', tipo: 'string', align: 'left' },
  { key: 'fechaOrigen', label: 'Fecha Origen', tipo: 'date', align: 'left' },
  { key: 'ordenReconexion', label: 'Reconexión', tipo: 'number', align: 'left' },
  { key: 'tecnicoReconexion', label: 'Técnico Recon.', tipo: 'string', align: 'left' },
  { key: 'fechaReconexion', label: 'Fecha Recon.', tipo: 'date', align: 'left' },
  { key: 'diasTranscurridos', label: 'Días', tipo: 'number', align: 'right' }
];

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

  if (folio.includes('RECONEX') || desc.includes('RECONEX')) {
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
  const [registrosZona, setRegistrosZona] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  const [busqueda, setBusqueda] = useState('');
  const [filtroCiclo, setFiltroCiclo] = useState('TODOS');
  const [filtroTipoOrigen, setFiltroTipoOrigen] = useState('TODOS');
  const [filtroTecnicoOrigen, setFiltroTecnicoOrigen] = useState('TODOS');
  const [estadoReconexion, setEstadoReconexion] = useState('TODOS');

  const [ordenColumna, setOrdenColumna] = useState({
    key: 'ciclo',
    dir: 'asc'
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
            'order_id, zona_id, zona_operativa_desc, ciclo, descripcion_ciclo, producto, contrato, direccion, barrio, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, estado_causal, fecha_asignacion, fecha_legalizacion, final_ejecucion, fecha_cambio_estado, valor_deuda, saldo_mora'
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

      return {
        id: `${orig.order_id}_${reconEncontrada?.order_id || 'SIN'}`,
        zonaOperativaDesc: orig.zona_operativa_desc || zonaActiva?.zona_nombre || '',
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

  const filasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtradas = paresOrigenReconexion.filter((p) => {
      if (filtroCiclo !== 'TODOS' && p.ciclo !== filtroCiclo) return false;
      if (filtroTipoOrigen !== 'TODOS' && p.tipoOrigen !== filtroTipoOrigen) return false;
      if (estadoReconexion === 'CON_RECONEXION' && !p.tieneReconexion) return false;
      if (estadoReconexion === 'SIN_RECONEXION' && p.tieneReconexion) return false;
      if (filtroTecnicoOrigen !== 'TODOS' && p.tecnicoOrigen !== filtroTecnicoOrigen)
        return false;

      if (q) {
        const match =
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

    const totalDeuda = filasFiltradas.reduce((acc, p) => acc + (Number(p.valorDeuda) || 0), 0);
    const totalMora = filasFiltradas.reduce((acc, p) => acc + (Number(p.saldoMora) || 0), 0);

    const q = busqueda.trim().toLowerCase();
    const reconexionesEnContexto = reconexionesFuente.filter((r) => {
      if (filtroCiclo !== 'TODOS' && obtenerCiclo(r) !== filtroCiclo) return false;
      if (filtroTecnicoOrigen !== 'TODOS' && obtenerTecnico(r) !== filtroTecnicoOrigen) return false;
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

    const estadosSuspension = agruparConteos(suspensiones, (p) => p.estadoOrigen);
    const estadosSeguimiento = agruparConteos(seguimientos, (p) => p.estadoOrigen);
    const estadosReconexionVinculada = agruparConteos(conRecon, (p) => p.estadoReconexion);
    const estadosReconexionFuente = agruparConteos(
      reconexionesEnContexto,
      (r) => r.estado_orden || 'SIN ESTADO'
    );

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
      estadosSuspension,
      estadosSeguimiento,
      estadosReconexionVinculada,
      estadosReconexionFuente
    };
  }, [filasFiltradas, reconexionesFuente, busqueda, filtroCiclo, filtroTecnicoOrigen]);

  function exportarExcel() {
    const datos = filasFiltradas.map((f, i) => ({
      ITEM: i + 1,
      ZONA_OPERATIVA: f.zonaOperativaDesc ?? '',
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

    const ws = XLSX.utils.json_to_sheet(datos);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Susp_Seg_vs_Reconex');

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(
      /[^a-zA-Z0-9]+/g,
      '_'
    );
    const hoy = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `SUSP_SEG_RECONEXIONES_${zonaSlug}_${hoy}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Suspensiones (filtradas)</p>
          <p className="text-2xl font-bold text-blue-400 mt-1">
            {resumenFiltrado.totalSuspensiones}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Seguimientos: {resumenFiltrado.totalSeguimientos}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Reconexiones vinculadas</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">
            {resumenFiltrado.ordenesReconUnicasVinculadas}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Cruces c/ recon.: {resumenFiltrado.conRecon} ({resumenFiltrado.seguimientosConRecon} seg.)
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Reconexiones en zona/ciclo</p>
          <p className="text-2xl font-bold text-cyan-400 mt-1">
            {resumenFiltrado.totalReconexionesFuente}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Total órdenes RECONEXION</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Sin reconexión registrada</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{resumenFiltrado.sinRecon}</p>
          <p className="text-[11px] text-slate-500 mt-1">Sobre {resumenFiltrado.totalAnalizadas} filas</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Total filas cruzadas</p>
          <p className="text-2xl font-bold text-white mt-1">{resumenFiltrado.totalAnalizadas}</p>
          <p className="text-[11px] text-slate-500 mt-1">Excluye {totalAnuladasExcluidas} anuladas</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Valor Deuda (filtrado)</p>
          <p className="text-xl font-bold text-slate-100 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalDeuda)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Suma en filas visibles</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Saldo en Mora (filtrado)</p>
          <p className="text-xl font-bold text-amber-300 font-mono mt-1">
            {formatearMoneda(resumenFiltrado.totalMora)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Suma en filas visibles</p>
        </div>
      </div>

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
            {resumenFiltrado.sinRecon > 0 && estadoReconexion !== 'CON_RECONEXION' && (
              <span className="inline-flex items-center gap-1.5 text-xs bg-amber-950/50 border border-amber-800/70 text-amber-200 px-2.5 py-1 rounded-lg">
                <span>Sin reconexión</span>
                <strong className="font-mono text-white">{resumenFiltrado.sinRecon}</strong>
              </span>
            )}
          </div>

          {resumenFiltrado.estadosReconexionFuente.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <p className="text-[11px] text-slate-400">
                Universo total de reconexiones (ciclo/búsqueda) por estado:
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

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white flex items-center gap-2">
              <GitCompare size={16} className="text-blue-400" />
              Comparativa Suspensión / Seguimiento vs. Reconexión (por Producto) —{' '}
              {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-xs text-slate-400">
              {cargando
                ? 'Consultando órdenes de la zona en Supabase...'
                : `Mostrando ${filasFiltradas.length} registro(s) • Activas: ${conteoInsumos.totalOrdenesProp} (${conteoInsumos.totalSuspensiones} susp., ${conteoInsumos.totalSeguimientos} seg., ${conteoInsumos.totalReconexiones} recon.) • Excluidas: ${totalAnuladasExcluidas} anuladas`}
            </p>
            {errorCarga && <p className="text-xs text-rose-400 mt-1">{errorCarga}</p>}
          </div>

          <div className="flex items-center gap-2">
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

        <div className="p-4 bg-slate-950/50 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">
              Buscar ciclo, producto, orden o técnico
            </label>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Ej. ciclo, producto, contrato, orden..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-white"
              />
            </div>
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
            <label className="block text-slate-400 mb-1">Tipo Origen</label>
            <select
              value={filtroTipoOrigen}
              onChange={(e) => setFiltroTipoOrigen(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="TODOS">Suspensión y Seguimiento</option>
              <option value="SUSPENSION">Solo Suspensión</option>
              <option value="SEGUIMIENTO">Solo Seguimiento</option>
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
            <label className="block text-slate-400 mb-1">Estado de Reconexión</label>
            <select
              value={estadoReconexion}
              onChange={(e) => setEstadoReconexion(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="TODOS">Todos</option>
              <option value="CON_RECONEXION">Solo con reconexión</option>
              <option value="SIN_RECONEXION">Solo sin reconexión</option>
            </select>
          </div>
        </div>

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
                    <td className="p-3">{f.tecnicoOrigen}</td>
                    <td className="p-3 whitespace-nowrap">
                      {formatearFecha(f.fechaOrigen)}
                    </td>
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
      </div>
    </div>
  );
}
