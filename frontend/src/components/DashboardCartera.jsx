import { useEffect, useMemo, useState } from 'react';
import { Trophy, DollarSign, CreditCard, Layers, UserCheck, Users } from 'lucide-react';

const formatoCOP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
});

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

function esOrdenAnulada(o) {
  const est = normalizarTexto(o?.estado_orden);
  const causal = normalizarTexto(o?.estado_causal);
  return est.includes('ANULAD') || causal.includes('ANULAD');
}

function obtenerEtiquetaAgrupacion(o, agruparPor) {
  if (agruparPor === 'NOMBRE_TECNICO') {
    const tec = String(o.nombre_tecnico || '').trim();
    if (tec) return normalizarTexto(tec);
    const usr = String(o.usuario_legaliza || '').trim();
    if (usr) return normalizarTexto(usr);
    const cuad = String(o.desunidad || '').trim();
    return normalizarTexto(cuad) || 'SIN TECNICO';
  }
  const cuad = String(o.desunidad || '').trim();
  return normalizarTexto(cuad) || 'SIN DESUNIDAD';
}

function obtenerClaveAgrupacion(o, agruparPor) {
  const etiqueta = obtenerEtiquetaAgrupacion(o, agruparPor);
  if (agruparPor === 'NOMBRE_TECNICO') return etiqueta;
  return limpiarPrefijoCuadrilla(etiqueta) || etiqueta;
}

