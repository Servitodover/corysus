import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { GitCompare, Search, FileSpreadsheet, CheckCircle2, Clock } from 'lucide-react';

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

  if (
    folio === 'RECONEXION' ||
    folio.includes('RECONEX') ||
    desc.includes('RECONEX') ||
    clasif.includes('RECONEX')
  ) {
    return 'RECONEXION';
  }
  if (desc.includes('SEGUIMIENTO') || folio.includes('SEGUIMIENTO')) {
    return 'SEGUIMIENTO';
  }
  if (
    folio === 'SUSPENSION' ||
    folio.includes('SUSPEN') ||
    desc.includes('SUSPEN') ||
    clasif.includes('SUSPEN')
  ) {
    return 'SUSPENSION';
  }
  return 'OTRA';
}

function coincidePorProductoOContrato(orig, rec) {
  const prodOrig = String(orig.producto ?? '').trim();
  const prodRec = String(rec.producto ?? '').trim();

  if (prodOrig && prodRec) {
    return prodOrig === prodRec;
  }

  const contOrig = String(orig.contrato ?? '').trim();
  const contRec = String(rec.contrato ?? '').trim();
  return Boolean(contOrig && contRec && contOrig === contRec);
}

export default function ModuloCruceReconexiones({ ordenes = [], zonaActiva }) {
  const [busqueda, setBusqueda] = useState('');
  const [filtroCiclo, setFiltroCiclo] = useState('TODOS');
  const [filtroTipoOrigen, setFiltroTipoOrigen] = useState('TODOS'); // 'TODOS' | 'SUSPENSION' | 'SEGUIMIENTO'
  const [filtroTecnicoOrigen, setFiltroTecnicoOrigen] = useState('TODOS');
  const [estadoReconexion, setEstadoReconexion] = useState('TODOS'); // 'TODOS' | 'CON_RECONEXION' | 'SIN_RECONEXION'

  const { paresOrigenReconexion, conteoInsumos } = useMemo(() => {
    const origenes = []; // Suspensiones + Seguimientos
    const reconexiones = [];
    let totalSusp = 0;
    let totalSeg = 0;

    for (const o of ordenes) {
      const tipo = clasificarActividad(o);
      if (tipo === 'SUSPENSION') {
        totalSusp += 1;
        origenes.push({ ...o, _tipoOrigen: 'SUSPENSION' });
      } else if (tipo === 'SEGUIMIENTO') {
        totalSeg += 1;
        origenes.push({ ...o, _tipoOrigen: 'SEGUIMIENTO' });
      } else if (tipo === 'RECONEXION') {
        reconexiones.push(o);
      }
    }

    reconexiones.sort((a, b) => obtenerTimestamp(a) - obtenerTimestamp(b));

    const usadasIds = new Set();

    const pares = origenes.map((orig) => {
      const tOrig = obtenerTimestamp(orig);

      const reconEncontrada =
        reconexiones.find((rec) => {
          if (usadasIds.has(rec.order_id)) return false;
          if (!coincidePorProductoOContrato(orig, rec)) return false;

          const tRec = obtenerTimestamp(rec);
          return tRec >= tOrig;
        }) || null;

      if (reconEncontrada) {
        usadasIds.add(reconEncontrada.order_id);
      }

      const tRec = reconEncontrada ? obtenerTimestamp(reconEncontrada) : null;
      const diasTranscurridos =
        reconEncontrada && tOrig > 0 && tRec > 0
          ? Math.max(0, Math.round(((tRec - tOrig) / 86400000) * 10) / 10)
          : null;

      return {
        id: `${orig.order_id}_${reconEncontrada?.order_id || 'SIN'}`,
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
        estadoOrigen: orig.estado_orden || '-',
        fechaOrigen: orig.fecha_legalizacion || orig.fecha_asignacion || null,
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
      const ta = a.fechaOrigen ? new Date(a.fechaOrigen).getTime() : 0;
      const tb = b.fechaOrigen ? new Date(b.fechaOrigen).getTime() : 0;
      return tb - ta;
    });

    return {
      paresOrigenReconexion: pares,
      conteoInsumos: {
        totalOrdenesProp: ordenes.length,
        totalSuspensiones: totalSusp,
        totalSeguimientos: totalSeg,
        totalReconexiones: reconexiones.length
      }
    };
  }, [ordenes]);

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

  const filasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return paresOrigenReconexion.filter((p) => {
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
  }, [
    paresOrigenReconexion,
    busqueda,
    filtroCiclo,
    filtroTipoOrigen,
    filtroTecnicoOrigen,
    estadoReconexion
  ]);

  const metricas = useMemo(() => {
    const totalAnalizadas = filasFiltradas.length;
    const conRecon = filasFiltradas.filter((p) => p.tieneReconexion).length;
    const seguimientosConRecon = filasFiltradas.filter(
      (p) => p.tipoOrigen === 'SEGUIMIENTO' && p.tieneReconexion
    ).length;
    const sinRecon = totalAnalizadas - conRecon;
    return { totalAnalizadas, conRecon, seguimientosConRecon, sinRecon };
  }, [filasFiltradas]);

  function exportarExcel() {
    const datos = filasFiltradas.map((f, i) => ({
      ITEM: i + 1,
      CICLO: f.ciclo ?? '',
      DESCRIPCION_CICLO: f.descripcionCiclo ?? '',
      TIPO_ORIGEN: f.tipoOrigen ?? '',
      ACTIVIDAD_ORIGEN: f.actividadOrigen ?? '',
      CONTRATO: f.contrato ?? '',
      PRODUCTO: f.producto ?? '',
      DIRECCION: f.direccion ?? '',
      ORDEN_ORIGEN: f.ordenOrigen ?? '',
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Suspensiones + Seguimientos</p>
          <p className="text-2xl font-bold text-white mt-1">{metricas.totalAnalizadas}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Con Reconexión Vinculada</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{metricas.conRecon}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Seguimientos c/ Reconexión</p>
          <p className="text-2xl font-bold text-cyan-400 mt-1">
            {metricas.seguimientosConRecon}
          </p>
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
              Comparativa Suspensión / Seguimiento vs. Reconexión (por Producto) —{' '}
              {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-xs text-slate-400">
              Mostrando {filasFiltradas.length} registro(s) • Insumo recibido:{' '}
              {conteoInsumos.totalOrdenesProp} órdenes ({conteoInsumos.totalSuspensiones}{' '}
              suspensiones, {conteoInsumos.totalSeguimientos} seguimientos,{' '}
              {conteoInsumos.totalReconexiones} reconexiones)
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
                <th className="p-3">Ciclo</th>
                <th className="p-3">Producto</th>
                <th className="p-3">Contrato</th>
                <th className="p-3">Tipo</th>
                <th className="p-3">Orden Origen</th>
                <th className="p-3">Técnico Origen</th>
                <th className="p-3">Fecha Origen</th>
                <th className="p-3">Reconexión</th>
                <th className="p-3">Técnico Recon.</th>
                <th className="p-3">Fecha Recon.</th>
                <th className="p-3 text-right">Días</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filasFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-6 text-center text-slate-400">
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