import { useMemo, useState } from 'react';
import { Award, CheckCircle2, Scissors, Zap, Calendar, BarChart3 } from 'lucide-react';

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

function esOrdenEfectiva(o) {
  if (o.fecha_legalizacion) return true;
  const est = normalizarTexto(o.estado_orden);
  return (
    est.includes('LEGAL') ||
    est.includes('EJECUT') ||
    est.includes('CERRAD') ||
    est.includes('CUMPL') ||
    est.includes('EFECT')
  );
}

function clasificarTipo(o) {
  const txt = `${o.actividad_folio || ''} ${o.actividad_desc || ''} ${o.acti_des || ''}`.toUpperCase();
  if (txt.includes('RECONEX')) return 'RECONEXION';
  if (txt.includes('SUSPEN')) return 'SUSPENSION';
  return 'OTRA';
}

function obtenerEtiquetaResponsable(o, agruparPor) {
  if (agruparPor === 'CUADRILLA') {
    const cuad = String(o.desunidad || o.nombre_tecnico || 'SIN CUADRILLA').trim();
    return normalizarTexto(cuad) || 'SIN CUADRILLA';
  }
  const persona = String(
    o.nombre_unidad || o.nombre_tecnico || o.usuario_legaliza || o.user_id || o.desunidad || 'SIN ASIGNAR'
  ).trim();
  return normalizarTexto(persona) || 'SIN ASIGNAR';
}

function obtenerClaveResponsable(o, agruparPor) {
  const etiqueta = obtenerEtiquetaResponsable(o, agruparPor);
  return limpiarPrefijoCuadrilla(etiqueta) || etiqueta;
}

function formatearPct(num) {
  if (!Number.isFinite(num)) return '0.0%';
  return `${num.toFixed(1)}%`;
}

