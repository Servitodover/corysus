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
 * Ejemplos:
 * - "CL 15 # 24-10" -> "CL 15"
 * - "calle 18 sur # 4" -> "CL 18 SUR"
 * - "KR 32 # 12" -> "KR 32"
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

  const totalPaginas = Math.max(1, Math.ceil(filasSectorizacion.length / 15));

  function exportarExcel() {
    const datos = filasSectorizacion.map((f) => ({
      NO_C: f.item,
      FECHA: formatearFechaCorta(fechaSeleccionada),
      ZONA: zonaActiva?.zona_nombre || zonaActiva?.nombre || '',
      CONTRATO: contrato,
      RESPONSABLE: nombreResponsable,
      CUADRILLA: f.cuadrilla,
      CANT: f.cantidad,
      SECTOR: f.sector
    }));

    const ws = XLSX.utils.json_to_sheet(datos);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'FT-OP-005_Sectorizacion');

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    XLSX.writeFile(wb, `FT_OP_005_${zonaSlug}_${fechaSeleccionada || 'HOY'}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #ffffff !important; color: #000000 !important; }
          .hoja-ft005 {
            box-shadow: none !important;
            border: 1.5px solid #000000 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 8px !important;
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
            <Printer size={14} /> Imprimir / PDF
          </button>
        </div>
      </div>

      {errorCarga && (
        <div className="no-print bg-rose-950/60 border border-rose-800 text-rose-200 text-xs rounded-xl p-3">
          {errorCarga}
        </div>
      )}

      {/* Formato FT-OP-005 */}
      <div className="hoja-ft005 bg-white text-black border-2 border-black rounded-sm overflow-hidden shadow-lg">
        {/* Fila superior: Logo | Título | Código / Versión / Página */}
        <div className="grid grid-cols-12 border-b-2 border-black text-center">
          <div className="col-span-3 sm:col-span-2 p-2 border-r-2 border-black flex flex-col items-center justify-center">
            <img
              src={infoEmpresa.logo}
              alt={infoEmpresa.nombre}
              className="max-h-12 object-contain"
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
            <div className="p-1">PAG. 1 DE {totalPaginas}</div>
          </div>
        </div>

        {/* Fila de metadatos: FECHA | ZONA | CONTRATO | RESPONSABLE */}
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

        {/* Cabecera de columnas */}
        <div className="grid grid-cols-12 border-b-2 border-black bg-slate-200 text-[11px] font-extrabold uppercase text-center">
          <div className="col-span-1 p-1.5 border-r border-black">No. C</div>
          <div className="col-span-4 sm:col-span-3 p-1.5 border-r border-black">
            CUADRILLA
          </div>
          <div className="col-span-2 sm:col-span-1 p-1.5 border-r border-black">CANT</div>
          <div className="col-span-5 sm:col-span-7 p-1.5 flex items-center justify-center gap-1">
            <MapPin size={12} /> SECTOR
          </div>
        </div>

        {/* Filas por cuadrilla */}
        {cargando ? (
          <div className="p-6 text-center text-xs text-slate-600">
            Cargando asignación del día...
          </div>
        ) : filasSectorizacion.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-600">
            No hay órdenes asignadas para la fecha {formatearFechaCorta(fechaSeleccionada)} en{' '}
            {zonaActiva?.zona_nombre || 'la zona seleccionada'}.
          </div>
        ) : (
          <div className="divide-y divide-black text-xs">
            {filasSectorizacion.map((fila) => (
              <div key={fila.item} className="grid grid-cols-12 min-h-[42px] items-stretch">
                <div className="col-span-1 p-2 border-r border-black font-mono font-bold flex items-center justify-center">
                  {fila.item}
                </div>
                <div className="col-span-4 sm:col-span-3 p-2 border-r border-black font-semibold flex items-center">
                  {fila.cuadrilla}
                </div>
                <div className="col-span-2 sm:col-span-1 p-2 border-r border-black font-mono font-bold flex items-center justify-center">
                  {fila.cantidad}
                </div>
                <div className="col-span-5 sm:col-span-7 p-2 flex items-center leading-snug">
                  {fila.sector}
                </div>
              </div>
            ))}

            {/* Fila total */}
            <div className="grid grid-cols-12 bg-slate-100 font-extrabold text-xs border-t-2 border-black">
              <div className="col-span-5 sm:col-span-4 p-2 border-r border-black text-right pr-3">
                TOTAL ASIGNADO ({filasSectorizacion.length} CUADRILLAS)
              </div>
              <div className="col-span-2 sm:col-span-1 p-2 border-r border-black font-mono text-center">
                {totalOrdenesDia}
              </div>
              <div className="col-span-5 sm:col-span-7 p-2 text-slate-700">
                Barrios sin duplicar y vías agrupadas hasta el número
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}