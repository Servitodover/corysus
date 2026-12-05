import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  MapPin,
  Printer,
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

function obtenerClaveFechaDia(valor) {
  if (!valor) return '';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });
}

function formatearFechaCorta(yyyyMmDd) {
  if (!yyyyMmDd) return '-';
  const partes = String(yyyyMmDd).split('-');
  if (partes.length === 3) {
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }
  return yyyyMmDd;
}

function obtenerCuadrilla(o) {
  const tec = String(o.nombre_tecnico || '').trim();
  if (tec) return tec;
  const usr = String(o.usuario_legaliza || '').trim();
  if (usr) return usr;
  const uni = String(o.desunidad || '').trim();
  if (uni) return uni;
  return 'SIN CUADRILLA / SIN TÉCNICO';
}

/**
 * Extrae la vía hasta su número principal (y sufijos como BIS/SUR/NTE/ESTE/OESTE),
 * deteniéndose antes del cruce/placa (#, -, NO., NRO., CRUCE o fin de cadena).
 */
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

/**
 * Resume las direcciones/barrios de una cuadrilla:
 * - Calles y carreras van hasta el número sin repetir.
 * - Barrios o sectores aparecen una sola vez.
 */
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

export default function ModuloSectorizacionFT005({
  ordenes = [],
  zonaActiva,
  empresaActiva,
  usuarioConectado,
  contrato = 'CONTRATO 702 DE 2026'
}) {
  const hoyLocal = useMemo(
    () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' }),
    []
  );

  const [fechaSeleccionada, setFechaSeleccionada] = useState(hoyLocal);
  const [registrosZona, setRegistrosZona] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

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

  async function cargarAsignacionesDia() {
    const zonaId = zonaActiva?.zona_id || zonaActiva?.id;
    if (!zonaId) {
      setRegistrosZona(ordenes);
      return;
    }

    setCargando(true);
    setErrorCarga('');

    try {
      const acumulado = [];
      const tamPagina = 1000;
      let desde = 0;
      let seguir = true;

      while (seguir) {
        const { data, error } = await supabase
          .from('ordenes_operativas')
          .select(
            'order_id, zona_id, zona_operativa_desc, contrato, producto, direccion, barrio, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, fecha_asignacion, fecha_legalizacion'
          )
          .eq('zona_id', zonaId)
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

      setRegistrosZona(acumulado);
    } catch (err) {
      console.error('Error cargando asignación diaria para FT-OP-005:', err);
      setErrorCarga(err.message || 'Error al consultar asignación en Supabase');
      setRegistrosZona(ordenes);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargarAsignacionesDia();
  }, [zonaActiva?.zona_id, zonaActiva?.id]);

  const fuenteDatos = registrosZona.length > 0 ? registrosZona : ordenes;

  const fechasDisponibles = useMemo(() => {
    const setFechas = new Set();
    for (const o of fuenteDatos) {
      const f = obtenerClaveFechaDia(o.fecha_asignacion || o.fecha_legalizacion);
      if (f) setFechas.add(f);
    }
    return Array.from(setFechas).sort((a, b) => b.localeCompare(a));
  }, [fuenteDatos]);

  useEffect(() => {
    if (fechasDisponibles.length > 0 && !fechasDisponibles.includes(fechaSeleccionada)) {
      setFechaSeleccionada(fechasDisponibles[0]);
    }
  }, [fechasDisponibles]);

  const filasSectorizacion = useMemo(() => {
    const asignadasDia = fuenteDatos.filter((o) => {
      const fAsig = obtenerClaveFechaDia(o.fecha_asignacion);
      return fAsig === fechaSeleccionada;
    });

    const mapaCuadrillas = new Map();

    for (const o of asignadasDia) {
      const cuadrilla = obtenerCuadrilla(o);
      if (!mapaCuadrillas.has(cuadrilla)) {
        mapaCuadrillas.set(cuadrilla, []);
      }
      mapaCuadrillas.get(cuadrilla).push(o);
    }

    const resultado = Array.from(mapaCuadrillas.entries()).map(([cuadrilla, lista]) => ({
      cuadrilla,
      cantidad: lista.length,
      sector: resumirSectorDesdeOrdenes(lista)
    }));

    resultado.sort((a, b) => a.cuadrilla.localeCompare(b.cuadrilla, 'es'));
    return resultado.map((r, i) => ({ ...r, item: i + 1 }));
  }, [fuenteDatos, fechaSeleccionada]);

  const totalOrdenesDia = useMemo(
    () => filasSectorizacion.reduce((acc, f) => acc + f.cantidad, 0),
    [filasSectorizacion]
  );

  function exportarExcel() {
    const zonaNombre = zonaActiva?.zona_nombre || zonaActiva?.nombre || '';
    const fechaFmt = formatearFechaCorta(fechaSeleccionada);

    const encabezadoBloque = [
      [infoEmpresa.nombre, '', 'SECTORIZACIÓN DE ACTIVIDADES DE SUSPENSIÓN, RECONEXIÓN Y SEGUIMIENTO', '', '', '', 'CODIGO: FT-OP-005', 'VERSION: V1'],
      ['FECHA:', fechaFmt, 'ZONA:', zonaNombre, 'CONTRATO:', contrato, 'RESPONSABLE:', nombreResponsable],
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
      { s: { r: 3 + filasSectorizacion.length, c: 3 }, e: { r: 3 + filasSectorizacion.length, c: 7 } }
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
    XLSX.writeFile(wb, `FT_OP_005_${zonaSlug}_${fechaSeleccionada || 'HOY'}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <style>{`
        @page {
          size: letter landscape;
          margin: 8mm;
        }
        @media print {
          .no-print { display: none !important; }
          body {
            background: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .hoja-ft005 {
            box-shadow: none !important;
            border: none !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .tabla-ft005 thead {
            display: table-header-group;
          }
          .tabla-ft005 tfoot {
            display: table-footer-group;
          }
          .tabla-ft005 tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      `}</style>

      {/* Controles operativos (no se imprimen) */}
      <div className="no-print bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Calendar size={13} /> Fecha de Asignación
            </label>
            <input
              type="date"
              value={fechaSeleccionada}
              onChange={(e) => setFechaSeleccionada(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono"
            />
          </div>

          <div className="text-slate-300">
            <span className="block text-slate-400 text-[11px] flex items-center gap-1">
              <Building2 size={12} /> Empresa Activa
            </span>
            <span className="font-semibold text-white">{infoEmpresa.nombre}</span>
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
            onClick={cargarAsignacionesDia}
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
            onClick={() => window.print()}
            disabled={filasSectorizacion.length === 0}
            className="flex items-center gap-1.5 text-xs bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <Printer size={14} /> Imprimir / PDF (Carta Horizontal)
          </button>
        </div>
      </div>

      {errorCarga && (
        <div className="no-print bg-rose-950/60 border border-rose-800 text-rose-200 text-xs rounded-xl p-3">
          {errorCarga}
        </div>
      )}

      {/* Hoja FT-OP-005 en formato tabla para repetir encabezado en cada página al imprimir */}
      <div className="hoja-ft005 bg-white text-black rounded-sm overflow-x-auto shadow-lg">
        <table className="tabla-ft005 w-full border-collapse border-2 border-black text-black">
          <thead>
            <tr>
              <th colSpan={4} className="p-0 font-normal text-left">
                <div className="grid grid-cols-12 border-b-2 border-black text-center">
                  <div className="col-span-3 sm:col-span-2 p-2 border-r-2 border-black flex flex-col items-center justify-center">
                    <img
                      src={infoEmpresa.logo}
                      alt={infoEmpresa.nombre}
                      className="max-h-11 object-contain"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                    <span className="text-[10px] font-bold leading-tight mt-1">
                      {infoEmpresa.nombre}
                    </span>
                  </div>

                  <div className="col-span-6 sm:col-span-7 p-2 border-r-2 border-black flex items-center justify-center">
                    <h2 className="font-extrabold text-xs sm:text-base uppercase tracking-wide leading-snug">
                      SECTORIZACIÓN DE ACTIVIDADES DE SUSPENSIÓN, RECONEXIÓN Y SEGUIMIENTO
                    </h2>
                  </div>

                  <div className="col-span-3 text-[10px] font-bold flex flex-col justify-between">
                    <div className="p-1 border-b border-black">CODIGO: FT-OP-005</div>
                    <div className="p-1 border-b border-black">VERSION: V1</div>
                    <div className="p-1">CARTA HORIZONTAL</div>
                  </div>
                </div>

                <div className="grid grid-cols-12 border-b-2 border-black text-[11px] font-bold">
                  <div className="col-span-3 sm:col-span-2 grid grid-cols-2 border-r border-black">
                    <div className="p-1.5 bg-slate-100 border-r border-black flex items-center">
                      FECHA
                    </div>
                    <div className="p-1.5 font-mono flex items-center justify-center">
                      {formatearFechaCorta(fechaSeleccionada)}
                    </div>
                  </div>

                  <div className="col-span-5 sm:col-span-4 grid grid-cols-3 border-r border-black">
                    <div className="p-1.5 bg-slate-100 border-r border-black flex items-center">
                      ZONA
                    </div>
                    <div className="col-span-2 p-1.5 flex items-center truncate">
                      {zonaActiva?.zona_nombre || zonaActiva?.nombre || '-'}
                    </div>
                  </div>

                  <div className="col-span-4 sm:col-span-3 grid grid-cols-2 border-r border-black">
                    <div className="p-1.5 bg-slate-100 border-r border-black flex items-center">
                      CONTRATO
                    </div>
                    <div className="p-1.5 flex items-center truncate">{contrato}</div>
                  </div>

                  <div className="col-span-12 sm:col-span-3 grid grid-cols-3">
                    <div className="p-1.5 bg-slate-100 border-r border-black flex items-center">
                      RESPONSABLE
                    </div>
                    <div className="col-span-2 p-1.5 flex items-center truncate">
                      {nombreResponsable}
                    </div>
                  </div>
                </div>
              </th>
            </tr>

            <tr className="bg-slate-200 text-[11px] font-extrabold uppercase text-center">
              <th className="w-14 p-1.5 border border-black">No. C</th>
              <th className="w-64 p-1.5 border border-black text-left">CUADRILLA / TÉCNICO</th>
              <th className="w-20 p-1.5 border border-black">CANT</th>
              <th className="p-1.5 border border-black text-left">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} /> SECTOR
                </span>
              </th>
            </tr>
          </thead>

          <tbody className="text-xs">
            {cargando ? (
              <tr>
                <td colSpan={4} className="p-6 text-center text-slate-600 border border-black">
                  Cargando asignación del día...
                </td>
              </tr>
            ) : filasSectorizacion.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-6 text-center text-slate-600 border border-black">
                  No hay órdenes asignadas para la fecha {formatearFechaCorta(fechaSeleccionada)} en{' '}
                  {zonaActiva?.zona_nombre || 'la zona seleccionada'}.
                </td>
              </tr>
            ) : (
              filasSectorizacion.map((fila) => (
                <tr key={fila.item} className="align-middle">
                  <td className="p-2 border border-black font-mono font-bold text-center">
                    {fila.item}
                  </td>
                  <td className="p-2 border border-black font-semibold">
                    {fila.cuadrilla}
                  </td>
                  <td className="p-2 border border-black font-mono font-bold text-center">
                    {fila.cantidad}
                  </td>
                  <td className="p-2 border border-black leading-snug">
                    {fila.sector}
                  </td>
                </tr>
              ))
            )}
          </tbody>

          {filasSectorizacion.length > 0 && (
            <tfoot>
              <tr className="bg-slate-100 font-extrabold text-xs">
                <td colSpan={2} className="p-2 border border-black text-right pr-3">
                  TOTAL ASIGNADO ({filasSectorizacion.length} CUADRILLAS)
                </td>
                <td className="p-2 border border-black font-mono text-center">
                  {totalOrdenesDia}
                </td>
                <td className="p-2 border border-black text-slate-700">
                  Barrios sin duplicar y vías agrupadas hasta el número
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}