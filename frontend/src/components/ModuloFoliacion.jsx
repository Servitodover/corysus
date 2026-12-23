import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FileDown, Layers, Calendar, Hash, CheckCircle2, AlertCircle, RefreshCw, UserCheck } from 'lucide-react';

const MESES_ES = [
  'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
  'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
];

function extraerFechaISO(valor) {
  if (!valor) return '';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
}

function formatearFechaTitulo(isoDate) {
  const [anio, mes, dia] = isoDate.split('-');
  const nombreMes = MESES_ES[Number(mes) - 1] || '';
  return `${dia} ${nombreMes} DE ${anio}`;
}

function formatearFechaCorta(isoDate) {
  const [anio, mes, dia] = isoDate.split('-');
  return `${dia}/${mes}/${anio.slice(-2)}`;
}

function normalizarTexto(valor) {
  return String(valor || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function esOrdenAnulada(o) {
  const estado = normalizarTexto(o?.estado_orden);
  const causal = normalizarTexto(o?.estado_causal);
  return estado.includes('ANUL') || causal.includes('ANULAD');
}

function obtenerValorResponsablePdf(o, criterio) {
  if (criterio === 'NOMBRE_TECNICO') {
    const tec = String(o.nombre_tecnico || '').trim();
    if (tec) return tec;
    const usr = String(o.usuario_legaliza || '').trim();
    if (usr) return usr;
    return String(o.desunidad || '').trim();
  }
  const des = String(o.desunidad || '').trim();
  if (des) return des;
  return String(o.nombre_tecnico || o.usuario_legaliza || '').trim();
}

function clasificarActividad(o) {
  const folio = normalizarTexto(o.actividad_folio);
  const desc = normalizarTexto(o.actividad_desc);
  const combinado = `${folio} ${desc}`;

  if (combinado.includes('VISITA') || combinado.includes('RECUPE')) {
    return 'VISITAS';
  }
  if (folio === 'RECONEXION' || folio.includes('RECONEX') || desc.includes('RECONEX')) {
    return 'RECONEXION';
  }
  if (desc.includes('SEGUIMIENTO') || folio.includes('SEGUIMIENTO')) {
    return 'SEGUIMIENTO';
  }
  if (folio === 'SUSPENSION' || folio.includes('SUSPEN') || desc.includes('SUSPEN')) {
    return 'SUSPENSION';
  }
  return 'OTRO';
}

function obtenerEtiquetaActividadFila(o, tipoGrupo) {
  if (tipoGrupo === 'VISITAS') return 'VISITAS RECUPERACION CARTERA';
  if (tipoGrupo === 'SEGUIMIENTO') return 'SEGUIMIENTO A LA SUSPENSION';
  if (tipoGrupo === 'RECONEXION') return 'RECONEXION';
  if (tipoGrupo === 'SUSPENSION') return 'SUSPENSION';
  return String(o.actividad_folio || o.actividad_desc || '').trim().toUpperCase();
}

function esOrdenCerradaRealizada(o) {
  if (esOrdenAnulada(o)) return false;
  const estado = normalizarTexto(o.estado_orden);
  if (!estado) return false;
  return estado.includes('CERRAD') && Boolean(o.fecha_legalizacion);
}

export default function ModuloFoliacion({ ordenes = [], zonaActiva }) {
  const hoyBogota = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

  const [fechaDesde, setFechaDesde] = useState(hoyBogota);
  const [fechaHasta, setFechaHasta] = useState(hoyBogota);
  const [criterioResponsable, setCriterioResponsable] = useState('DESUNIDAD');
  const [ordenesFoliacion, setOrdenesFoliacion] = useState([]);
  const [anuladasOmitidas, setAnuladasOmitidas] = useState(0);
  const [cargando, setCargando] = useState(false);

  const [folioInicialSusp, setFolioInicialSusp] = useState(1);
  const [folioInicialSeg, setFolioInicialSeg] = useState(1);
  const [folioInicialRec, setFolioInicialRec] = useState(1);
  const [folioInicialVis, setFolioInicialVis] = useState(1);

  useEffect(() => {
    if (!zonaActiva?.zona_id) return;
    cargarOrdenesLegalizadas();
  }, [zonaActiva?.zona_id, fechaDesde, fechaHasta, ordenes]);

  async function cargarOrdenesLegalizadas() {
    setCargando(true);
    try {
      const inicioBase = fechaDesde || fechaHasta || hoyBogota;
      const finBase = fechaHasta || fechaDesde || hoyBogota;
      const inicioIso = `${inicioBase}T00:00:00-05:00`;
      const finIso = `${finBase}T23:59:59.999-05:00`;

      const acumulado = [];
      const tamPagina = 500;
      let desde = 0;
      let seguir = true;

      while (seguir) {
        const { data, error } = await supabase
          .from('ordenes_operativas')
          .select('order_id, contrato, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, estado_causal, fecha_legalizacion')
          .eq('zona_id', zonaActiva.zona_id)
          .not('fecha_legalizacion', 'is', null)
          .gte('fecha_legalizacion', inicioIso)
          .lte('fecha_legalizacion', finIso)
          .order('order_id', { ascending: true })
          .range(desde, desde + tamPagina - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          acumulado.push(...data);
          desde += tamPagina;
          if (data.length < tamPagina) seguir = false;
        } else {
          seguir = false;
        }
      }

      const mapaUnicos = new Map();
      for (const item of acumulado) {
        mapaUnicos.set(String(item.order_id), item);
      }

      for (const o of ordenes || []) {
        if (o.zona_id && zonaActiva?.zona_id && o.zona_id !== zonaActiva.zona_id) continue;
        if (!o.fecha_legalizacion) continue;
        const isoLeg = extraerFechaISO(o.fecha_legalizacion);
        if (!isoLeg) continue;
        if (fechaDesde && isoLeg < fechaDesde) continue;
        if (fechaHasta && isoLeg > fechaHasta) continue;

        const key = String(o.order_id);
        if (!mapaUnicos.has(key)) {
          mapaUnicos.set(key, o);
        }
      }

      const todas = Array.from(mapaUnicos.values());
      const activas = todas.filter((o) => !esOrdenAnulada(o));
      setAnuladasOmitidas(todas.length - activas.length);
      setOrdenesFoliacion(activas);
    } catch (err) {
      console.error('Error cargando órdenes legalizadas para foliación:', err);
      const respaldo = (ordenes || []).filter((o) => !esOrdenAnulada(o));
      setAnuladasOmitidas((ordenes || []).length - respaldo.length);
      setOrdenesFoliacion(respaldo);
    } finally {
      setCargando(false);
    }
  }

  const { gruposPorTipo, estadisticas } = useMemo(() => {
    const suspensiones = [];
    const seguimientos = [];
    const reconexiones = [];
    const visitas = [];
    let cerradasLegalizadas = 0;
    let enRangoCerradas = 0;

    ordenesFoliacion.forEach((o) => {
      if (!esOrdenCerradaRealizada(o)) return;
      cerradasLegalizadas += 1;

      const isoLegalizacion = extraerFechaISO(o.fecha_legalizacion);
      if (!isoLegalizacion) return;
      if (fechaDesde && isoLegalizacion < fechaDesde) return;
      if (fechaHasta && isoLegalizacion > fechaHasta) return;

      enRangoCerradas += 1;
      const tipo = clasificarActividad(o);
      const item = { ...o, _fechaISO: isoLegalizacion };

      if (tipo === 'SUSPENSION') suspensiones.push(item);
      else if (tipo === 'SEGUIMIENTO') seguimientos.push(item);
      else if (tipo === 'RECONEXION') reconexiones.push(item);
      else if (tipo === 'VISITAS') visitas.push(item);
    });

    const ordenarFn = (a, b) => {
      if (a._fechaISO !== b._fechaISO) {
        return a._fechaISO.localeCompare(b._fechaISO);
      }
      return (Number(a.order_id) || 0) - (Number(b.order_id) || 0);
    };

    return {
      gruposPorTipo: {
        SUSPENSION: suspensiones.sort(ordenarFn),
        SEGUIMIENTO: seguimientos.sort(ordenarFn),
        RECONEXION: reconexiones.sort(ordenarFn),
        VISITAS: visitas.sort(ordenarFn)
      },
      estadisticas: {
        consultadas: ordenesFoliacion.length,
        cerradasLegalizadas,
        enRangoCerradas
      }
    };
  }, [ordenesFoliacion, fechaDesde, fechaHasta]);

  function generarPdfFoliado(tipo, listaOrdenes, folioInicio) {
    const limpias = (listaOrdenes || []).filter((o) => !esOrdenAnulada(o));
    if (limpias.length === 0) {
      alert(`No hay órdenes de ${tipo} cerradas y con fecha_legalizacion en el rango seleccionado.`);
      return;
    }

    const titulosMap = {
      SUSPENSION: {
        tituloBase: 'ACTAS DE SUSPENSION',
        archivo: 'FOLIOS_SUSPENSION'
      },
      SEGUIMIENTO: {
        tituloBase: 'ACTAS DE SEGUIMIENTO A LA SUSPENSION',
        archivo: 'FOLIOS_SEGUIMIENTO'
      },
      RECONEXION: {
        tituloBase: 'ACTAS DE RECONEXION',
        archivo: 'FOLIOS_RECONEXION'
      },
      VISITAS: {
        tituloBase: 'ACTAS DE VISITAS RECUPERACION CARTERA',
        archivo: 'FOLIOS_VISITAS_RECUPERACION_CARTERA'
      }
    };

    const config = titulosMap[tipo];
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
    const etiquetaColumnaResp = criterioResponsable === 'NOMBRE_TECNICO' ? 'NOMBRE_TECNICO' : 'DESUNIDAD';

    const porDia = new Map();
    limpias.forEach((o) => {
      if (!porDia.has(o._fechaISO)) porDia.set(o._fechaISO, []);
      porDia.get(o._fechaISO).push(o);
    });

    const fechasOrdenadas = Array.from(porDia.keys()).sort((a, b) => a.localeCompare(b));
    let folioActual = Number(folioInicio) || 1;
    let primeraPagina = true;

    for (const fechaISO of fechasOrdenadas) {
      const ordenesDia = porDia.get(fechaISO) || [];

      if (!primeraPagina) {
        doc.addPage();
      }
      primeraPagina = false;

      ordenesDia.sort((a, b) => (Number(a.order_id) || 0) - (Number(b.order_id) || 0));

      const tituloDia = `${config.tituloBase} ${formatearFechaTitulo(fechaISO)}`;
      const fechaCorta = formatearFechaCorta(fechaISO);

      const filasTabla = ordenesDia.map((o) => {
        const fila = [
          String(o.order_id || ''),
          String(o.contrato || ''),
          obtenerValorResponsablePdf(o, criterioResponsable),
          obtenerEtiquetaActividadFila(o, tipo),
          String(folioActual),
          fechaCorta
        ];
        folioActual += 1;
        return fila;
      });

      autoTable(doc, {
        startY: 16,
        margin: { top: 22, left: 10, right: 10, bottom: 12 },
        head: [['NRO_ORDEN', 'CONTRATO', etiquetaColumnaResp, 'ACTIVIDAD', 'FOLIO', 'FECHA']],
        body: filasTabla,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.5,
          cellPadding: 1.6,
          textColor: [20, 20, 20],
          lineColor: [180, 180, 180],
          lineWidth: 0.2,
          valign: 'middle'
        },
        headStyles: {
          fillColor: [235, 238, 242],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          fontSize: 7.5,
          halign: 'center'
        },
        columnStyles: {
          0: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 22, halign: 'center' },
          2: { cellWidth: 68, halign: 'left' },
          3: { cellWidth: 42, halign: 'center' },
          4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          5: { cellWidth: 22, halign: 'center' }
        },
        didDrawPage: () => {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(0, 0, 0);
          doc.text(tituloDia, 108, 11, { align: 'center' });
        }
      });
    }

    const sufijoCriterio = criterioResponsable === 'NOMBRE_TECNICO' ? 'TECNICO' : 'DESUNIDAD';
    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`${config.archivo}_${sufijoCriterio}_${zonaSlug}_${fechaDesde}_a_${fechaHasta}.pdf`);
  }

  function descargarTodosLosArchivos() {
    const cola = [
      ['SUSPENSION', gruposPorTipo.SUSPENSION, folioInicialSusp],
      ['SEGUIMIENTO', gruposPorTipo.SEGUIMIENTO, folioInicialSeg],
      ['RECONEXION', gruposPorTipo.RECONEXION, folioInicialRec],
      ['VISITAS', gruposPorTipo.VISITAS, folioInicialVis]
    ].filter(([, lista]) => lista.length > 0);

    cola.forEach(([tipo, lista, folio], idx) => {
      setTimeout(() => generarPdfFoliado(tipo, lista, folio), idx * 350);
    });
  }

  const totalGeneral =
    gruposPorTipo.SUSPENSION.length +
    gruposPorTipo.SEGUIMIENTO.length +
    gruposPorTipo.RECONEXION.length +
    gruposPorTipo.VISITAS.length;

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Layers size={18} className="text-blue-400" />
              Foliación de Actas por Fecha de Legalización — {zonaActiva?.zona_nombre}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Consulta directa por <strong>fecha_legalizacion</strong> sobre órdenes <strong>Cerrada</strong>: Suspensiones, Seguimientos, Reconexiones y Visitas de Recuperación de Cartera.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cargarOrdenesLegalizadas}
              disabled={cargando}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium px-3 py-2.5 rounded-lg cursor-pointer"
            >
              <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} />
              {cargando ? 'Consultando...' : 'Recargar rango'}
            </button>
            <button
              type="button"
              onClick={descargarTodosLosArchivos}
              disabled={totalGeneral === 0}
              className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
            >
              <FileDown size={15} /> Descargar Archivos ({totalGeneral} órdenes)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-800 text-xs">
          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={13} /> Fecha Legalización Desde
            </label>
            <input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={13} /> Fecha Legalización Hasta
            </label>
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <UserCheck size={13} /> Generar PDF por
            </label>
            <select
              value={criterioResponsable}
              onChange={(e) => setCriterioResponsable(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
            >
              <option value="DESUNIDAD">Desunidad (Cuadrilla)</option>
              <option value="NOMBRE_TECNICO">Nombre Técnico</option>
            </select>
          </div>
        </div>

        <div className="bg-slate-950/60 border border-slate-800 rounded-lg px-3.5 py-2.5 text-[11px] text-slate-400 flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1 text-slate-300">
            <AlertCircle size={13} className="text-blue-400" />
            Consultadas en rango: <strong className="text-white">{estadisticas.consultadas}</strong>
          </span>
          <span>
            Cerradas c/ legalización: <strong className="text-slate-200">{estadisticas.cerradasLegalizadas}</strong>
          </span>
          <span>
            A foliarse en rango: <strong className="text-emerald-300">{estadisticas.enRangoCerradas}</strong>
          </span>
          <span>
            Excluidas: <strong className="text-amber-300">{anuladasOmitidas} anuladas</strong>
          </span>
          <span>
            Criterio PDF actual:{' '}
            <strong className="text-blue-300">
              {criterioResponsable === 'NOMBRE_TECNICO' ? 'Nombre Técnico' : 'Desunidad'}
            </strong>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800">
              Archivo 1 • Suspensiones
            </span>
            <h4 className="font-bold text-sm text-white">ACTAS DE SUSPENSIÓN</h4>
            <p className="text-xs text-slate-400">
              Órdenes encontradas: <strong className="text-white">{gruposPorTipo.SUSPENSION.length}</strong>
            </p>
            <div className="pt-2">
              <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Hash size={12} /> Folio Inicial
              </label>
              <input
                type="number"
                min={1}
                value={folioInicialSusp}
                onChange={(e) => setFolioInicialSusp(Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white font-mono"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              generarPdfFoliado('SUSPENSION', gruposPorTipo.SUSPENSION, folioInicialSusp)
            }
            disabled={gruposPorTipo.SUSPENSION.length === 0}
            className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium py-2.5 rounded-lg cursor-pointer"
          >
            <FileDown size={15} /> Generar PDF ({gruposPorTipo.SUSPENSION.length})
          </button>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800">
              Archivo 2 • Seguimientos
            </span>
            <h4 className="font-bold text-sm text-white">ACTAS DE SEGUIMIENTO</h4>
            <p className="text-xs text-slate-400">
              Órdenes encontradas: <strong className="text-white">{gruposPorTipo.SEGUIMIENTO.length}</strong>
            </p>
            <div className="pt-2">
              <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Hash size={12} /> Folio Inicial
              </label>
              <input
                type="number"
                min={1}
                value={folioInicialSeg}
                onChange={(e) => setFolioInicialSeg(Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white font-mono"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              generarPdfFoliado('SEGUIMIENTO', gruposPorTipo.SEGUIMIENTO, folioInicialSeg)
            }
            disabled={gruposPorTipo.SEGUIMIENTO.length === 0}
            className="w-full flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-medium py-2.5 rounded-lg cursor-pointer"
          >
            <FileDown size={15} /> Generar PDF ({gruposPorTipo.SEGUIMIENTO.length})
          </button>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
              Archivo 3 • Reconexiones
            </span>
            <h4 className="font-bold text-sm text-white">ACTAS DE RECONEXIÓN</h4>
            <p className="text-xs text-slate-400">
              Órdenes encontradas: <strong className="text-white">{gruposPorTipo.RECONEXION.length}</strong>
            </p>
            <div className="pt-2">
              <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Hash size={12} /> Folio Inicial
              </label>
              <input
                type="number"
                min={1}
                value={folioInicialRec}
                onChange={(e) => setFolioInicialRec(Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white font-mono"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              generarPdfFoliado('RECONEXION', gruposPorTipo.RECONEXION, folioInicialRec)
            }
            disabled={gruposPorTipo.RECONEXION.length === 0}
            className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium py-2.5 rounded-lg cursor-pointer"
          >
            <FileDown size={15} /> Generar PDF ({gruposPorTipo.RECONEXION.length})
          </button>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800">
              Archivo 4 • Visitas Cartera
            </span>
            <h4 className="font-bold text-sm text-white">VISITAS RECUPERACIÓN CARTERA</h4>
            <p className="text-xs text-slate-400">
              Órdenes encontradas: <strong className="text-white">{gruposPorTipo.VISITAS.length}</strong>
            </p>
            <div className="pt-2">
              <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Hash size={12} /> Folio Inicial
              </label>
              <input
                type="number"
                min={1}
                value={folioInicialVis}
                onChange={(e) => setFolioInicialVis(Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white font-mono"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              generarPdfFoliado('VISITAS', gruposPorTipo.VISITAS, folioInicialVis)
            }
            disabled={gruposPorTipo.VISITAS.length === 0}
            className="w-full flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-medium py-2.5 rounded-lg cursor-pointer"
          >
            <FileDown size={15} /> Generar PDF ({gruposPorTipo.VISITAS.length})
          </button>
        </div>
      </div>

      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 text-xs text-slate-400 flex items-start gap-2.5">
        <CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" />
        <div>
          Grupos organizados por <strong className="text-slate-200">fecha_legalizacion</strong> sobre órdenes en estado{' '}
          <strong className="text-slate-200">Cerrada</strong>, consultadas directamente para el rango seleccionado y ordenadas por <strong className="text-slate-200">NRO_ORDEN</strong>.
        </div>
      </div>
    </div>
  );
}

