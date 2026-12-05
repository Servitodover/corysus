import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { GitCompare, Search, FileSpreadsheet, CheckCircle2, Clock } from 'lucide-react';

function obtenerTimestamp(o) {
  const raw = o.fecha_legalizacion || o.fecha_cambio_estado || o.final_ejecucion || o.fecha_asignacion;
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

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function obtenerTecnico(o) {
  return (o.nombre_tecnico || o.usuario_legaliza || o.desunidad || 'SIN TÉCNICO').trim();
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

function clasificarActividad(o) {
  const folio = normalizarTexto(o.actividad_folio);
  const desc = normalizarTexto(o.actividad_desc);
  const clasif = normalizarTexto(o.actividad_clasificada);

  if (folio === 'RECONEXION' || folio.includes('RECONEX') || desc.includes('RECONEX') || clasif.includes('RECONEX')) {
    return 'RECONEXION';
  }
  if (folio === 'SUSPENSION' || folio.includes('SUSPEN') || desc.includes('SUSPEN') || clasif.includes('SUSPEN')) {
    return 'SUSPENSION';
  }
  return 'OTRA';
}

export default function ModuloCruceReconexiones({ ordenes = [], zonaActiva }) {
  const [busqueda, setBusqueda] = useState('');
  const [filtroCiclo, setFiltroCiclo] = useState('TODOS');
  const [filtroTecnicoSusp, setFiltroTecnicoSusp] = useState('TODOS');
  const [estadoReconexion, setEstadoReconexion] = useState('TODOS'); // 'TODOS' | 'CON_RECONEXION' | 'SIN_RECONEXION'

  const { paresSuspensionReconexion, conteoInsumos } = useMemo(() => {
    const suspensiones = [];
    const reconexiones = [];

    for (const o of ordenes) {
      const tipo = clasificarActividad(o);
      if (tipo === 'SUSPENSION') suspensiones.push(o);
      else if (tipo === 'RECONEXION') reconexiones.push(o);
    }

    reconexiones.sort((a, b) => obtenerTimestamp(a) - obtenerTimestamp(b));

    const usadasIds = new Set();

    const pares = suspensiones.map((susp) => {
      const tSusp = obtenerTimestamp(susp);
      const claveContrato = String(susp.contrato ?? '').trim();
      const claveProducto = String(susp.producto ?? '').trim();

      const reconEncontrada =
        reconexiones.find((rec) => {
          if (usadasIds.has(rec.order_id)) return false;
          const mismoContrato = claveContrato && String(rec.contrato ?? '').trim() === claveContrato;
          const mismoProducto = claveProducto && String(rec.producto ?? '').trim() === claveProducto;
          if (!mismoContrato && !mismoProducto) return false;

          const tRec = obtenerTimestamp(rec);
          return tRec >= tSusp;
        }) || null;

      if (reconEncontrada) {
        usadasIds.add(reconEncontrada.order_id);
      }

      const tRec = reconEncontrada ? obtenerTimestamp(reconEncontrada) : null;
      const diasTranscurridos =
        reconEncontrada && tSusp > 0 && tRec > 0
          ? Math.max(0, Math.round(((tRec - tSusp) / 86400000) * 10) / 10)
          : null;

      return {
        id: `${susp.order_id}_${reconEncontrada?.order_id || 'SIN'}`,
        ciclo: obtenerCiclo(susp),
        cicloEtiqueta: obtenerEtiquetaCiclo(susp),
        descripcionCiclo: susp.descripcion_ciclo || '',
        ordenSuspension: susp.order_id,
        contrato: susp.contrato,
        direccion: susp.direccion || susp.barrio || '-',
        cuadrillaSuspension: susp.desunidad || '-',
        tecnicoSuspension: obtenerTecnico(susp),
        estadoSuspension: susp.estado_orden || '-',
        fechaSuspension: susp.fecha_legalizacion || susp.fecha_asignacion || null,
        tieneReconexion: Boolean(reconEncontrada),
        ordenReconexion: reconEncontrada?.order_id || null,
        cuadrillaReconexion: reconEncontrada?.desunidad || '-',
        tecnicoReconexion: reconEncontrada ? obtenerTecnico(reconEncontrada) : '-',
        estadoReconexion: reconEncontrada?.estado_orden || 'Sin reconexión',
        fechaReconexion: reconEncontrada
          ? reconEncontrada.fecha_legalizacion || reconEncontrada.fecha_asignacion || null
          : null,
        diasTranscurridos
      };
    });

    pares.sort((a, b) => {
      const ta = a.fechaSuspension ? new Date(a.fechaSuspension).getTime() : 0;
      const tb = b.fechaSuspension ? new Date(b.fechaSuspension).getTime() : 0;
      return tb - ta;
    });

    return {
      paresSuspensionReconexion: pares,
      conteoInsumos: {
        totalOrdenesProp: ordenes.length,
        totalSuspensiones: suspensiones.length,
        totalReconexiones: reconexiones.length
      }
    };
  }, [ordenes]);

  const ciclosDisponibles = useMemo(() => {
    const mapa = new Map();
    for (const p of paresSuspensionReconexion) {
      if (!mapa.has(p.ciclo)) {
        mapa.set(p.ciclo, p.cicloEtiqueta);
      }
    }
    const ordenados = Array.from(mapa.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'es', { numeric: true })
    );
    return [['TODOS', 'TODOS'], ...ordenados];
  }, [paresSuspensionReconexion]);

  const tecnicosDisponibles = useMemo(() => {
    const set = new Set(paresSuspensionReconexion.map((p) => p.tecnicoSuspension).filter(Boolean));
    return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [paresSuspensionReconexion]);

  const filasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return paresSuspensionReconexion.filter((p) => {
      if (filtroCiclo !== 'TODOS' && p.ciclo !== filtroCiclo) return false;
      if (estadoReconexion === 'CON_RECONEXION' && !p.tieneReconexion) return false;
      if (estadoReconexion === 'SIN_RECONEXION' && p.tieneReconexion) return false;
      if (filtroTecnicoSusp !== 'TODOS' && p.tecnicoSuspension !== filtroTecnicoSusp) return false;

      if (q) {
        const match =
          String(p.ciclo || '').toLowerCase().includes(q) ||
          String(p.descripcionCiclo || '').toLowerCase().includes(q) ||
          String(p.ordenSuspension || '').toLowerCase().includes(q) ||
          String(p.ordenReconexion || '').toLowerCase().includes(q) ||
          String(p.contrato || '').toLowerCase().includes(q) ||
          String(p.tecnicoSuspension || '').toLowerCase().includes(q) ||
          String(p.tecnicoReconexion || '').toLowerCase().includes(q) ||
          String(p.direccion || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [paresSuspensionReconexion, busqueda, filtroCiclo, filtroTecnicoSusp, estadoReconexion]);

  const metricas = useMemo(() => {
    const totalSusp = filasFiltradas.length;
    const conRecon = filasFiltradas.filter((p) => p.tieneReconexion).length;
    const sinRecon = totalSusp - conRecon;
    return { totalSusp, conRecon, sinRecon };
  }, [filasFiltradas]);

  function exportarExcel() {
    const datos = filasFiltradas.map((f, i) => ({
      ITEM: i + 1,
      CICLO: f.ciclo ?? '',
      DESCRIPCION_CICLO: f.descripcionCiclo ?? '',
      CONTRATO: f.contrato ?? '',
      DIRECCION: f.direccion ?? '',
      ORDEN_SUSPENSION: f.ordenSuspension ?? '',
      TECNICO_SUSPENSION: f.tecnicoSuspension ?? '',
      CUADRILLA_SUSPENSION: f.cuadrillaSuspension ?? '',
      FECHA_SUSPENSION: formatearFecha(f.fechaSuspension),
      ESTADO_SUSPENSION: f.estadoSuspension ?? '',
      TIENE_RECONEXION: f.tieneReconexion ? 'SI' : 'NO',
      ORDEN_RECONEXION: f.ordenReconexion ?? '',
      TECNICO_RECONEXION: f.tieneReconexion ? f.tecnicoReconexion : '',
      CUADRILLA_RECONEXION: f.tieneReconexion ? f.cuadrillaReconexion : '',
      FECHA_RECONEXION: f.tieneReconexion ? formatearFecha(f.fechaReconexion) : '',
      ESTADO_RECONEXION: f.estadoReconexion ?? '',
      DIAS_ENTRE_SUSP_Y_RECON: f.diasTranscurridos ?? ''
    }));

    const ws = XLSX.utils.json_to_sheet(datos);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Susp_vs_Reconex');

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    const hoy = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `SUSPENSIONES_RECONEXIONES_${zonaSlug}_${hoy}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Suspensiones Analizadas</p>
          <p className="text-2xl font-bold text-white mt-1">{metricas.totalSusp}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Con Reconexión Vinculada</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{metricas.conRecon}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Sin Reconexión Registrada</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{metricas.sinRecon}</p>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white flex items-center gap-2">
              <GitCompare size={16} className="text-blue-400" />
              Comparativa Suspensión vs. Reconexión — {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-xs text-slate-400">
              Mostrando {filasFiltradas.length} registro(s) • Insumo recibido: {conteoInsumos.totalOrdenesProp} órdenes ({conteoInsumos.totalSuspensiones} suspensiones, {conteoInsumos.totalReconexiones} reconexiones)
            </p>
          </div>

          <button
            type="button"
            onClick={exportarExcel}
            disabled={filasFiltradas.length === 0}
            className="flex items-center gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <FileSpreadsheet size={14} /> Exportar Excel ({filasFiltradas.length})
          </button>
        </div>

        <div className="p-4 bg-slate-950/50 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Buscar ciclo, orden, contrato o técnico</label>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Ej. ciclo, contrato, orden, nombre..."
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
            <label className="block text-slate-400 mb-1">Técnico / Responsable Suspensión</label>
            <select
              value={filtroTecnicoSusp}
              onChange={(e) => setFiltroTecnicoSusp(e.target.value)}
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
                <th className="p-3">Ciclo</th>
                <th className="p-3">Contrato</th>
                <th className="p-3">Suspensión</th>
                <th className="p-3">Técnico Susp.</th>
                <th className="p-3">Fecha Susp.</th>
                <th className="p-3">Reconexión</th>
                <th className="p-3">Técnico Recon.</th>
                <th className="p-3">Fecha Recon.</th>
                <th className="p-3 text-right">Días</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filasFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-slate-400">
                    No hay registros que coincidan con el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                filasFiltradas.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono font-semibold text-indigo-300 whitespace-nowrap" title={f.descripcionCiclo || f.ciclo}>
                      {f.ciclo}
                    </td>
                    <td className="p-3 font-mono font-semibold text-slate-200">{f.contrato}</td>
                    <td className="p-3 font-mono text-blue-400 font-semibold">{f.ordenSuspension}</td>
                    <td className="p-3">{f.tecnicoSuspension}</td>
                    <td className="p-3 whitespace-nowrap">{formatearFecha(f.fechaSuspension)}</td>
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
                    <td className="p-3">{f.tieneReconexion ? f.tecnicoReconexion : '-'}</td>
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