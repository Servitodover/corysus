import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  MapPin,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  Calendar,
  Building2,
  UserCheck
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const LOGOS_EMPRESA = {
  SERVITODO: '/logos/servitodo.png',
  BGL: '/logos/bgl.png'
};

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function esOrdenAnulada(o) {
  const estado = normalizarTexto(o?.estado_orden);
  const causal = normalizarTexto(o?.estado_causal);
  return estado.includes('ANULAD') || causal.includes('ANULAD');
}

function limpiarPrefijoCuadrilla(nombre) {
  return normalizarTexto(nombre)
    .replace(/^CE\s*[-–—:]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatearFechaCorta(yyyyMmDd) {
  if (!yyyyMmDd) return '-';
  const partes = String(yyyyMmDd).split('-');
  if (partes.length === 3) {
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }
  return yyyyMmDd;
}

function extraerFechaBogotaISO(valor) {
  if (!valor) return '';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });
}

function perteneceAContratoComercial(o, contratoActivo) {
  if (!contratoActivo) return true;
  if (o?.contrato_id && contratoActivo.id) {
    return String(o.contrato_id) === String(contratoActivo.id);
  }
  const ref = extraerFechaBogotaISO(
    o?.fecha_cambio_unidad || o?.fecha_asignacion || o?.fecha_legalizacion
  );
  if (!ref) return true;
  const ini = String(contratoActivo.fecha_inicio || '').slice(0, 10);
  const fin = String(contratoActivo.fecha_fin || '').slice(0, 10);
  if (ini && ref < ini) return false;
  if (fin && ref > fin) return false;
  return true;
}

function obtenerNombreCuadrillaCanonico(o) {
  const candidatos = [o.desunidad, o.nombre_tecnico, o.usuario_legaliza]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  if (candidatos.length === 0) {
    return {
      clave: 'SIN CUADRILLA / SIN TECNICO',
      etiqueta: 'SIN CUADRILLA / SIN TÉCNICO'
    };
  }

  const conPrefijo = candidatos.find((c) => /^CE\s*[-–—:]?\s*/i.test(c.trim()));
  const elegido = conPrefijo || candidatos[0];
  const etiqueta = normalizarTexto(elegido);
  const clave = limpiarPrefijoCuadrilla(elegido) || etiqueta;

  return { clave, etiqueta };
}