export default function DashboardEfectividad({ ordenes = [], zonaActiva }) {
  const [agruparPor, setAgruparPor] = useState('CUADRILLA');
  const [agruparTiempo, setAgruparTiempo] = useState('MES');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const ordenesEnRango = useMemo(() => {
    return ordenes.filter((o) => {
      const iso = extraerFechaISO(o.fecha_asignacion || o.fecha_legalizacion);
      if (desde && (!iso || iso < desde)) return false;
      if (hasta && (!iso || iso > hasta)) return false;
      return true;
    });
  }, [ordenes, desde, hasta]);

  const { filasGrilla, resumenGeneral, serieTemporal } = useMemo(() => {
    const mapaResponsables = new Map();
    const mapaTiempo = new Map();

    const reconexionesEfectivasPorProducto = new Map();
    const todasReconexionesEfectivas = [];

    for (const o of ordenesEnRango) {
      if (clasificarTipo(o) === 'RECONEXION' && esOrdenEfectiva(o)) {
        todasReconexionesEfectivas.push(o);
        const prod = o.producto !== null && o.producto !== undefined ? String(o.producto).trim() : '';
        if (prod) {
          if (!reconexionesEfectivasPorProducto.has(prod)) {
            reconexionesEfectivasPorProducto.set(prod, []);
          }
          reconexionesEfectivasPorProducto.get(prod).push(o);
        }
      }
    }

    for (const lista of reconexionesEfectivasPorProducto.values()) {
      lista.sort((a, b) => obtenerTimestamp(a) - obtenerTimestamp(b));
    }

    const idsReconGeneradas = new Set();
    const reconGeneradasPorClave = new Map();

    for (const o of ordenesEnRango) {
      const tipo = clasificarTipo(o);
      const efectiva = esOrdenEfectiva(o);
      const claveResp = obtenerClaveResponsable(o, agruparPor);
      const etiquetaResp = obtenerEtiquetaResponsable(o, agruparPor);

      if (!mapaResponsables.has(claveResp)) {
        mapaResponsables.set(claveResp, {
          responsable: etiquetaResp,
          totalActividades: 0,
          suspensionesAsignadas: 0,
          reconexionesAsignadas: 0,
          suspensionesEfectivas: 0,
          reconexionesEfectivas: 0
        });
      }

      const fila = mapaResponsables.get(claveResp);
      if (etiquetaResp.length > fila.responsable.length) {
        fila.responsable = etiquetaResp;
      }

      fila.totalActividades += 1;

      if (tipo === 'SUSPENSION') {
        fila.suspensionesAsignadas += 1;
        if (efectiva) {
          fila.suspensionesEfectivas += 1;

          const prod = o.producto !== null && o.producto !== undefined ? String(o.producto).trim() : '';
          const tSusp = obtenerTimestamp(o);
          const candidatas = prod ? reconexionesEfectivasPorProducto.get(prod) || [] : [];
          const recVinculada = candidatas.find((rec) => {
            const tRec = obtenerTimestamp(rec);
            return tSusp === 0 || tRec === 0 || tRec >= tSusp;
          });

          if (recVinculada) {
            const keyRec = recVinculada.order_id ?? `${prod}_${obtenerTimestamp(recVinculada)}`;
            idsReconGeneradas.add(keyRec);
            reconGeneradasPorClave.set(
              claveResp,
              (reconGeneradasPorClave.get(claveResp) || 0) + 1
            );
          }
        }
      } else if (tipo === 'RECONEXION') {
        fila.reconexionesAsignadas += 1;
        if (efectiva) {
          fila.reconexionesEfectivas += 1;
        }
      }

      const iso = extraerFechaISO(o.fecha_asignacion || o.fecha_legalizacion);
      if (iso) {
        const periodo = agruparTiempo === 'MES' ? iso.slice(0, 7) : iso;
        if (!mapaTiempo.has(periodo)) {
          mapaTiempo.set(periodo, {
            periodo,
            asignadas: 0,
            suspEfectivas: 0,
            reconEfectivas: 0
          });
        }
        const rowT = mapaTiempo.get(periodo);
        rowT.asignadas += 1;
        if (efectiva && tipo === 'SUSPENSION') rowT.suspEfectivas += 1;
        if (efectiva && tipo === 'RECONEXION') rowT.reconEfectivas += 1;
      }
    }

    const filas = Array.from(mapaResponsables.entries()).map(([clave, f]) => {
      const reconGeneradas = reconGeneradasPorClave.get(clave) || 0;
      const baseReconexiones = reconGeneradas > 0 ? reconGeneradas : f.reconexionesEfectivas;
      const totalEfectivas = f.suspensionesEfectivas + f.reconexionesEfectivas;

      const pctCumplimiento =
        f.totalActividades > 0 ? (totalEfectivas / f.totalActividades) * 100 : 0;

      const pctEfectividad =
        f.suspensionesEfectivas > 0
          ? (baseReconexiones / f.suspensionesEfectivas) * 100
          : 0;

      return {
        ...f,
        reconGeneradas,
        totalEfectivas,
        pctCumplimiento,
        pctEfectividad
      };
    });

    filas.sort((a, b) => b.totalActividades - a.totalActividades);

    const totActividades = filas.reduce((acc, r) => acc + r.totalActividades, 0);
    const totSuspAsig = filas.reduce((acc, r) => acc + r.suspensionesAsignadas, 0);
    const totReconAsig = filas.reduce((acc, r) => acc + r.reconexionesAsignadas, 0);
    const totSuspEfec = filas.reduce((acc, r) => acc + r.suspensionesEfectivas, 0);
    const totReconEfec = filas.reduce((acc, r) => acc + r.reconexionesEfectivas, 0);
    const totEfectivas = totSuspEfec + totReconEfec;

    const reconGeneradasGeneral =
      idsReconGeneradas.size > 0 ? idsReconGeneradas.size : totReconEfec;

    const pctCumplimientoGeneral =
      totActividades > 0 ? (totEfectivas / totActividades) * 100 : 0;

    const pctEfectividadGeneral =
      totSuspEfec > 0 ? (reconGeneradasGeneral / totSuspEfec) * 100 : 0;

    const serie = Array.from(mapaTiempo.values())
      .map((s) => ({
        ...s,
        efectivas: s.suspEfectivas + s.reconEfectivas,
        pctEfectividad:
          s.suspEfectivas > 0 ? (s.reconEfectivas / s.suspEfectivas) * 100 : 0
      }))
      .sort((a, b) => a.periodo.localeCompare(b.periodo));

    return {
      filasGrilla: filas,
      resumenGeneral: {
        totActividades,
        totSuspAsig,
        totReconAsig,
        totSuspEfec,
        totReconEfec,
        reconGeneradasGeneral,
        totEfectivas,
        pctCumplimientoGeneral,
        pctEfectividadGeneral,
        totalReconEfectivasCatalogo: todasReconexionesEfectivas.length
      },
      serieTemporal: serie
    };
  }, [ordenesEnRango, agruparPor, agruparTiempo]);

  const lider = filasGrilla[0];

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4 text-xs">
        <div>
          <h3 className="font-bold text-sm text-white">
            Dashboard de Efectividad Operativa — {zonaActiva?.zona_nombre || ''}
          </h3>
          <p className="text-slate-400">
            Cumplimiento sobre actividades asignadas y efectividad según reconexiones generadas frente a suspensiones efectivas
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-slate-400 mb-1">Ver por</label>
            <select
              value={agruparPor}
              onChange={(e) => setAgruparPor(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="CUADRILLA">Cuadrilla</option>
              <option value="PERSONA">Persona / Operario</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Periodo</label>
            <select
              value={agruparTiempo}
              onChange={(e) => setAgruparTiempo(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="MES">Por Mes</option>
              <option value="DIA">Por Día</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Desde</label>
            <input
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Hasta</label>
            <input
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>% Efectividad General</span>
            <Zap size={16} className="text-purple-400" />
          </div>
          <p className="text-2xl font-bold text-purple-400">
            {formatearPct(resumenGeneral.pctEfectividadGeneral)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {resumenGeneral.reconGeneradasGeneral} recon. / {resumenGeneral.totSuspEfec} susp. efectivas
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>% Cumplimiento General</span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-emerald-400">
            {formatearPct(resumenGeneral.pctCumplimientoGeneral)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {resumenGeneral.totEfectivas} efectivas de {resumenGeneral.totActividades} asignadas
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Suspensiones vs. Reconexiones Efectivas</span>
            <Scissors size={16} className="text-blue-400" />
          </div>
          <p className="text-lg font-bold text-white mt-1">
            <span className="text-blue-400">{resumenGeneral.totSuspEfec}</span> susp. •{' '}
            <span className="text-cyan-400">{resumenGeneral.totReconEfec}</span> recon.
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Asig.: {resumenGeneral.totSuspAsig} susp. / {resumenGeneral.totReconAsig} recon.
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
            {lider ? `${lider.totalActividades} act. (${formatearPct(lider.pctEfectividad)} efec.)` : '0 act.'}
          </p>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm flex items-center gap-2">
          <BarChart3 size={16} className="text-blue-400" />
          Detalle de Cumplimiento y Efectividad por {agruparPor === 'CUADRILLA' ? 'Cuadrilla' : 'Operario'}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase">
              <tr>
                <th className="p-3">{agruparPor === 'CUADRILLA' ? 'Cuadrilla' : 'Operario'}</th>
                <th className="p-3 text-right">Total Actividades</th>
                <th className="p-3 text-right">Total Susp. Asig.</th>
                <th className="p-3 text-right">Total Recon. Asig.</th>
                <th className="p-3 text-right">Total Susp. Efect.</th>
                <th className="p-3 text-right">Total Recon. Efect.</th>
                <th className="p-3 text-right">% Cumplimiento</th>
                <th className="p-3 text-right">% Efectividad</th>
                <th className="p-3 w-48">Comparativo (Efec. / Asig.)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filasGrilla.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-slate-400">
                    No hay actividades para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filasGrilla.map((fila) => {
                  const anchoBarra = Math.min(100, Math.round(fila.pctCumplimiento));
                  return (
                    <tr key={fila.responsable} className="hover:bg-slate-800/40">
                      <td className="p-3 font-semibold text-white whitespace-nowrap">
                        {fila.responsable}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-white">
                        {fila.totalActividades}
                      </td>
                      <td className="p-3 text-right font-mono text-blue-300">
                        {fila.suspensionesAsignadas}
                      </td>
                      <td className="p-3 text-right font-mono text-purple-300">
                        {fila.reconexionesAsignadas}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold text-blue-400">
                        {fila.suspensionesEfectivas}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold text-cyan-400">
                        {fila.reconexionesEfectivas}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400">
                        {formatearPct(fila.pctCumplimiento)}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-purple-400">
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
                            {fila.totalEfectivas}/{fila.totalActividades}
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
                  <td className="p-3 text-right font-mono text-blue-300">
                    {resumenGeneral.totSuspAsig}
                  </td>
                  <td className="p-3 text-right font-mono text-purple-300">
                    {resumenGeneral.totReconAsig}
                  </td>
                  <td className="p-3 text-right font-mono text-blue-400">
                    {resumenGeneral.totSuspEfec}
                  </td>
                  <td className="p-3 text-right font-mono text-cyan-400">
                    {resumenGeneral.totReconEfec}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-400">
                    {formatearPct(resumenGeneral.pctCumplimientoGeneral)}
                  </td>
                  <td className="p-3 text-right font-mono text-purple-400">
                    {formatearPct(resumenGeneral.pctEfectividadGeneral)}
                  </td>
                  <td className="p-3 font-mono text-slate-300">
                    {resumenGeneral.totEfectivas}/{resumenGeneral.totActividades}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm flex items-center gap-2">
          <Calendar size={16} className="text-emerald-400" />
          Comparativo Acumulado {agruparTiempo === 'MES' ? 'por Mes' : 'por Día'}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase">
              <tr>
                <th className="p-3">{agruparTiempo === 'MES' ? 'Mes' : 'Fecha'}</th>
                <th className="p-3 text-right">Asignadas</th>
                <th className="p-3 text-right">Susp. Efectivas</th>
                <th className="p-3 text-right">Recon. Efectivas</th>
                <th className="p-3 text-right">Total Efectivas</th>
                <th className="p-3 text-right">% Efectividad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {serieTemporal.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    No hay datos temporales para mostrar.
                  </td>
                </tr>
              ) : (
                serieTemporal.map((p) => (
                  <tr key={p.periodo} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono font-semibold text-white">{p.periodo}</td>
                    <td className="p-3 text-right font-mono text-slate-200">{p.asignadas}</td>
                    <td className="p-3 text-right font-mono text-blue-400">{p.suspEfectivas}</td>
                    <td className="p-3 text-right font-mono text-cyan-400">{p.reconEfectivas}</td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-400">
                      {p.efectivas}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-purple-400">
                      {formatearPct(p.pctEfectividad)}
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