export default function DashboardCartera({ ordenes = [], zonaActiva }) {
  const [agruparPor, setAgruparPor] = useState('DESUNIDAD');
  const [filtroResponsable, setFiltroResponsable] = useState('TODOS');
  const [actividadSel, setActividadSel] = useState('TODAS');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  useEffect(() => {
    setFiltroResponsable('TODOS');
  }, [agruparPor]);

  const totalAnuladas = useMemo(
    () => ordenes.filter((o) => esOrdenAnulada(o)).length,
    [ordenes]
  );

  const ordenesActivas = useMemo(
    () => ordenes.filter((o) => !esOrdenAnulada(o)),
    [ordenes]
  );

  const actividades = useMemo(() => {
    const set = new Set(
      ordenesActivas.map((o) => (o.actividad_folio || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesActivas]);

  const opcionesResponsables = useMemo(() => {
    const mapa = new Map();
    for (const o of ordenesActivas) {
      const clave = obtenerClaveAgrupacion(o, agruparPor);
      const etiqueta = obtenerEtiquetaAgrupacion(o, agruparPor);
      if (!mapa.has(clave)) mapa.set(clave, etiqueta);
      else if (etiqueta.length > mapa.get(clave).length) mapa.set(clave, etiqueta);
    }
    return Array.from(mapa.entries())
      .map(([clave, etiqueta]) => ({ clave, etiqueta }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
  }, [ordenesActivas, agruparPor]);

  const rankingResponsables = useMemo(() => {
    const tDesde = desde ? new Date(`${desde}T00:00:00-05:00`).getTime() : null;
    const tHasta = hasta ? new Date(`${hasta}T23:59:59.999-05:00`).getTime() : null;

    const filtradas = ordenesActivas.filter((o) => {
      if (actividadSel !== 'TODAS' && (o.actividad_folio || '').trim() !== actividadSel) {
        return false;
      }
      if (filtroResponsable !== 'TODOS') {
        const clave = obtenerClaveAgrupacion(o, agruparPor);
        if (clave !== filtroResponsable) return false;
      }
      const refFecha = o.fecha_legalizacion || o.fecha_asignacion;
      const tRef = refFecha ? new Date(refFecha).getTime() : null;
      if (tDesde !== null && (tRef === null || tRef < tDesde)) return false;
      if (tHasta !== null && (tRef === null || tRef > tHasta)) return false;
      return true;
    });

    const porResponsable = new Map();

    for (const o of filtradas) {
      const clave = obtenerClaveAgrupacion(o, agruparPor);
      const nombre = obtenerEtiquetaAgrupacion(o, agruparPor);
      const referenciaSecundaria =
        agruparPor === 'NOMBRE_TECNICO'
          ? normalizarTexto(o.desunidad || '')
          : normalizarTexto(o.nombre_tecnico || '');

      const pago = Number(o.valor_pago) || 0;
      const financiado = Number(o.valor_financiado) || 0;
      const recuperado =
        o.cartera_recuperada !== undefined && o.cartera_recuperada !== null
          ? Number(o.cartera_recuperada) || 0
          : pago + financiado;

      if (!porResponsable.has(clave)) {
        porResponsable.set(clave, {
          clave,
          responsable: nombre,
          secundarios: new Set(),
          ordenes: 0,
          ordenesRecuperadas: 0,
          pagos: 0,
          financiado: 0,
          recuperado: 0
        });
      }

      const acc = porResponsable.get(clave);
      if (nombre.length > acc.responsable.length) {
        acc.responsable = nombre;
      }
      if (referenciaSecundaria) {
        acc.secundarios.add(referenciaSecundaria);
      }
      acc.ordenes += 1;
      if (recuperado > 0) acc.ordenesRecuperadas += 1;
      acc.pagos += pago;
      acc.financiado += financiado;
      acc.recuperado += recuperado;
    }

    return Array.from(porResponsable.values())
      .map((item) => ({
        ...item,
        detalleSecundario:
          item.secundarios.size > 0 ? Array.from(item.secundarios).join(', ') : '-'
      }))
      .sort((a, b) => b.recuperado - a.recuperado);
  }, [ordenesActivas, agruparPor, filtroResponsable, actividadSel, desde, hasta]);

  const totales = useMemo(() => {
    return rankingResponsables.reduce(
      (acc, item) => {
        acc.ordenes += item.ordenes;
        acc.ordenesRecuperadas += item.ordenesRecuperadas;
        acc.pagos += item.pagos;
        acc.financiado += item.financiado;
        acc.recuperado += item.recuperado;
        return acc;
      },
      { ordenes: 0, ordenesRecuperadas: 0, pagos: 0, financiado: 0, recuperado: 0 }
    );
  }, [rankingResponsables]);

  const maxRecuperado = useMemo(() => {
    return Math.max(1, ...rankingResponsables.map((r) => r.recuperado));
  }, [rankingResponsables]);

  const lider = rankingResponsables[0];
  const esTecnico = agruparPor === 'NOMBRE_TECNICO';
  const etiquetaSingular = esTecnico ? 'Nombre Técnico' : 'Desunidad';
  const etiquetaPlural = esTecnico ? 'Nombres Técnicos' : 'Desunidades';

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-white">
              Recuperación de Cartera por {etiquetaSingular} — {zonaActiva?.zona_nombre || ''}
            </h3>
            <p className="text-slate-400">
              Pagos + Financiaciones asociadas a las órdenes de la zona • Excluidas: {totalAnuladas} anuladas
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-800/80">
          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <UserCheck size={12} /> Agrupar por
            </label>
            <select
              value={agruparPor}
              onChange={(e) => setAgruparPor(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              <option value="DESUNIDAD">Desunidad (Cuadrilla)</option>
              <option value="NOMBRE_TECNICO">Nombre Técnico</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1 flex items-center gap-1">
              <Users size={12} /> {etiquetaSingular}
            </label>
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
              value={actividadSel}
              onChange={(e) => setActividadSel(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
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
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Hasta</label>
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
            <span>Total Cartera Recuperada</span>
            <DollarSign size={16} className="text-emerald-400" />
          </div>
          <p className="text-xl font-bold text-emerald-400">{formatoCOP.format(totales.recuperado)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Sobre {totales.ordenes} órdenes activas</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>{esTecnico ? 'Técnico Líder' : 'Desunidad Líder'}</span>
            <Trophy size={16} className="text-amber-400" />
          </div>
          <p className="text-sm font-bold text-white truncate">
            {lider ? lider.responsable : 'Sin datos'}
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

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 font-semibold text-sm">
          Ranking de {etiquetaPlural} por Cartera Recuperada
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/90 text-slate-300 uppercase">
              <tr>
                <th className="p-3 w-12">#</th>
                <th className="p-3">{etiquetaSingular}</th>
                <th className="p-3">{esTecnico ? 'Desunidad Asociada' : 'Técnico(s)'}</th>
                <th className="p-3 text-right">Órdenes</th>
                <th className="p-3 text-right">Con Recup.</th>
                <th className="p-3 text-right">Pagos</th>
                <th className="p-3 text-right">Financiación</th>
                <th className="p-3 text-right">Total Recuperado</th>
                <th className="p-3 w-44">Participación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rankingResponsables.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-slate-400">
                    No hay registros de cartera para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                rankingResponsables.map((fila, idx) => {
                  const pct = Math.round((fila.recuperado / maxRecuperado) * 100);
                  return (
                    <tr key={fila.clave} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-semibold text-white whitespace-nowrap">
                        {fila.responsable}
                      </td>
                      <td className="p-3 text-slate-400 max-w-xs truncate" title={fila.detalleSecundario}>
                        {fila.detalleSecundario}
                      </td>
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
            {rankingResponsables.length > 0 && (
              <tfoot className="bg-slate-800/70 font-bold text-xs text-white">
                <tr>
                  <td className="p-3" colSpan={3}>TOTAL GENERAL</td>
                  <td className="p-3 text-right font-mono">{totales.ordenes}</td>
                  <td className="p-3 text-right font-mono text-slate-300">
                    {totales.ordenesRecuperadas}
                  </td>
                  <td className="p-3 text-right font-mono text-blue-300">
                    {formatoCOP.format(totales.pagos)}
                  </td>
                  <td className="p-3 text-right font-mono text-purple-300">
                    {formatoCOP.format(totales.financiado)}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-400">
                    {formatoCOP.format(totales.recuperado)}
                  </td>
                  <td className="p-3 font-mono text-slate-300">vs máx.</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
