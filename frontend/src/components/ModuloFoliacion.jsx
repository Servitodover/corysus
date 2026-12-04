import { useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FileDown, Layers, Calendar, Hash, CheckCircle2 } from 'lucide-react';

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

// Formato para el título: "05 JULIO DE 2022"
function formatearFechaTitulo(isoDate) {
  const [anio, mes, dia] = isoDate.split('-');
  const nombreMes = MESES_ES[Number(mes) - 1] || '';
  return `${dia} ${nombreMes} DE ${anio}`;
}

// Formato corto para la columna FECHA: "05/07/22"
function formatearFechaCorta(isoDate) {
  const [anio, mes, dia] = isoDate.split('-');
  return `${dia}/${mes}/${anio.slice(-2)}`;
}

// Clasifica la orden en una de las 3 categorías solicitadas
function clasificarActividad(actividadStr) {
  const txt = String(actividadStr || '').toUpperCase();
  if (txt.includes('SEGUIMIENTO')) return 'SEGUIMIENTO';
  if (txt.includes('RECONEX')) return 'RECONEXION';
  if (txt.includes('SUSPEN')) return 'SUSPENSION';
  return 'OTRO';
}

export default function ModuloFoliacion({ ordenes = [], zonaActiva }) {
  const hoyBogota = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

  const [fechaDesde, setFechaDesde] = useState(hoyBogota);
  const [fechaHasta, setFechaHasta] = useState(hoyBogota);
  const [campoFecha, setCampoFecha] = useState('fecha_legalizacion'); // 'fecha_legalizacion' o 'fecha_asignacion'
  const [folioInicialSusp, setFolioInicialSusp] = useState(1);
  const [folioInicialSeg, setFolioInicialSeg] = useState(1);
  const [folioInicialRec, setFolioInicialRec] = useState(1);

  // Filtrar órdenes en el rango y separarlas en los 3 grupos
  const gruposPorTipo = useMemo(() => {
    const suspensiones = [];
    const seguimientos = [];
    const reconexiones = [];

    ordenes.forEach((o) => {
      const rawFecha = o[campoFecha] || o.fecha_asignacion;
      const iso = extraerFechaISO(rawFecha);
      if (!iso) return;
      if (fechaDesde && iso < fechaDesde) return;
      if (fechaHasta && iso > fechaHasta) return;

      const tipo = clasificarActividad(o.actividad_folio);
      const item = { ...o, _fechaISO: iso };

      if (tipo === 'SUSPENSION') suspensiones.push(item);
      else if (tipo === 'SEGUIMIENTO') seguimientos.push(item);
      else if (tipo === 'RECONEXION') reconexiones.push(item);
    });

    // Ordenar cada grupo primero por fecha y luego estrictamente por NRO_ORDEN ascendente
    const ordenarFn = (a, b) => {
      if (a._fechaISO !== b._fechaISO) {
        return a._fechaISO.localeCompare(b._fechaISO);
      }
      return (Number(a.order_id) || 0) - (Number(b.order_id) || 0);
    };

    return {
      SUSPENSION: suspensiones.sort(ordenarFn),
      SEGUIMIENTO: seguimientos.sort(ordenarFn),
      RECONEXION: reconexiones.sort(ordenarFn)
    };
  }, [ordenes, fechaDesde, fechaHasta, campoFecha]);

  function generarPdfFoliado(tipo, listaOrdenes, folioInicio) {
    if (!listaOrdenes || listaOrdenes.length === 0) {
      alert(`No hay órdenes de ${tipo} en el rango de fechas seleccionado.`);
      return;
    }

    const titulosMap = {
      SUSPENSION: {
        tituloBase: 'ACTAS DE SUSPENSION',
        etiquetaActividad: 'SUSPENSION',
        archivo: 'FOLIOS_SUSPENSION'
      },
      SEGUIMIENTO: {
        tituloBase: 'ACTAS DE SEGUIMIENTO A LA SUSPENSION',
        etiquetaActividad: 'SEGUIMIENTO',
        archivo: 'FOLIOS_SEGUIMIENTO'
      },
      RECONEXION: {
        tituloBase: 'ACTAS DE RECONEXION',
        etiquetaActividad: 'RECONEXION',
        archivo: 'FOLIOS_RECONEXION'
      }
    };

    const config = titulosMap[tipo];
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });

    // Agrupar las órdenes por cada día (manteniendo el orden ascendente por NRO_ORDEN dentro de cada día)
    const porDia = new Map();
    listaOrdenes.forEach((o) => {
      if (!porDia.has(o._fechaISO)) porDia.set(o._fechaISO, []);
      porDia.get(o._fechaISO).push(o);
    });

    let folioActual = Number(folioInicio) || 1;
    let primeraPagina = true;

    for (const [fechaISO, ordenesDia] of porDia.entries()) {
      // Salto de página obligatorio para cada día diferente
      if (!primeraPagina) {
        doc.addPage();
      }
      primeraPagina = false;

      // Garantizar orden por NRO_ORDEN dentro del día
      ordenesDia.sort((a, b) => (Number(a.order_id) || 0) - (Number(b.order_id) || 0));

      const tituloDia = `${config.tituloBase} ${formatearFechaTitulo(fechaISO)}`;
      const fechaCorta = formatearFechaCorta(fechaISO);

      const filasTabla = ordenesDia.map((o) => {
        const fila = [
          String(o.order_id || ''),
          String(o.contrato || ''),
          String(o.desunidad || '').trim(),
          config.etiquetaActividad,
          String(folioActual),
          fechaCorta
        ];
        folioActual += 1;
        return fila;
      });

      autoTable(doc, {
        startY: 16,
        margin: { top: 22, left: 10, right: 10, bottom: 12 },
        head: [['NRO_ORDEN', 'CONTRATO', 'DESUNIDAD', 'ACTIVIDAD', 'FOLIO', 'FECHA']],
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
          0: { cellWidth: 22, halign: 'center', fontStyle: 'bold' }, // NRO_ORDEN
          1: { cellWidth: 22, halign: 'center' },                    // CONTRATO
          2: { cellWidth: 78, halign: 'left' },                      // DESUNIDAD
          3: { cellWidth: 32, halign: 'center' },                    // ACTIVIDAD
          4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' }, // FOLIO
          5: { cellWidth: 22, halign: 'center' }                     // FECHA
        },
        didDrawPage: () => {
          // Título idéntico al formato adjunto en la parte superior de cada página del día
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(0, 0, 0);
          doc.text(tituloDia, 108, 11, { align: 'center' });
        }
      });
    }

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`${config.archivo}_${zonaSlug}_${fechaDesde}_a_${fechaHasta}.pdf`);
  }

  function descargarTodosLosArchivos() {
    if (gruposPorTipo.SUSPENSION.length > 0) {
      generarPdfFoliado('SUSPENSION', gruposPorTipo.SUSPENSION, folioInicialSusp);
    }
    if (gruposPorTipo.SEGUIMIENTO.length > 0) {
      generarPdfFoliado('SEGUIMIENTO', gruposPorTipo.SEGUIMIENTO, folioInicialSeg);
    }
    if (gruposPorTipo.RECONEXION.length > 0) {
      generarPdfFoliado('RECONEXION', gruposPorTipo.RECONEXION, folioInicialRec);
    }
  }

  const totalGeneral =
    gruposPorTipo.SUSPENSION.length +
    gruposPorTipo.SEGUIMIENTO.length +
    gruposPorTipo.RECONEXION.length;

  return (
    <div className="space-y-6">
      {/* Configuración de Rango y Parámetros de Foliación */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Layers size={18} className="text-blue-400" />
              Foliación de Actas por Actividad y Día — {zonaActiva?.zona_nombre}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Ordenado por <strong>NRO_ORDEN</strong>, con <strong>salto de página por cada día</strong> y archivos separados por tipo de actividad.
            </p>
          </div>

          <button
            type="button"
            onClick={descargarTodosLosArchivos}
            disabled={totalGeneral === 0}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
          >
            <FileDown size={15} /> Descargar los 3 Archivos ({totalGeneral} órdenes)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-800 text-xs">
          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={13} /> Fecha Desde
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
              <Calendar size={13} /> Fecha Hasta
            </label>
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Fecha base para agrupar días</label>
            <select
              value={campoFecha}
              onChange={(e) => setCampoFecha(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
            >
              <option value="fecha_legalizacion">Fecha de Legalización / Ejecución</option>
              <option value="fecha_asignacion">Fecha de Asignación</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tarjetas independientes para los 3 archivos PDF */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* 1. Archivo de Suspensiones */}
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
            <FileDown size={15} /> Generar PDF Suspensiones ({gruposPorTipo.SUSPENSION.length})
          </button>
        </div>

        {/* 2. Archivo de Seguimiento a Suspensiones */}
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
            <FileDown size={15} /> Generar PDF Seguimientos ({gruposPorTipo.SEGUIMIENTO.length})
          </button>
        </div>

        {/* 3. Archivo de Reconexiones */}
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
            <FileDown size={15} /> Generar PDF Reconexiones ({gruposPorTipo.RECONEXION.length})
          </button>
        </div>
      </div>

      {/* Nota de verificación sobre clasificación */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 text-xs text-slate-400 flex items-start gap-2.5">
        <CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" />
        <div>
          Cada archivo PDF generado incluirá un salto de página automático al cambiar de fecha, encabezado superior con el formato{' '}
          <strong className="text-slate-200">ACTAS DE [TIPO] [DÍA MES DE AÑO]</strong> y las columnas{' '}
          <strong className="text-slate-200">NRO_ORDEN | CONTRATO | DESUNIDAD | ACTIVIDAD | FOLIO | FECHA</strong> ordenadas ascendentemente por número de orden.
        </div>
      </div>
    </div>
  );
}