function extraerViaHastaNumero(texto) {
  const t = normalizarTexto(texto);
  if (!t) return null;

  const match = t.match(
    /\b(CL|CALLE|KR|K|CR|CRA|CARRERA|TV|TRANSV|TRANSVERSAL|DG|DIAG|DIAGONAL)\s*\.?\s*(\d+[A-Z]?(?:\s*(?:BIS|SUR|NTE|NORTE|ESTE|OESTE))?)(?=\s*(?:#|NO\.?|NRO\.?|CRUCE|-|$))/
  );

  if (!match) return null;

  const prefijoRaw = match[1];
  const numero = match[2].replace(/\s+/g, ' ').trim();

  let prefijo = prefijoRaw;
  if (prefijoRaw === 'CALLE') prefijo = 'CL';
  else if (['K', 'CR', 'CRA', 'CARRERA'].includes(prefijoRaw)) prefijo = 'KR';
  else if (['TRANSV', 'TRANSVERSAL'].includes(prefijoRaw)) prefijo = 'TV';
  else if (['DIAG', 'DIAGONAL'].includes(prefijoRaw)) prefijo = 'DG';

  return `${prefijo} ${numero}`;
}

function resumirSectorDesdeOrdenes(listaOrdenes) {
  const sectoresUnicos = new Map();

  for (const o of listaOrdenes) {
    const barrioRaw = String(o.barrio || '').trim();
    const dirRaw = String(o.direccion || '').trim();

    const viaDesdeDir = extraerViaHastaNumero(dirRaw);
    const viaDesdeBarrio = extraerViaHastaNumero(barrioRaw);
    const via = viaDesdeDir || viaDesdeBarrio;

    if (via) {
      const claveVia = normalizarTexto(via);
      if (!sectoresUnicos.has(claveVia)) {
        sectoresUnicos.set(claveVia, via);
      }
    }

    if (barrioRaw && !viaDesdeBarrio) {
      const claveBarrio = normalizarTexto(barrioRaw);
      if (claveBarrio && !sectoresUnicos.has(claveBarrio)) {
        sectoresUnicos.set(claveBarrio, barrioRaw.toUpperCase());
      }
    } else if (!via && dirRaw) {
      const baseDir = normalizarTexto(dirRaw.split(/[#-]/)[0]);
      if (baseDir.length >= 3 && !sectoresUnicos.has(baseDir)) {
        sectoresUnicos.set(baseDir, baseDir);
      }
    }
  }

  return sectoresUnicos.size > 0
    ? Array.from(sectoresUnicos.values()).join(' • ')
    : 'SECTOR SIN ESPECIFICAR';
}

function resolverLogoEmpresa(empresa) {
  const norm = normalizarTexto(
    typeof empresa === 'string' ? empresa : empresa?.nombre || empresa?.razon_social || ''
  );
  if (norm.includes('BGL')) {
    return {
      nombre: empresa?.nombre || empresa?.razon_social || 'BGL INGENIERÍA S.A.S.',
      nit: empresa?.nit || '900430975',
      logo: empresa?.logo_url || LOGOS_EMPRESA.BGL
    };
  }
  return {
    nombre: empresa?.nombre || empresa?.razon_social || 'SERVITODO ASOCIADOS S.A.S.',
    nit: empresa?.nit || '',
    logo: empresa?.logo_url || LOGOS_EMPRESA.SERVITODO
  };
}

async function urlAbase64(url) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export default function ModuloSectorizacionFT005({
  ordenes = [],
  zonaActiva,
  empresaActiva,
  usuarioConectado,
  contratoActivo = null,
  contrato = null
}) {
  const hoyLocal = useMemo(
    () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' }),
    []
  );

  const [fechaSeleccionada, setFechaSeleccionada] = useState(hoyLocal);
  const [campoFecha, setCampoFecha] = useState('fecha_cambio_unidad');
  const [registrosFecha, setRegistrosFecha] = useState([]);
  const [anuladasOmitidas, setAnuladasOmitidas] = useState(0);
  const [cargando, setCargando] = useState(false);
  const [generandoPdf, setGenerandoPdf] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  const etiquetaContrato = useMemo(() => {
    if (contratoActivo?.numero_contrato) {
      const ini = String(contratoActivo.fecha_inicio || '').slice(0, 10);
      const fin = String(contratoActivo.fecha_fin || '').slice(0, 10);
      return ini && fin
        ? `${contratoActivo.numero_contrato} (${ini} a ${fin})`
        : String(contratoActivo.numero_contrato);
    }
    return contrato || 'TODOS LOS CONTRATOS';
  }, [contratoActivo, contrato]);

  const slugContrato = useMemo(() => {
    const base = contratoActivo?.numero_contrato || contrato || 'TODOS';
    return String(base).replace(/[^a-zA-Z0-9]+/g, '_');
  }, [contratoActivo, contrato]);

  const infoEmpresa = useMemo(() => resolverLogoEmpresa(empresaActiva), [empresaActiva]);

  const nombreResponsable = useMemo(() => {
    if (typeof usuarioConectado === 'string' && usuarioConectado.trim()) {
      return usuarioConectado.trim().toUpperCase();
    }
    return (
      usuarioConectado?.nombre_completo ||
      usuarioConectado?.nombre ||
      usuarioConectado?.usuario ||
      usuarioConectado?.email ||
      'USUARIO CONECTADO'
    )
      .toString()
      .trim()
      .toUpperCase();
  }, [usuarioConectado]);

  async function cargarAsignacionesPorFecha() {
    const zonaId = zonaActiva?.zona_id || zonaActiva?.id;
    if (!fechaSeleccionada) return;

    setCargando(true);
    setErrorCarga('');

    const inicioDia = `${fechaSeleccionada}T00:00:00.000-05:00`;
    const finDia = `${fechaSeleccionada}T23:59:59.999-05:00`;
    const columnaFecha =
      campoFecha === 'fecha_asignacion' ? 'fecha_asignacion' : 'fecha_cambio_unidad';

    try {
      const acumulado = [];
      const tamPagina = 1000;
      let desde = 0;
      let seguir = true;

      while (seguir) {
        let query = supabase
          .from('ordenes_operativas')
          .select(
            'order_id, zona_id, contrato_id, zona_operativa_desc, contrato, producto, direccion, barrio, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, estado_causal, fecha_asignacion, fecha_legalizacion, fecha_cambio_unidad'
          )
          .gte(columnaFecha, inicioDia)
          .lte(columnaFecha, finDia)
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

      const enContrato = acumulado.filter((o) => perteneceAContratoComercial(o, contratoActivo));
      const activas = enContrato.filter((o) => !esOrdenAnulada(o));
      setAnuladasOmitidas(enContrato.length - activas.length);
      setRegistrosFecha(activas);
    } catch (err) {
      console.error('Error cargando sectorización por fecha para FT-OP-005:', err);
      setErrorCarga(err.message || 'Error al consultar órdenes en Supabase');

      const respaldoLocal = (ordenes || []).filter((o) => {
        if (esOrdenAnulada(o)) return false;
        if (!perteneceAContratoComercial(o, contratoActivo)) return false;
        const refFecha = o[columnaFecha] || o.fecha_cambio_unidad || o.fecha_asignacion;
        const fRef = extraerFechaBogotaISO(refFecha);
        const coincideFecha = fRef === fechaSeleccionada;
        const coincideZona = !zonaId || o.zona_id === zonaId;
        return coincideFecha && coincideZona;
      });
      setAnuladasOmitidas(0);
      setRegistrosFecha(respaldoLocal);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarAsignacionesPorFecha();
  }, [zonaActiva?.zona_id, zonaActiva?.id, contratoActivo?.id, fechaSeleccionada, campoFecha]);

  const filasSectorizacion = useMemo(() => {
    const mapaCuadrillas = new Map();

    for (const o of registrosFecha) {
      if (esOrdenAnulada(o)) continue;
      const { clave, etiqueta } = obtenerNombreCuadrillaCanonico(o);
      if (!mapaCuadrillas.has(clave)) {
        mapaCuadrillas.set(clave, {
          cuadrilla: etiqueta,
          ordenes: []
        });
      } else {
        const actual = mapaCuadrillas.get(clave);
        if (actual.cuadrilla.length < etiqueta.length) {
          actual.cuadrilla = etiqueta;
        }
      }
      mapaCuadrillas.get(clave).ordenes.push(o);
    }

    const resultado = Array.from(mapaCuadrillas.values()).map(({ cuadrilla, ordenes: lista }) => ({
      cuadrilla,
      cantidad: lista.length,
      sector: resumirSectorDesdeOrdenes(lista)
    }));

    resultado.sort((a, b) => a.cuadrilla.localeCompare(b.cuadrilla, 'es'));
    return resultado.map((r, i) => ({ ...r, item: i + 1 }));
  }, [registrosFecha]);

  const totalOrdenesDia = useMemo(
    () => filasSectorizacion.reduce((acc, f) => acc + f.cantidad, 0),
    [filasSectorizacion]
  );

  const etiquetaCriterio =
    campoFecha === 'fecha_asignacion' ? 'FECHA ASIG.' : 'FECHA REASIG. UNIDAD';

  function exportarExcel() {
    const zonaNombre = zonaActiva?.zona_nombre || zonaActiva?.nombre || '';
    const fechaFmt = formatearFechaCorta(fechaSeleccionada);

    const encabezadoBloque = [
      [
        infoEmpresa.nombre,
        '',
        'SECTORIZACIÓN DE ACTIVIDADES DE SUSPENSIÓN, RECONEXIÓN Y SEGUIMIENTO',
        '',
        '',
        '',
        'CODIGO: FT-OP-005',
        'VERSION: V1'
      ],
      [
        `${etiquetaCriterio}:`,
        fechaFmt,
        'ZONA:',
        zonaNombre,
        'CONTRATO:',
        etiquetaContrato,
        'RESPONSABLE:',
        nombreResponsable
      ],
      ['No. C', 'CUADRILLA / TÉCNICO', 'CANT', 'SECTOR', '', '', '', '']
    ];

    const cuerpoFilas = filasSectorizacion.map((f) => [
      f.item,
      f.cuadrilla,
      f.cantidad,
      f.sector,
      '',
      '',
      '',
      ''
    ]);

    const filaTotal = [
      '',
      `TOTAL ASIGNADO (${filasSectorizacion.length} CUADRILLAS)`,
      totalOrdenesDia,
      'Barrios sin duplicar y vías agrupadas hasta el número',
      '',
      '',
      '',
      ''
    ];

    const ws = XLSX.utils.aoa_to_sheet([...encabezadoBloque, ...cuerpoFilas, filaTotal]);
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 0, c: 5 } },
      { s: { r: 2, c: 3 }, e: { r: 2, c: 7 } },
      ...filasSectorizacion.map((_, idx) => ({
        s: { r: 3 + idx, c: 3 },
        e: { r: 3 + idx, c: 7 }
      })),
      {
        s: { r: 3 + filasSectorizacion.length, c: 3 },
        e: { r: 3 + filasSectorizacion.length, c: 7 }
      }
    ];

    ws['!cols'] = [
      { wch: 8 },
      { wch: 34 },
      { wch: 9 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
      { wch: 22 }
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'FT-OP-005_Sectorizacion');

    const zonaSlug = String(zonaNombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    XLSX.writeFile(wb, `FT_OP_005_${slugContrato}_${zonaSlug}_${fechaSeleccionada || 'HOY'}.xlsx`);
  }

  async function descargarPdfCliente() {
    if (filasSectorizacion.length === 0) return;

    setGenerandoPdf(true);
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
      const zonaNombre = zonaActiva?.zona_nombre || zonaActiva?.nombre || 'ZONA';
      const fechaFmt = formatearFechaCorta(fechaSeleccionada);
      const logoBase64 = await urlAbase64(infoEmpresa.logo);

      const startY = 39;
      const bodyRows = filasSectorizacion.map((f) => [
        String(f.item),
        f.cuadrilla,
        String(f.cantidad),
        f.sector
      ]);

      bodyRows.push([
        '',
        `TOTAL ASIGNADO (${filasSectorizacion.length} CUADRILLAS)`,
        String(totalOrdenesDia),
        'Barrios sin duplicar y vías agrupadas hasta el número'
      ]);

      autoTable(doc, {
        startY,
        head: [['No. C', 'CUADRILLA / TÉCNICO', 'CANT', 'SECTOR']],
        body: bodyRows,
        theme: 'grid',
        margin: { top: startY, left: 10, right: 10, bottom: 10 },
        styles: {
          fontSize: 8,
          cellPadding: 2,
          valign: 'middle',
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.25
        },
        headStyles: {
          fillColor: [226, 232, 240],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center'
        },
        columnStyles: {
          0: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 72, fontStyle: 'bold' },
          2: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 155.9 }
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === bodyRows.length - 1) {
            data.cell.styles.fillColor = [241, 245, 249];
            data.cell.styles.fontStyle = 'bold';
          }
        },
        didDrawPage: () => {
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(0.35);
          doc.rect(10, 10, 259.9, 17);

          let xTexto = 13;
          if (logoBase64) {
            try {
              const fmtImg = logoBase64.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
              doc.addImage(logoBase64, fmtImg, 12, 11.5, 16, 14, undefined, 'FAST');
              xTexto = 30;
            } catch {
              xTexto = 13;
            }
          }

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.text(infoEmpresa.nombre, xTexto, 16.5, { maxWidth: 46 });
          if (infoEmpresa.nit) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.text(`NIT: ${infoEmpresa.nit}`, xTexto, 22.5);
          }

          doc.line(78, 10, 78, 27);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10.5);
          doc.text(
            'SECTORIZACIÓN DE ACTIVIDADES DE SUSPENSIÓN, RECONEXIÓN Y SEGUIMIENTO',
            154,
            19.5,
            { align: 'center', maxWidth: 145 }
          );

          doc.line(230, 10, 230, 27);
          doc.setFontSize(7.5);
          doc.text('CODIGO: FT-OP-005', 233, 14.5);
          doc.text('VERSION: V1', 233, 19.5);
          doc.text('CARTA HORIZONTAL', 233, 24.5);

          doc.rect(10, 27, 259.9, 8);
          doc.setFontSize(8);
          doc.text(`${etiquetaCriterio}: ${fechaFmt}`, 13, 32);
          doc.text(`ZONA: ${zonaNombre}`, 74, 32, { maxWidth: 52 });
          doc.text(`CONTRATO: ${etiquetaContrato}`, 128, 32, { maxWidth: 82 });
          doc.text(`RESPONSABLE: ${nombreResponsable}`, 212, 32, { maxWidth: 57 });
        }
      });

      const zonaSlug = String(zonaNombre).replace(/[^a-zA-Z0-9]+/g, '_');
      doc.save(`FT_OP_005_${slugContrato}_${zonaSlug}_${fechaSeleccionada || 'HOY'}.pdf`);
    } finally {
      setGenerandoPdf(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={13} /> Fecha de Control
            </label>
            <input
              type="date"
              value={fechaSeleccionada}
              onChange={(e) => setFechaSeleccionada(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Criterio de Fecha</label>
            <select
              value={campoFecha}
              onChange={(e) => setCampoFecha(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="fecha_cambio_unidad">Reasignación Unidad (fecha_cambio_unidad)</option>
              <option value="fecha_asignacion">Asignación Original (fecha_asignacion)</option>
            </select>
          </div>

          <div className="text-slate-300">
            <span className="block text-slate-400 text-[11px] flex items-center gap-1">
              <Building2 size={12} /> Empresa Activa
            </span>
            <span className="font-semibold text-white">{infoEmpresa.nombre}</span>
          </div>

          <div className="text-slate-300">
            <span className="block text-slate-400 text-[11px] text-slate-400">
              Contrato Comercial
            </span>
            <span className="font-semibold text-indigo-300">{etiquetaContrato}</span>
          </div>

          <div className="text-slate-300">
            <span className="block text-slate-400 text-[11px] flex items-center gap-1">
              <UserCheck size={12} /> Responsable (Sesión)
            </span>
            <span className="font-semibold text-emerald-300">{nombreResponsable}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={cargarAsignacionesPorFecha}
            disabled={cargando}
            className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} /> Actualizar
          </button>

          <button
            type="button"
            onClick={exportarExcel}
            disabled={filasSectorizacion.length === 0}
            className="flex items-center gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <FileSpreadsheet size={14} /> Excel
          </button>

          <button
            type="button"
            onClick={descargarPdfCliente}
            disabled={filasSectorizacion.length === 0 || generandoPdf}
            className="flex items-center gap-1.5 text-xs bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <FileDown size={14} /> {generandoPdf ? 'Generando PDF...' : 'Descargar PDF Cliente'}
          </button>
        </div>
      </div>

      {errorCarga && (
        <div className="bg-rose-950/60 border border-rose-800 text-rose-200 text-xs rounded-xl p-3">
          {errorCarga}
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-slate-300">
            <strong className="text-white">Grilla FT-OP-005</strong> — {etiquetaCriterio}:{' '}
            <span className="font-mono text-blue-400">{formatearFechaCorta(fechaSeleccionada)}</span>{' '}
            • Zona:{' '}
            <span className="font-semibold text-white">
              {zonaActiva?.zona_nombre || zonaActiva?.nombre || 'Todas'}
            </span>
          </div>
          <div className="text-slate-400 font-mono">
            {registrosFecha.length} órdenes • {filasSectorizacion.length} cuadrillas • {anuladasOmitidas} anuladas omitidas
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-800/90 text-slate-300 uppercase">
              <tr>
                <th className="w-16 py-2.5 px-3 border-b border-slate-700 text-center">No. C</th>
                <th className="w-72 py-2.5 px-3 border-b border-slate-700">Cuadrilla / Técnico</th>
                <th className="w-24 py-2.5 px-3 border-b border-slate-700 text-center">Cant.</th>
                <th className="py-2.5 px-3 border-b border-slate-700">
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={12} /> Sector
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {cargando ? (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-slate-400">
                    Consultando órdenes para {formatearFechaCorta(fechaSeleccionada)}...
                  </td>
                </tr>
              ) : filasSectorizacion.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-slate-400">
                    No hay órdenes para la fecha {formatearFechaCorta(fechaSeleccionada)}.
                  </td>
                </tr>
              ) : (
                filasSectorizacion.map((fila) => (
                  <tr key={fila.item} className="hover:bg-slate-800/40">
                    <td className="py-2 px-3 border-r border-slate-800/70 font-mono font-bold text-center text-blue-400">
                      {fila.item}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-800/70 font-semibold">
                      {fila.cuadrilla}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-800/70 font-mono font-bold text-center">
                      {fila.cantidad}
                    </td>
                    <td className="py-2 px-3 leading-snug text-slate-300">{fila.sector}</td>
                  </tr>
                ))
              )}
            </tbody>
            {filasSectorizacion.length > 0 && (
              <tfoot className="bg-slate-800/60 font-bold text-xs text-white">
                <tr>
                  <td colSpan={2} className="py-2.5 px-3 border-t border-slate-700 text-right">
                    TOTAL ASIGNADO ({filasSectorizacion.length} CUADRILLAS)
                  </td>
                  <td className="py-2.5 px-3 border-t border-slate-700 font-mono text-center text-emerald-400">
                    {totalOrdenesDia}
                  </td>
                  <td className="py-2.5 px-3 border-t border-slate-700 text-slate-400 font-normal">
                    Barrios sin duplicar y vías agrupadas hasta el número
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
