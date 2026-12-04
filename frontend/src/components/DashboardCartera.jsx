import { useMemo, useState } from 'react';
import { Trophy, DollarSign, CreditCard, Layers } from 'lucide-react';

const formatoCOP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
});

export default function DashboardCartera({ ordenes = [], zonaActiva }) {
  const [actividadSel, setActividadSel] = useState('TODAS');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const actividades = useMemo(() => {
    const set = new Set(
      ordenes.map((o) => (o.actividad_folio || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  const rankingCuadrillas = useMemo(() => {
    const tDesde = desde ? new Date(`${desde}T00:00:00`).getTime() : null;
    const tHasta = hasta ? new Date(`${hasta}T23:59:59.999`).getTime() : null;

    const filtradas = ordenes.filter((o) => {
      if (actividadSel !== 'TODAS' && (o.actividad_folio || '').trim() !== actividadSel) {
        return false;
      }
      const refFecha = o.fecha_legalizacion || o.fecha_asignacion;
      const tRef = refFecha ? new Date(refFecha).getTime() : null;
      if (tDesde !== null && (tRef === null || tRef < tDesde)) return false;
      if (tHasta !== null && (tRef === null || tRef > tHasta)) return false;
      return true;
    });

    const porCuadrilla = new Map();

    for (const o of filtradas) {
      const nombre = (o.desunidad || 'SIN CUADRILLA').trim();
      const pago = Number(o.valor_pago) || 0;
      const financiado = Number(o.valor_financiado) || 0;
      const recuperado =
        o.cartera_recuperada !== undefined && o.cartera_recuperada !== null
          ? Number(o.cartera_recuperada) || 0
          : pago + financiado;

      if (!porCuadrilla.has(nombre)) {
        porCuadrilla.set(nombre, {
          cuadrilla: nombre,
          ordenes: 0,
          ordenesRecuperadas: 0,
          pagos: 0,
          financiado: 0,
          recuperado: 0
        });
      }

      const acc = porCuadrilla.get(nombre);
      acc.ordenes += 1;
      if (recuperado > 0) acc.ordenesRecuperadas += 1;
      acc.pagos += pago;
      acc.financiado += financiado;
      acc.recuperado += recuperado;
    }

    return Array.from(porCuadrilla.values()).sort((a, b) => b.recuperado - a.recuperado);
  }, [ordenes, actividadSel, desde, hasta]);

  const totales = useMemo(() => {
    return rankingCuadrillas.reduce(
      (acc, item) => {
        acc.ordenes += item.ordenes;
        acc.pagos += item.pagos;
        acc.financiado += item.financiado;
        acc.recuperado += item.recuperado;
        return acc;
      },
      { ordenes: 0, pagos: 0, financiado: 0, recuperado: 0 }
    );
  }, [rankingCuadrillas]);

  const maxRecuperado = useMemo(() => {
    return Math.max(1, ...rankingCuadrillas.map((r) => r.recuperado));
  }, [rankingCuadrillas]);

  const lider = rankingCuadrillas[0];

  return (
    <div className="space-y-6">
      {/* Filtros del Dashboard */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4 text-xs">
        <div>
          <h3 className="font-bold text-sm text-white">
            Recuperación de Cartera por Cuadrilla — {zonaActiva?.zona_nombre || ''}
          </h3>
          <p className="text-slate-400">
            Pagos + Financiaciones asociadas a las órdenes de la zona
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-slate-400 mb-1">Actividad</label>
            <select
              value={actividadSel}
              onChange={(e) => setActividadSel(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {actividades.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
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

      {/* Tarjetas KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Total Cartera Recuperada</span>
            <DollarSign size={16} className="text-emerald-400" />
          </div>
          <p className="text-xl font-bold text-emerald-400">{formatoCOP.format(totales.recuperado)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Sobre {totales.ordenes} órdenes</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Cuadrilla Líder</span>
            <Trophy size={16} className="text-amber-400" />
          </div>
          <p className="text-sm font-bold text-white truncate">
            {lider ? lider.cuadrilla : 'Sin datos'}
          </p>
          <p className="text-xs text-amber-400 font-semibold mt-1">
            {lider ? formatoCOP.format(lider.recuperado) : '$ 0'}
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Recuperado por Pagos</span>
            <CreditCard size={16} className="text-blue-400" />
          </div>
          <p className="text-xl font-bold text-blue-400">{formatoCOP.format(totales.pagos)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Recaudos registrados</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Recuperado por Financiación</span>
            <Layers size={16} className="text-purple-400" />
          </div>
          <p className="text-xl font-bold text-purple-400">
            {formatoCOP.format(totales.financiado)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Acuerdos / diferidos</p>
        </div>
      </div>

      {/* Ranking visual y tabla por cuadrilla */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm">
          Ranking de Cuadrillas por Cartera Recuperada
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/90 text-slate-300 uppercase">
              <tr>
                <th className="p-3 w-12">#</th>
                <th className="p-3">Cuadrilla</th>
                <th className="p-3 text-right">Órdenes</th>
                <th className="p-3 text-right">Con Recup.</th>
                <th className="p-3 text-right">Pagos</th>
                <th className="p-3 text-right">Financiación</th>
                <th className="p-3 text-right">Total Recuperado</th>
                <th className="p-3 w-48">Participación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rankingCuadrillas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-400">
                    No hay registros de cartera para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                rankingCuadrillas.map((fila, idx) => {
                  const pct = Math.round((fila.recuperado / maxRecuperado) * 100);
                  return (
                    <tr key={fila.cuadrilla} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-semibold text-white">{fila.cuadrilla}</td>
                      <td className="p-3 text-right font-mono">{fila.ordenes}</td>
                      <td className="p-3 text-right font-mono text-slate-300">
                        {fila.ordenesRecuperadas}
                      </td>
                      <td className="p-3 text-right font-mono text-blue-300">
                        {formatoCOP.format(fila.pagos)}
                      </td>
                      <td className="p-3 text-right font-mono text-purple-300">
                        {formatoCOP.format(fila.financiado)}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400">
                        {formatoCOP.format(fila.recuperado)}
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