import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Scissors,
  Zap,
  BarChart3,
  RefreshCw,
  AlertTriangle,
  Clock,
  Filter
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

function extraerFechaISO(valor) {
  if (!valor) return '';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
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

function obtenerCausalLimpia(o) {
  const raw = String(o?.estado_causal || '').trim();
  return raw ? normalizarTexto(raw) : 'SIN CAUSAL';
}

function esOrdenAnulada(o) {
  const est = normalizarTexto(o.estado_orden);
  const causal = obtenerCausalLimpia(o);
  return est.includes('ANULAD') || causal.includes('ANULAD');
}

function esOrdenCerrada(o) {
  if (esOrdenAnulada(o)) return false;
  const est = normalizarTexto(o.estado_orden);
  if (est === 'ASIGNADA' || est === 'PENDIENTE') return false;
  return (
    est.includes('CERRAD') ||
    est.includes('EJECUT') ||
    est.includes('LEGAL') ||
    est.includes('CUMPL') ||
    Boolean(o.fecha_legalizacion)
  );
}

function esCausalFalloONoExitosa(causalNorm) {
  if (!causalNorm || causalNorm === 'SIN CAUSAL') return false;
  return (
    causalNorm.includes('FALL') ||
    causalNorm.includes('NO EJECUT') ||
    causalNorm.includes('NO EFECT') ||
    causalNorm.includes('NO EXIT') ||
    causalNorm.includes('NO PROCED') ||
    causalNorm.includes('SIN EJEC') ||
    causalNorm.includes('RECHAZ') ||
    causalNorm.includes('ANULAD') ||
    causalNorm.includes('IMPOSIB') ||
    causalNorm.includes('INVALID') ||
    causalNorm.includes('ERROR') ||
    causalNorm.includes('AUSENT') ||
    (causalNorm.includes('CERRAD') && causalNorm.includes('NO'))
  );
}

function esCausalExitosa(causalNorm) {
  if (!causalNorm || causalNorm === 'SIN CAUSAL') return false;
  return (
    causalNorm.includes('EXITOS') ||
    causalNorm.includes('EFECTIV') ||
    causalNorm.includes('EJECUTAD') ||
    causalNorm.includes('CUMPLID') ||
    causalNorm.includes('CONFORME')
  );
}

function esOrdenExitosa(o) {
  if (!esOrdenCerrada(o)) return false;
  const causal = obtenerCausalLimpia(o);
  if (esCausalFalloONoExitosa(causal)) return false;
  if (esCausalExitosa(causal)) return true;
  const est = normalizarTexto(o.estado_orden);
  return (
    est.includes('CERRAD') ||
    est.includes('EJECUT') ||
    est.includes('LEGAL') ||
    Boolean(o.fecha_legalizacion)
  );
}

function clasificarTipo(o) {
  const folio = normalizarTexto(o.actividad_folio);
  const desc = normalizarTexto(o.actividad_desc);

  if (folio.includes('RECONEX') || desc.includes('RECONEX')) return 'RECONEXION';
  if (folio.includes('SUSPEN') || desc.includes('SUSPEN') || desc.includes('SEGUIM')) {
    return 'SUSPENSION';
  }
  return 'OTRA';
}

function obtenerEtiquetaResponsable(o, agruparPor) {
  if (agruparPor === 'NOMBRE_TECNICO') {
    const persona = String(
      o.nombre_tecnico || o.usuario_legaliza || o.desunidad || 'SIN TECNICO'
    ).trim();
    return normalizarTexto(persona) || 'SIN TECNICO';
  }
  const cuad = String(o.desunidad || o.nombre_tecnico || 'SIN DESUNIDAD').trim();
  return normalizarTexto(cuad) || 'SIN DESUNIDAD';
}

function obtenerClaveResponsable(o, agruparPor) {
  const etiqueta = obtenerEtiquetaResponsable(o, agruparPor);
  if (agruparPor === 'NOMBRE_TECNICO') {
    return etiqueta;
  }
  return limpiarPrefijoCuadrilla(etiqueta) || etiqueta;
}

function normalizarProducto(o) {
  if (o?.producto === null || o?.producto === undefined) return '';
  return String(o.producto).trim();
}

function formatearPct(num) {
  if (!Number.isFinite(num)) return '0.0%';
  return `${Math.max(0, Math.min(100, num)).toFixed(1)}%`;
}

function perteneceAContratoComercial(o, contratoActivo) {
  if (!contratoActivo) return true;
  if (o?.contrato_id && contratoActivo.id) {
    return String(o.contrato_id) === String(contratoActivo.id);
  }
  const ref = extraerFechaISO(o?.fecha_asignacion);
  if (!ref) return false;
  const ini = String(contratoActivo.fecha_inicio || '').slice(0, 10);
  const fin = String(contratoActivo.fecha_fin || '').slice(0, 10);
  if (ini && ref < ini) return false;
  if (fin && ref > fin) return false;
  return true;
}

export default function DashboardEfectividad({
  ordenes = [],
  zonaActiva,
  contratoActivo = null
}) {
  const [registrosZona, setRegistrosZona] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  const [agruparPor, setAgruparPor] = useState('DESUNIDAD');
  const [filtroResponsable, setFiltroResponsable] = useState('TODOS');
  const [filtroTipo, setFiltroTipo] = useState('TODOS');
  const [filtroCausal, setFiltroCausal] = useState('TODAS');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  async function cargarTodosLosRegistros() {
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
      let desdeIdx = 0;
      let seguir = true;

      while (seguir) {
        const { data, error } = await supabase
          .from('ordenes_operativas')
          .select(
            'order_id, zona_id, contrato_id, producto, desunidad, nombre_tecnico, usuario_legaliza, actividad_folio, actividad_desc, estado_orden, estado_causal, fecha_asignacion, fecha_legalizacion, final_ejecucion, fecha_cambio_estado'
          )
          .eq('zona_id', zonaId)
          .order('order_id', { ascending: true })
          .range(desdeIdx, desdeIdx + tamPagina - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          acumulado.push(...data);
          desdeIdx += tamPagina;
          if (data.length < tamPagina) seguir = false;
        } else {
          seguir = false;
        }
      }

      setRegistrosZona(acumulado);
    } catch (err) {
      console.error('Error cargando datos en DashboardEfectividad:', err);
      setErrorCarga(err.message || 'Error al consultar órdenes en Supabase');
      setRegistrosZona(ordenes);
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    setDesde('');
    setHasta('');
    setFiltroResponsable('TODOS');
    setFiltroCausal('TODAS');
    cargarTodosLosRegistros();
  }, [zonaActiva?.zona_id, zonaActiva?.id, contratoActivo?.id]);

  const fuenteCompleta = useMemo(() => {
    const base = registrosZona.length > 0 ? registrosZona : ordenes;
    const conAsignacion = base.filter((o) => Boolean(extraerFechaISO(o?.fecha_asignacion)));
    if (!contratoActivo) return conAsignacion;
    return conAsignacion.filter((o) => perteneceAContratoComercial(o, contratoActivo));
  }, [registrosZona, ordenes, contratoActivo]);

  const totalAnuladasZona = useMemo(
    () => fuenteCompleta.filter((o) => esOrdenAnulada(o)).length,
    [fuenteCompleta]
  );

  const ordenesBaseRango = useMemo(() => {
    return fuenteCompleta.filter((o) => {
      if (esOrdenAnulada(o)) return false;
      const fAsig = extraerFechaISO(o.fecha_asignacion);
      if (!fAsig) return false;
      if (desde && fAsig < desde) return false;
      if (hasta && fAsig > hasta) return false;
      return true;
    });
  }, [fuenteCompleta, desde, hasta]);

  const opcionesResponsables = useMemo(() => {
    const mapa = new Map();
    for (const o of ordenesBaseRango) {
      const clave = obtenerClaveResponsable(o, agruparPor);
      const etiq = obtenerEtiquetaResponsable(o, agruparPor);
      if (!mapa.has(clave)) mapa.set(clave, etiq);
      else if (etiq.length > mapa.get(clave).length) mapa.set(clave, etiq);
    }
    return Array.from(mapa.entries())
      .map(([clave, etiqueta]) => ({ clave, etiqueta }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
  }, [ordenesBaseRango, agruparPor]);

  const opcionesCausales = useMemo(() => {
    const set = new Set();
    for (const o of ordenesBaseRango) {
      set.add(obtenerCausalLimpia(o));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [ordenesBaseRango]);

  useEffect(() => {
    setFiltroResponsable('TODOS');
  }, [agruparPor]);

  const ordenesFiltradas = useMemo(() => {
    return ordenesBaseRango.filter((o) => {
      const tipo = clasificarTipo(o);
      if (filtroTipo !== 'TODOS' && tipo !== filtroTipo) return false;

      if (filtroResponsable !== 'TODOS') {
        const clave = obtenerClaveResponsable(o, agruparPor);
        if (clave !== filtroResponsable) return false;
      }

      if (filtroCausal !== 'TODAS') {
        if (obtenerCausalLimpia(o) !== filtroCausal) return false;
      }

      return true;
    });
  }, [ordenesBaseRango, filtroTipo, filtroResponsable, filtroCausal, agruparPor]);

  const {
    filasGrilla,
    resumenGeneral,
    desgloseActividad,
    tablaCausales,
    alertasAnomalias
  } = useMemo(() => {
    const reconexionesPorProducto = new Map();
    for (const o of fuenteCompleta) {
      if (esOrdenAnulada(o)) continue;
      if (clasificarTipo(o) === 'RECONEXION') {
        const prod = normalizarProducto(o);
        if (!prod) continue;
        if (!reconexionesPorProducto.has(prod)) {
          reconexionesPorProducto.set(prod, []);
        }
        reconexionesPorProducto.get(prod).push(o);
      }
    }

    for (const lista of reconexionesPorProducto.values()) {
      lista.sort((a, b) => obtenerTimestamp(a) - obtenerTimestamp(b));
    }

    const mapaResponsables = new Map();
    const mapaCausales = new Map();
    const reconexionesYaVinculadas = new Set();

    const actStats = {
      SUSPENSION: { asignadas: 0, cerradas: 0, pendientes: 0, exitosas: 0, noExitosas: 0 },
      RECONEXION: { asignadas: 0, cerradas: 0, pendientes: 0, exitosas: 0, noExitosas: 0 }
    };

    for (const o of ordenesFiltradas) {
      const tipo = clasificarTipo(o);
      const cerrada = esOrdenCerrada(o);
      const exitosa = cerrada && esOrdenExitosa(o);
      const noExitosa = cerrada && !exitosa;
      const pendiente = !cerrada;
      const causal = obtenerCausalLimpia(o);

      const claveResp = obtenerClaveResponsable(o, agruparPor);
      const etiquetaResp = obtenerEtiquetaResponsable(o, agruparPor);

      if (!mapaResponsables.has(claveResp)) {
        mapaResponsables.set(claveResp, {
          clave: claveResp,
          responsable: etiquetaResp,
          totalActividades: 0,
          cerradas: 0,
          pendientes: 0,
          exitosas: 0,
          noExitosas: 0,
          fallos: 0,
          suspensionesAsignadas: 0,
          reconexionesAsignadas: 0,
          suspensionesEfectivas: 0,
          reconexionesEfectivas: 0,
          reconGeneradasPorSuspAsignadas: 0,
          causalesMap: new Map()
        });
      }

      const fila = mapaResponsables.get(claveResp);
      if (etiquetaResp.length > fila.responsable.length) {
        fila.responsable = etiquetaResp;
      }

      fila.totalActividades += 1;
      if (cerrada) fila.cerradas += 1;
      if (pendiente) fila.pendientes += 1;
      if (exitosa) fila.exitosas += 1;
      if (noExitosa) fila.noExitosas += 1;
      if (cerrada && causal.includes('FALL')) fila.fallos += 1;

      if (causal !== 'SIN CAUSAL') {
        fila.causalesMap.set(causal, (fila.causalesMap.get(causal) || 0) + 1);
      }

      if (tipo === 'SUSPENSION' || tipo === 'RECONEXION') {
        const bucket = actStats[tipo];
        bucket.asignadas += 1;
        if (cerrada) {
          bucket.cerradas += 1;
          if (exitosa) bucket.exitosas += 1;
          else bucket.noExitosas += 1;
        } else {
          bucket.pendientes += 1;
        }
      }

      if (tipo === 'SUSPENSION') {
        fila.suspensionesAsignadas += 1;
        if (exitosa) fila.suspensionesEfectivas += 1;
      } else if (tipo === 'RECONEXION') {
        fila.reconexionesAsignadas += 1;
        if (exitosa) fila.reconexionesEfectivas += 1;
      }

      if (causal !== 'SIN CAUSAL' || cerrada) {
        if (!mapaCausales.has(causal)) {
          mapaCausales.set(causal, {
            causal,
            total: 0,
            exitosas: 0,
            noExitosas: 0,
            fallos: 0,
            responsables: new Map()
          });
        }
        const cRow = mapaCausales.get(causal);
        cRow.total += 1;
        if (exitosa) cRow.exitosas += 1;
        if (noExitosa) cRow.noExitosas += 1;
        if (causal.includes('FALL')) cRow.fallos += 1;
        cRow.responsables.set(etiquetaResp, (cRow.responsables.get(etiquetaResp) || 0) + 1);
      }
    }

    let totalReconGeneradasGeneral = 0;

    for (const o of ordenesFiltradas) {
      if (clasificarTipo(o) !== 'SUSPENSION' || !esOrdenExitosa(o)) continue;

      const claveResp = obtenerClaveResponsable(o, agruparPor);
      const prod = normalizarProducto(o);
      if (!prod) continue;

      const tSusp = obtenerTimestamp(o);
      const candidatas = reconexionesPorProducto.get(prod) || [];

      const recGenerada = candidatas.find((rec) => {
        if (!esOrdenExitosa(rec)) return false;
        const keyRec = rec.order_id ?? `${prod}_${obtenerTimestamp(rec)}`;
        if (reconexionesYaVinculadas.has(keyRec)) return false;
        const tRec = obtenerTimestamp(rec);
        return tSusp === 0 || tRec === 0 || tRec >= tSusp;
      });

      if (recGenerada) {
        const keyRec = recGenerada.order_id ?? `${prod}_${obtenerTimestamp(recGenerada)}`;
        reconexionesYaVinculadas.add(keyRec);
        totalReconGeneradasGeneral += 1;

        const fila = mapaResponsables.get(claveResp);
        if (fila) {
          fila.reconGeneradasPorSuspAsignadas += 1;
        }
      }
    }

    const filas = Array.from(mapaResponsables.values()).map((f) => {
      const pctCumplimiento =
        f.totalActividades > 0 ? Math.min(100, (f.exitosas / f.totalActividades) * 100) : 0;

      const pctEfectividad =
        f.suspensionesEfectivas > 0
          ? Math.min(100, (f.reconGeneradasPorSuspAsignadas / f.suspensionesEfectivas) * 100)
          : 0;

      let topCausal = '-';
      let maxCausalCnt = 0;
      for (const [cName, cnt] of f.causalesMap.entries()) {
        if (cnt > maxCausalCnt) {
          maxCausalCnt = cnt;
          topCausal = `${cName} (${cnt})`;
        }
      }

      const anomalia =
        f.suspensionesEfectivas >= 5 &&
        pctEfectividad < 35 &&
        (f.noExitosas >= 3 || f.fallos >= 2);

      return {
        ...f,
        pctCumplimiento,
        pctEfectividad,
        topCausal,
        anomalia
      };
    });

    filas.sort((a, b) => b.totalActividades - a.totalActividades);

    const totActividades = filas.reduce((acc, r) => acc + r.totalActividades, 0);
    const totCerradas = filas.reduce((acc, r) => acc + r.cerradas, 0);
    const totPendientes = filas.reduce((acc, r) => acc + r.pendientes, 0);
    const totExitosas = filas.reduce((acc, r) => acc + r.exitosas, 0);
    const totNoExitosas = filas.reduce((acc, r) => acc + r.noExitosas, 0);
    const totFallos = filas.reduce((acc, r) => acc + r.fallos, 0);
    const totSuspAsig = filas.reduce((acc, r) => acc + r.suspensionesAsignadas, 0);
    const totReconAsig = filas.reduce((acc, r) => acc + r.reconexionesAsignadas, 0);
    const totSuspEfec = filas.reduce((acc, r) => acc + r.suspensionesEfectivas, 0);
    const totReconEfec = filas.reduce((acc, r) => acc + r.reconexionesEfectivas, 0);

    const pctCumplimientoGeneral =
      totActividades > 0 ? Math.min(100, (totExitosas / totActividades) * 100) : 0;

    const pctEfectividadGeneral =
      totSuspEfec > 0 ? Math.min(100, (totalReconGeneradasGeneral / totSuspEfec) * 100) : 0;

    const causalesOrdenadas = Array.from(mapaCausales.values())
      .map((c) => {
        const topRespEntry = Array.from(c.responsables.entries()).sort((a, b) => b[1] - a[1])[0];
        return {
          ...c,
          pctSobreTotal: totActividades > 0 ? (c.total / totActividades) * 100 : 0,
          principalResponsable: topRespEntry ? `${topRespEntry[0]} (${topRespEntry[1]})` : '-'
        };
      })
      .sort((a, b) => b.total - a.total);

    const alertas = filas.filter((f) => f.anomalia);

    return {
      filasGrilla: filas,
      resumenGeneral: {
        totActividades,
        totCerradas,
        totPendientes,
        totExitosas,
        totNoExitosas,
        totFallos,
        totSuspAsig,
        totReconAsig,
        totSuspEfec,
        totReconEfec,
        totalReconGeneradasGeneral,
        pctCumplimientoGeneral,
        pctEfectividadGeneral
      },
      desgloseActividad: actStats,
      tablaCausales: causalesOrdenadas,
      alertasAnomalias: alertas
    };
  }, [fuenteCompleta, ordenesFiltradas, agruparPor]);

  const lider = filasGrilla[0];
  const topGrafico = filasGrilla.slice(0, 10);
  const maxBarraGrafico = Math.max(1, ...topGrafico.map((r) => r.totalActividades));
  const esTecnico = agruparPor === 'NOMBRE_TECNICO';
  const etiquetaSingular = esTecnico ? 'Nombre Técnico' : 'Desunidad';
  const etiquetaPlural = esTecnico ? 'Nombres Técnicos' : 'Desunidades';

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white">
              Dashboard de Efectividad y Cumplimiento Operativo — {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-slate-400">
              {cargando
                ? 'Consultando todos los registros paginados de la zona...'
                : `Contrato comercial: ${
                    contratoActivo
                      ? `${contratoActivo.numero_contrato} (${String(contratoActivo.fecha_inicio).slice(0, 10)} a ${String(contratoActivo.fecha_fin).slice(0, 10)})`
                      : 'Todos'
                  } • Control estricto por fecha_asignacion • Órdenes en contrato: ${fuenteCompleta.length} • Excluidas: ${totalAnuladasZona} anuladas • Filtradas: ${ordenesFiltradas.length}`}
            </p>
            {errorCarga && <p className="text-rose-400 mt-1">{errorCarga}</p>}
          </div>

          <button
            type="button"
            onClick={cargarTodosLosRegistros}
            disabled={cargando}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-medium px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} /> Actualizar
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-slate-400 mb-1">Agrupar por</label>
            <select
              value={agruparPor}
              onChange={(e) => setAgruparPor(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="DESUNIDAD">Desunidad</option>
              <option value="NOMBRE_TECNICO">Nombre Técnico</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">{etiquetaSingular}</label>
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
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="TODOS">Todas</option>
              <option value="SUSPENSION">Suspensiones + Seguimientos</option>
              <option value="RECONEXION">Reconexiones</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Causal</label>
            <select
              value={filtroCausal}
              onChange={(e) => setFiltroCausal(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="TODAS">Todas las causales</option>
              {opcionesCausales.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Asignación desde</label>
            <input
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Asignación hasta</label>
            <input
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Asignadas / Cerradas / Pendientes</span>
            <Clock size={16} className="text-amber-400" />
          </div>
          <p className="text-xl font-bold text-white mt-1">
            {resumenGeneral.totActividades}{' '}
            <span className="text-xs font-normal text-slate-400">asig.</span> •{' '}
            <span className="text-blue-400">{resumenGeneral.totCerradas}</span>{' '}
            <span className="text-xs font-normal text-slate-400">cerr.</span> •{' '}
            <span className="text-amber-400">{resumenGeneral.totPendientes}</span>{' '}
            <span className="text-xs font-normal text-slate-400">pend.</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Cerradas: {resumenGeneral.totExitosas} exitosas • {resumenGeneral.totNoExitosas} no exitosas/fallos ({resumenGeneral.totFallos} fallos)
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>% Cumplimiento (Exitosas / Asig.)</span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-emerald-400">
            {formatearPct(resumenGeneral.pctCumplimientoGeneral)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {resumenGeneral.totExitosas} exitosas de {resumenGeneral.totActividades} asignadas
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>% Efectividad (Recon. / Susp. Efect.)</span>
            <Zap size={16} className="text-purple-400" />
          </div>
          <p className="text-2xl font-bold text-purple-400">
            {formatearPct(resumenGeneral.pctEfectividadGeneral)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {resumenGeneral.totalReconGeneradasGeneral} recon. generadas / {resumenGeneral.totSuspEfec} susp. efectivas
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Mayor Volumen Asignado</span>
            <Award size={16} className="text-amber-400" />
          </div>
          <p className="text-sm font-bold text-white truncate">
            {lider ? lider.responsable : 'Sin registros'}
          </p>
          <p className="text-lg font-bold text-amber-400 mt-1">
            {lider
              ? `${lider.totalActividades} act. (${formatearPct(lider.pctEfectividad)} efec.)`
              : '0 act.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="font-bold text-white flex items-center gap-1.5">
              <Scissors size={15} className="text-blue-400" /> Suspensiones + Seguimientos
            </span>
            <span className="font-mono text-blue-300 font-bold">
              {desgloseActividad.SUSPENSION.asignadas} asignadas
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center bg-slate-950/60 p-2.5 rounded-lg border border-slate-800/70">
            <div>
              <span className="block text-slate-400 text-[10px]">Cerradas</span>
              <span className="font-mono font-bold text-blue-400">
                {desgloseActividad.SUSPENSION.cerradas}
              </span>
            </div>
            <div>
              <span className="block text-slate-400 text-[10px]">Pendientes</span>
              <span className="font-mono font-bold text-amber-400">
                {desgloseActividad.SUSPENSION.pendientes}
              </span>
            </div>
            <div>
              <span className="block text-slate-400 text-[10px]">Exitosas</span>
              <span className="font-mono font-bold text-emerald-400">
                {desgloseActividad.SUSPENSION.exitosas}
              </span>
            </div>
            <div>
              <span className="block text-slate-400 text-[10px]">No Exitosas</span>
              <span className="font-mono font-bold text-rose-400">
                {desgloseActividad.SUSPENSION.noExitosas}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="font-bold text-white flex items-center gap-1.5">
              <Zap size={15} className="text-purple-400" /> Reconexiones
            </span>
            <span className="font-mono text-purple-300 font-bold">
              {desgloseActividad.RECONEXION.asignadas} asignadas
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center bg-slate-950/60 p-2.5 rounded-lg border border-slate-800/70">
            <div>
              <span className="block text-slate-400 text-[10px]">Cerradas</span>
              <span className="font-mono font-bold text-blue-400">
                {desgloseActividad.RECONEXION.cerradas}
              </span>
            </div>
            <div>
              <span className="block text-slate-400 text-[10px]">Pendientes</span>
              <span className="font-mono font-bold text-amber-400">
                {desgloseActividad.RECONEXION.pendientes}
              </span>
            </div>
            <div>
              <span className="block text-slate-400 text-[10px]">Exitosas</span>
              <span className="font-mono font-bold text-emerald-400">
                {desgloseActividad.RECONEXION.exitosas}
              </span>
            </div>
            <div>
              <span className="block text-slate-400 text-[10px]">No Exitosas</span>
              <span className="font-mono font-bold text-rose-400">
                {desgloseActividad.RECONEXION.noExitosas}
              </span>
            </div>
          </div>
        </div>
      </div>

      {alertasAnomalias.length > 0 && (
        <div className="bg-amber-950/35 border border-amber-700/70 rounded-xl p-4 text-xs">
          <div className="font-bold text-amber-300 flex items-center gap-1.5 mb-2">
            <AlertTriangle size={15} /> Posibles situaciones anómalas detectadas (baja efectividad + no exitosas/fallos)
          </div>
          <div className="flex flex-wrap gap-2">
            {alertasAnomalias.map((a) => (
              <button
                key={a.clave}
                type="button"
                onClick={() => setFiltroResponsable(a.clave)}
                className="bg-slate-900/90 hover:bg-slate-800 border border-amber-700/50 rounded-lg px-3 py-1.5 text-left cursor-pointer"
              >
                <span className="font-bold text-white">{a.responsable}</span>:{' '}
                <span className="text-purple-300 font-mono">{formatearPct(a.pctEfectividad)}</span> efec. •{' '}
                <span className="text-rose-300 font-mono">{a.noExitosas}</span> no exitosas •{' '}
                <span className="text-amber-200">{a.topCausal}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h4 className="font-semibold text-sm text-white flex items-center gap-2">
            <BarChart3 size={16} className="text-emerald-400" />
            Gráfico de Cierre y Efectividad (Top {topGrafico.length} — {etiquetaPlural})
          </h4>
          <div className="flex items-center gap-4 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Exitosas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> No exitosas / Fallos
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Pendientes
            </span>
          </div>
        </div>

        {topGrafico.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">No hay datos para graficar.</p>
        ) : (
          <div className="space-y-2.5 text-xs">
            {topGrafico.map((row) => {
              const totalEscala = maxBarraGrafico;
              const wEx = Math.round((row.exitosas / totalEscala) * 100);
              const wNoEx = Math.round((row.noExitosas / totalEscala) * 100);
              const wPend = Math.round((row.pendientes / totalEscala) * 100);

              return (
                <div key={row.clave} className="grid grid-cols-12 items-center gap-2">
                  <div
                    className="col-span-4 sm:col-span-3 truncate font-semibold text-slate-200 cursor-pointer hover:text-blue-400"
                    onClick={() => setFiltroResponsable(row.clave)}
                    title={row.responsable}
                  >
                    {row.responsable}
                  </div>
                  <div className="col-span-6 sm:col-span-7 bg-slate-800 rounded-md h-4 overflow-hidden flex">
                    {wEx > 0 && (
                      <div
                        className="bg-emerald-500 h-full"
                        style={{ width: `${wEx}%` }}
                        title={`Exitosas: ${row.exitosas}`}
                      />
                    )}
                    {wNoEx > 0 && (
                      <div
                        className="bg-rose-500 h-full"
                        style={{ width: `${wNoEx}%` }}
                        title={`No exitosas: ${row.noExitosas}`}
                      />
                    )}
                    {wPend > 0 && (
                      <div
                        className="bg-amber-500 h-full"
                        style={{ width: `${wPend}%` }}
                        title={`Pendientes: ${row.pendientes}`}
                      />
                    )}
                  </div>
                  <div className="col-span-2 text-right font-mono text-[11px] text-slate-300">
                    {row.exitosas}/{row.totalActividades} •{' '}
                    <span className="text-purple-400">{formatearPct(row.pctEfectividad)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm flex items-center gap-2">
          <BarChart3 size={16} className="text-blue-400" />
          Detalle por {etiquetaSingular}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase">
              <tr>
                <th className="p-3">{etiquetaSingular}</th>
                <th className="p-3 text-right">Asignadas</th>
                <th className="p-3 text-right">Cerradas</th>
                <th className="p-3 text-right">Pendientes</th>
                <th className="p-3 text-right">Susp. Asig.</th>
                <th className="p-3 text-right">Recon. Asig.</th>
                <th className="p-3 text-right">Exitosas</th>
                <th className="p-3 text-right">No Exitosas / Fallos</th>
                <th className="p-3 text-right">% Cumplimiento</th>
                <th className="p-3 text-right">% Efectividad</th>
                <th className="p-3 w-40">Comparativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {cargando ? (
                <tr>
                  <td colSpan={11} className="p-6 text-center text-slate-400">
                    Cargando registros paginados desde Supabase...
                  </td>
                </tr>
              ) : filasGrilla.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-6 text-center text-slate-400">
                    No hay actividades para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filasGrilla.map((fila) => {
                  const anchoBarra = Math.min(100, Math.round(fila.pctCumplimiento));
                  return (
                    <tr
                      key={fila.clave}
                      className={`hover:bg-slate-800/40 ${fila.anomalia ? 'bg-amber-950/15' : ''}`}
                    >
                      <td className="p-3 font-semibold text-white whitespace-nowrap">
                        {fila.responsable}
                        {fila.anomalia && (
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-900/70 text-amber-300 border border-amber-700/60">
                            REVISAR
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-white">
                        {fila.totalActividades}
                      </td>
                      <td className="p-3 text-right font-mono text-blue-400">
                        {fila.cerradas}
                      </td>
                      <td className="p-3 text-right font-mono text-amber-400">
                        {fila.pendientes}
                      </td>
                      <td className="p-3 text-right font-mono text-blue-300">
                        {fila.suspensionesAsignadas}
                      </td>
                      <td className="p-3 text-right font-mono text-purple-300">
                        {fila.reconexionesAsignadas}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold text-emerald-400">
                        {fila.exitosas}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-400">
                        {fila.noExitosas}{' '}
                        <span className="text-[11px] text-slate-400">({fila.fallos} f.)</span>
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400">
                        {formatearPct(fila.pctCumplimiento)}
                      </td>
                      <td
                        className="p-3 text-right font-mono font-bold text-purple-400"
                        title={`${fila.reconGeneradasPorSuspAsignadas} reconexión(es) generada(s) de ${fila.suspensionesEfectivas} suspensión(es) efectiva(s) asignada(s)`}
                      >
                        {formatearPct(fila.pctEfectividad)}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-slate-800 rounded-full h-2.5 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-2.5 rounded-full"
                              style={{ width: `${anchoBarra}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-slate-300 whitespace-nowrap">
                            {fila.exitosas}/{fila.totalActividades}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filasGrilla.length > 0 && (
              <tfoot className="bg-slate-800/70 font-bold text-xs text-white">
                <tr>
                  <td className="p-3">TOTAL GENERAL</td>
                  <td className="p-3 text-right font-mono">{resumenGeneral.totActividades}</td>
                  <td className="p-3 text-right font-mono text-blue-400">
                    {resumenGeneral.totCerradas}
                  </td>
                  <td className="p-3 text-right font-mono text-amber-400">
                    {resumenGeneral.totPendientes}
                  </td>
                  <td className="p-3 text-right font-mono text-blue-300">
                    {resumenGeneral.totSuspAsig}
                  </td>
                  <td className="p-3 text-right font-mono text-purple-300">
                    {resumenGeneral.totReconAsig}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-400">
                    {resumenGeneral.totExitosas}
                  </td>
                  <td className="p-3 text-right font-mono text-rose-400">
                    {resumenGeneral.totNoExitosas} ({resumenGeneral.totFallos} f.)
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-400">
                    {formatearPct(resumenGeneral.pctCumplimientoGeneral)}
                  </td>
                  <td className="p-3 text-right font-mono text-purple-400">
                    {formatearPct(resumenGeneral.pctEfectividadGeneral)}
                  </td>
                  <td className="p-3 font-mono text-slate-300">
                    {resumenGeneral.totExitosas}/{resumenGeneral.totActividades}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm flex items-center gap-2">
          <Filter size={16} className="text-amber-400" />
          Análisis de Causales y Posibles Situaciones Anómalas
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase">
              <tr>
                <th className="p-3">Causal</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">% del Total</th>
                <th className="p-3 text-right">Exitosas</th>
                <th className="p-3 text-right">No Exitosas</th>
                <th className="p-3 text-right">Fallos</th>
                <th className="p-3">Mayor Concentración</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {tablaCausales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-400">
                    No hay causales registradas para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                tablaCausales.map((c) => (
                  <tr
                    key={c.causal}
                    onClick={() =>
                      setFiltroCausal((prev) => (prev === c.causal ? 'TODAS' : c.causal))
                    }
                    className={`hover:bg-slate-800/40 cursor-pointer ${
                      filtroCausal === c.causal ? 'bg-blue-950/30' : ''
                    }`}
                  >
                    <td className="p-3 font-semibold text-white">{c.causal}</td>
                    <td className="p-3 text-right font-mono font-bold text-white">{c.total}</td>
                    <td className="p-3 text-right font-mono text-slate-300">
                      {c.pctSobreTotal.toFixed(1)}%
                    </td>
                    <td className="p-3 text-right font-mono text-emerald-400">{c.exitosas}</td>
                    <td className="p-3 text-right font-mono text-rose-400">{c.noExitosas}</td>
                    <td className="p-3 text-right font-mono text-amber-300">{c.fallos}</td>
                    <td className="p-3 text-slate-300">{c.principalResponsable}</td>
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

