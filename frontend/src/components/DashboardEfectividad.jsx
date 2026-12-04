import { useMemo, useState } from 'react';
import { Users, Calendar, Award, CheckCircle2, Scissors, Zap } from 'lucide-react';

function extraerFechaISO(valor) {
  if (!valor) return '';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
}

function esOrdenEfectiva(o) {
  if (o.fecha_legalizacion) return true;
  const est = String(o.estado_orden || '').toUpperCase();
  return (
    est.includes('LEGAL') ||
    est.includes('EJECUT') ||
    est.includes('CERRAD') ||
    est.includes('CUMPL')
  );
}

function clasificarTipo(o) {
  const txt = `${o.actividad_folio || ''} ${o.acti_des || ''}`.toUpperCase();
  if (txt.includes('RECONEX')) return 'RECONEXION';
  if (txt.includes('SUSPEN')) return 'SUSPENSION';
  return 'OTRA';
}

function obtenerResponsable(o, agruparPor) {
  if (agruparPor === 'CUADRILLA') {
    return (o.desunidad || 'SIN CUADRILLA').trim();
  }
  const persona = (o.nombre_unidad || o.user_id || o.desunidad || 'SIN ASIGNAR').trim();
  return persona;
}

export default function DashboardEfectividad({ ordenes = [], zonaActiva }) {
  const [agruparPor, setAgruparPor] = useState('PERSONA'); // 'PERSONA' | 'CUADRILLA'
  const [agruparTiempo, setAgruparTiempo] = useState('MES'); // 'MES' | 'DIA'
  const [soloEfectivas, setSoloEfectivas] = useState(true);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const ordenesEnRango = useMemo(() => {
    return ordenes.filter((o) => {
      const iso = extraerFechaISO(o.fecha_legalizacion || o.fecha_asignacion);
      if (desde && (!iso || iso < desde)) return false;
      if (hasta && (!iso || iso > hasta)) return false;
      return true;
    });
  }, [ordenes, desde, hasta]);

  // Ranking por persona o cuadrilla (separando Suspensiones y Reconexiones)
  const ranking = useMemo(() => {
    const mapa = new Map();

    for (const o of ordenesEnRango) {
      const efectiva = esOrdenEfectiva(o);
      if (soloEfectivas && !efectiva) continue;

      const clave = obtenerResponsable(o, agruparPor);
      const cuadrillaRef = (o.desunidad || 'SIN CUADRILLA').trim();
      const tipo = clasificarTipo(o);

      if (!mapa.has(clave)) {
        mapa.set(clave, {
          nombre: clave,
          cuadrilla: cuadrillaRef,
          totalAsignadas: 0,
          efectivas: 0,
          suspensiones: 0,
          reconexiones: 0,
          otras: 0
        });
      }

      const item = mapa.get(clave);
      item.totalAsignadas += 1;
      if (efectiva) item.efectivas += 1;
      if (tipo === 'SUSPENSION') item.suspensiones += 1;
      else if (tipo === 'RECONEXION') item.reconexiones += 1;
      else item.otras += 1;
    }

    return Array.from(mapa.values())
      .map((r) => {
        const base = soloEfectivas ? r.efectivas : r.totalAsignadas;
        const pctEfectividad =
          r.totalAsignadas > 0 ? Math.round((r.efectivas / r.totalAsignadas) * 100) : 0;
        return { ...r, totalComparativo: base, pctEfectividad };
      })
      .sort((a, b) => b.totalComparativo - a.totalComparativo);
  }, [ordenesEnRango, agruparPor, soloEfectivas]);

  // Comparativo temporal por MES o por DÍA
  const serieTemporal = useMemo(() => {
    const mapa = new Map();

    for (const o of ordenesEnRango) {
      const efectiva = esOrdenEfectiva(o);
      if (soloEfectivas && !efectiva) continue;

      const iso = extraerFechaISO(o.fecha_legalizacion || o.fecha_asignacion);
      if (!iso) continue;

      const periodo = agruparTiempo === 'MES' ? iso.slice(0, 7) : iso; // YYYY-MM o YYYY-MM-DD
      const tipo = clasificarTipo(o);

      if (!mapa.has(periodo)) {
        mapa.set(periodo, {
          periodo,
          total: 0,
          suspensiones: 0,
          reconexiones: 0,
          otras: 0
        });
      }

      const row = mapa.get(periodo);
      row.total += 1;
      if (tipo === 'SUSPENSION') row.suspensiones += 1;
      else if (tipo === 'RECONEXION') row.reconexiones += 1;
      else row.otras += 1;
    }

    return Array.from(mapa.values()).sort((a, b) => a.periodo.localeCompare(b.periodo));
  }, [ordenesEnRango, agruparTiempo, soloEfectivas]);

  const resumenTotales = useMemo(() => {
    return ranking.reduce(
      (acc, item) => {
        acc.total += item.totalComparativo;
        acc.suspensiones += item.suspensiones;
        acc.reconexiones += item.reconexiones;
        return acc;
      },
      { total: 0, suspensiones: 0, reconexiones: 0 }
    );
  }, [ranking]);

  const maxValorRanking = useMemo(
    () => Math.max(1, ...ranking.map((r) => r.totalComparativo)),
    [ranking]
  );

  const maxValorPeriodo = useMemo(
    () => Math.max(1, ...serieTemporal.map((s) => s.total)),
    [serieTemporal]
  );

  const lider = ranking[0];

  return (
    <div className="space-y-6">
      {/* Barra de controles */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4 text-xs">
        <div>
          <h3 className="font-bold text-sm text-white">
            Dashboard de Efectividad Operativa — {zonaActiva?.zona_nombre || ''}
          </h3>
          <p className="text-slate-400">
            Comparativo de actividades efectivas, suspensiones vs. reconexiones y evolución por mes o día
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-slate-400 mb-1">Agrupar rendimiento por</label>
            <select
              value={agruparPor}
              onChange={(e) => setAgruparPor(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="PERSONA">Persona / Operario</option>
              <option value="CUADRILLA">Cuadrilla</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Comparativo temporal</label>
            <select
              value={agruparTiempo}
              onChange={(e) => setAgruparTiempo(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="MES">Por Mes</option>
              <option value="DIA">Por Día / Fecha</option>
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

          <label className="inline-flex items-center gap-2 text-slate-200 pb-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={soloEfectivas}
              onChange={(e) => setSoloEfectivas(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800"
            />
            Solo efectivas
          </label>
        </div>
      </div>

      {/* Tarjetas KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Mayor Rendimiento ({agruparPor === 'PERSONA' ? 'Persona' : 'Cuadrilla'})</span>
            <Award size={16} className="text-amber-400" />
          </div>
          <p className="text-sm font-bold text-white truncate">
            {lider ? lider.nombre : 'Sin registros'}
          </p>
          <p className="text-lg font-bold text-amber-400 mt-1">
            {lider ? `${lider.totalComparativo} act.` : '0 act.'}
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Total Actividades {soloEfectivas ? 'Efectivas' : 'Registradas'}</span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-emerald-400">{resumenTotales.total}</p>
          <p className="text-[11px] text-slate-400 mt-1">
            {ranking.length} {agruparPor === 'PERSONA' ? 'personas' : 'cuadrillas'} evaluadas
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Suspensiones</span>
            <Scissors size={16} className="text-blue-400" />
          </div>
          <p className="text-2xl font-bold text-blue-400">{resumenTotales.suspensiones}</p>
          <p className="text-[11px] text-slate-400 mt-1">Actividades de suspensión</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Reconexiones</span>
            <Zap size={16} className="text-purple-400" />
          </div>
          <p className="text-2xl font-bold text-purple-400">{resumenTotales.reconexiones}</p>
          <p className="text-[11px] text-slate-400 mt-1">Actividades de reconexión</p>
        </div>
      </div>

      {/* Ranking por Persona / Cuadrilla con desglose de Suspensiones y Reconexiones */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm flex items-center gap-2">
          <Users size={16} className="text-blue-400" />
          Ranking de Rendimiento por {agruparPor === 'PERSONA' ? 'Persona' : 'Cuadrilla'}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase">
              <tr>
                <th className="p-3 w-10">#</th>
                <th className="p-3">{agruparPor === 'PERSONA' ? 'Persona / Operario' : 'Cuadrilla'}</th>
                {agruparPor === 'PERSONA' && <th className="p-3">Cuadrilla</th>}
                <th className="p-3 text-right">Suspensiones</th>
                <th className="p-3 text-right">Reconexiones</th>
                <th className="p-3 text-right">Total {soloEfectivas ? 'Efectivas' : 'Act.'}</th>
                <th className="p-3 text-right">% Efect.</th>
                <th className="p-3 w-44">Comparativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {ranking.length === 0 ? (
                <tr>
                  <td colSpan={agruparPor === 'PERSONA' ? 8 : 7} className="p-6 text-center text-slate-400">
                    No hay actividades para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                ranking.map((fila, idx) => {
                  const ancho = Math.round((fila.totalComparativo / maxValorRanking) * 100);
                  return (
                    <tr key={fila.nombre} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-semibold text-white">{fila.nombre}</td>
                      {agruparPor === 'PERSONA' && (
                        <td className="p-3 text-slate-400">{fila.cuadrilla}</td>
                      )}
                      <td className="p-3 text-right font-mono text-blue-300">{fila.suspensiones}</td>
                      <td className="p-3 text-right font-mono text-purple-300">{fila.reconexiones}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400">
                        {fila.totalComparativo}
                      </td>
                      <td className="p-3 text-right font-mono text-slate-200">
                        {fila.pctEfectividad}%
                      </td>
                      <td className="p-3">
                        <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden">
                          <div
                            className="bg-blue-500 h-2.5 rounded-full"
                            style={{ width: `${ancho}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Resumen comparativo por Mes o por Día */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm flex items-center gap-2">
          <Calendar size={16} className="text-emerald-400" />
          Resumen Comparativo {agruparTiempo === 'MES' ? 'por Mes' : 'por Día / Fecha'}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase">
              <tr>
                <th className="p-3">{agruparTiempo === 'MES' ? 'Mes' : 'Fecha'}</th>
                <th className="p-3 text-right">Suspensiones</th>
                <th className="p-3 text-right">Reconexiones</th>
                <th className="p-3 text-right">Total Actividades</th>
                <th className="p-3 w-48">Volumen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {serieTemporal.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">
                    No hay datos temporales para mostrar.
                  </td>
                </tr>
              ) : (
                serieTemporal.map((p) => {
                  const pct = Math.round((p.total / maxValorPeriodo) * 100);
                  return (
                    <tr key={p.periodo} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono font-semibold text-white">{p.periodo}</td>
                      <td className="p-3 text-right font-mono text-blue-300">{p.suspensiones}</td>
                      <td className="p-3 text-right font-mono text-purple-300">{p.reconexiones}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400">
                        {p.total}
                      </td>
                      <td className="p-3">
                        <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden">
                          <div
                            className="bg-emerald-500 h-2.5 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}