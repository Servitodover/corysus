import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import * as XLSX from 'xlsx';
import {
  PackagePlus,
  ArrowRightLeft,
  FileSpreadsheet,
  Search,
  RefreshCw,
  Repeat
} from 'lucide-react';

export default function ModuloCustodiaElementos({
  zonaActiva,
  contratoActivo = null,
  alertasReconexion = [],
  onActualizarAlertas
}) {
  const [catalogo, setCatalogo] = useState([]);
  const [cuadrillas, setCuadrillas] = useState([]);
  const [contratosZona, setContratosZona] = useState([]);
  const [contratoVigente, setContratoVigente] = useState(contratoActivo);
  const [inventarioCustodia, setInventarioCustodia] = useState([]);
  const [cargando, setCargando] = useState(false);

  // Traspaso de cierre contractual (ej. fin de vigencia 2026 -> contrato 2027 / otro contratista)
  const [mostrarTraspaso, setMostrarTraspaso] = useState(false);
  const [contratoDestinoId, setContratoDestinoId] = useState('');
  const [actaTraspaso, setActaTraspaso] = useState('');
  const [observacionTraspaso, setObservacionTraspaso] = useState('');
  const [procesandoTraspaso, setProcesandoTraspaso] = useState(false);

  const [busquedaOrden, setBusquedaOrden] = useState('');
  const [ordenEncontrada, setOrdenEncontrada] = useState(null);
  const [form, setForm] = useState({
    numero_acta_retiro: '',
    cuadrilla_retira_id: '',
    codigo_contrato: '',
    direccion: '',
    elemento_id: '',
    cantidad: '1',
    unidad_medida: 'UND',
    fecha_retiro: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }),
    observacion_retiro: ''
  });

  useEffect(() => {
    setContratoVigente(contratoActivo || null);
  }, [contratoActivo]);

  useEffect(() => {
    if (!zonaActiva?.zona_id) return;
    cargarMaestros();
  }, [zonaActiva?.zona_id, contratoActivo?.id]);

  async function cargarMaestros() {
    setCargando(true);
    try {
      const [{ data: cat }, { data: cuad }, { data: conts }, { data: inv }] = await Promise.all([
        supabase.from('catalogo_elementos').select('*').eq('activo', true).order('nombre'),
        supabase
          .from('cuadrillas')
          .select('*')
          .eq('zona_id', zonaActiva.zona_id)
          .eq('activa', true)
          .order('nombre'),
        supabase
          .from('contratos')
          .select('*, empresas(razon_social, nombre_comercial)')
          .eq('zona_id', zonaActiva.zona_id)
          .order('fecha_fin', { ascending: false }),
        supabase
          .from('custodia_elementos')
          .select(
            '*, catalogo_elementos(nombre), cuadrillas!custodia_elementos_cuadrilla_retira_id_fkey(nombre)'
          )
          .eq('zona_id', zonaActiva.zona_id)
          .order('creado_en', { ascending: false })
          .limit(300)
      ]);

      const listaContratos = conts || [];
      const elegido =
        contratoActivo ||
        listaContratos.find((c) => c.activo) ||
        listaContratos[0] ||
        null;

      setCatalogo(cat || []);
      setCuadrillas(cuad || []);
      setContratosZona(listaContratos);
      setContratoVigente(elegido);
      setInventarioCustodia(inv || []);

      const siguienteDestino = listaContratos.find((c) => c.id !== elegido?.id);
      if (siguienteDestino) {
        setContratoDestinoId((prev) =>
          prev && prev !== elegido?.id ? prev : siguienteDestino.id
        );
      } else {
        setContratoDestinoId('');
      }

      if (cat?.length > 0) {
        setForm((f) => ({
          ...f,
          elemento_id: f.elemento_id || cat[0].id,
          unidad_medida: f.unidad_medida || cat[0].unidad_medida || 'UND'
        }));
      }
    } finally {
      setCargando(false);
    }
  }

  const mapaContratos = useMemo(() => {
    const m = new Map();
    for (const c of contratosZona) m.set(c.id, c);
    return m;
  }, [contratosZona]);

  const inventarioVisible = useMemo(() => {
    if (!contratoVigente?.id) return inventarioCustodia;
    return inventarioCustodia.filter(
      (item) =>
        item.contrato_id === contratoVigente.id ||
        item.contrato_origen_id === contratoVigente.id
    );
  }, [inventarioCustodia, contratoVigente?.id]);

  const elementosPendientesTraspaso = useMemo(
    () =>
      inventarioCustodia.filter(
        (item) =>
          (item.estado_custodia === 'EN_CUSTODIA' ||
            item.estado_custodia === 'TRANSFERIDO_CONTRATO') &&
          !item.order_id_reconexion &&
          (!contratoVigente?.id || item.contrato_id === contratoVigente.id)
      ),
    [inventarioCustodia, contratoVigente?.id]
  );

  async function buscarOrdenOContrato() {
    const limpio = String(busquedaOrden || '').trim();
    if (!limpio || !/^\d+$/.test(limpio)) {
      alert('Ingresa un número de orden o contrato válido (solo dígitos).');
      return;
    }
    const num = Number(limpio);
    const { data } = await supabase
      .from('ordenes_operativas')
      .select('*')
      .eq('zona_id', zonaActiva.zona_id)
      .or(`order_id.eq.${num},contrato.eq.${num}`)
      .order('fecha_asignacion', { ascending: false })
      .limit(1);

    if (data && data.length > 0) {
      const ord = data[0];
      setOrdenEncontrada(ord);
      setForm((f) => ({
        ...f,
        codigo_contrato: String(ord.contrato || ''),
        direccion: ord.direccion || '',
        cuadrilla_retira_id: ord.cuadrilla_id || f.cuadrilla_retira_id
      }));
    } else {
      alert('No se encontró orden o contrato con ese número en esta zona.');
    }
  }

  async function registrarElementoRetirado(e) {
    e.preventDefault();
    if (!contratoVigente?.id) {
      return alert('Falta configurar un contrato comercial en esta zona.');
    }

    const { error } = await supabase.from('custodia_elementos').insert({
      contrato_id: contratoVigente.id,
      contrato_origen_id: contratoVigente.id,
      empresa_id: zonaActiva.empresa_id,
      zona_id: zonaActiva.zona_id,
      order_id_suspension: ordenEncontrada?.order_id || null,
      numero_acta_retiro: form.numero_acta_retiro.trim(),
      cuadrilla_retira_id: form.cuadrilla_retira_id,
      codigo_contrato: Number(form.codigo_contrato),
      producto: ordenEncontrada?.producto || null,
      direccion: form.direccion.trim(),
      elemento_id: form.elemento_id,
      cantidad: Number(form.cantidad),
      unidad_medida: form.unidad_medida,
      fecha_retiro: form.fecha_retiro,
      observacion_retiro: form.observacion_retiro.trim() || null,
      estado_custodia: 'EN_CUSTODIA'
    });

    if (error) return alert('Error guardando elemento: ' + error.message);

    setForm((f) => ({ ...f, cantidad: '1', observacion_retiro: '' }));
    await cargarMaestros();
    onActualizarAlertas?.();
  }

  async function despacharParaReconexion(alerta) {
    if (!alerta?.custodia_id) return;
    const { error } = await supabase
      .from('custodia_elementos')
      .update({
        estado_custodia: 'DESPACHADO_RECONEXION',
        order_id_reconexion: alerta.order_id_reconexion || null,
        fecha_entrega_reconexion: new Date().toISOString()
      })
      .eq('id', alerta.custodia_id);

    if (error) return alert('Error al despachar elemento: ' + error.message);
    await cargarMaestros();
    onActualizarAlertas?.();
  }

  async function ejecutarTraspasoContrato(e) {
    e.preventDefault();
    if (!contratoVigente?.id) return alert('Selecciona el contrato saliente.');
    if (!contratoDestinoId || contratoDestinoId === contratoVigente.id) {
      return alert('Selecciona un contrato o contratista destino diferente.');
    }
    if (elementosPendientesTraspaso.length === 0) {
      return alert('No hay elementos pendientes de reconexión para traspasar en este contrato.');
    }

    const destinoObj = contratosZona.find((c) => c.id === contratoDestinoId);
    if (!destinoObj) return alert('No se encontró el contrato destino seleccionado.');

    const ids = elementosPendientesTraspaso.map((x) => x.id);
    const ahoraIso = new Date().toISOString();

    setProcesandoTraspaso(true);
    try {
      const { error } = await supabase
        .from('custodia_elementos')
        .update({
          contrato_id: destinoObj.id,
          empresa_id: destinoObj.empresa_id || zonaActiva.empresa_id,
          estado_custodia: 'TRANSFERIDO_CONTRATO',
          fecha_traspaso_contrato: ahoraIso,
          acta_traspaso_contrato: actaTraspaso.trim() || null,
          observacion_traspaso:
            observacionTraspaso.trim() ||
            `Traspaso desde contrato ${contratoVigente.numero_contrato} hacia ${destinoObj.numero_contrato}`
        })
        .in('id', ids);

      if (error) throw error;

      try {
        await supabase.from('custodia_traspasos_contrato').insert(
          ids.map((custodiaId) => ({
            custodia_id: custodiaId,
            contrato_origen_id: contratoVigente.id,
            contrato_destino_id: destinoObj.id,
            numero_acta_traspaso: actaTraspaso.trim() || null,
            fecha_traspaso: ahoraIso,
            observacion: observacionTraspaso.trim() || null
          }))
        );
      } catch {
        // Tabla de auditoría opcional: no bloquea el traspaso principal
      }

      setActaTraspaso('');
      setObservacionTraspaso('');
      setMostrarTraspaso(false);
      await cargarMaestros();
      onActualizarAlertas?.();
      alert(
        `Se traspasaron ${ids.length} elemento(s) al contrato ${destinoObj.numero_contrato}. Quedan vinculados hasta su reconexión.`
      );
    } catch (err) {
      alert('Error traspasando elementos: ' + err.message);
    } finally {
      setProcesandoTraspaso(false);
    }
  }

  function exportarExcelOficial() {
    const filas = inventarioVisible.map((item, idx) => ({
      ITEM: idx + 1,
      CONTRATO_ACTUAL: mapaContratos.get(item.contrato_id)?.numero_contrato || contratoVigente?.numero_contrato || '',
      CONTRATO_ORIGEN: mapaContratos.get(item.contrato_origen_id)?.numero_contrato || '',
      CODIGO: item.codigo_contrato,
      DIRECCION: item.direccion,
      TIPO: item.catalogo_elementos?.nombre || '',
      'MTS/UND': `${item.cantidad} ${item.unidad_medida}`,
      'FECHA DE REGISTRO': item.fecha_retiro,
      'ACTA RETIRO': item.numero_acta_retiro,
      'ACTA TRASPASO': item.acta_traspaso_contrato || '',
      ORDEN_RECONEXION: item.order_id_reconexion || '',
      ESTADO: item.estado_custodia
    }));

    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'REGISTRO ELEMENTOS');
    const contratoSlug = contratoVigente?.numero_contrato
      ? String(contratoVigente.numero_contrato).replace(/[^a-zA-Z0-9]+/g, '_')
      : 'GENERAL';
    XLSX.writeFile(
      wb,
      `REGISTRO_ACOMETIDAS_BREAKER_${contratoSlug}_${zonaActiva.zona_nombre}.xlsx`
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <h3 className="font-bold text-sm text-white">
            Custodia de Elementos Retirados — {zonaActiva?.zona_nombre}
          </h3>
          <p className="text-slate-400 mt-0.5">
            Contrato activo:{' '}
            <strong className="text-indigo-300">
              {contratoVigente
                ? `${contratoVigente.numero_contrato} (${String(contratoVigente.fecha_inicio || '').slice(0, 10)} a ${String(contratoVigente.fecha_fin || '').slice(0, 10)})`
                : 'Sin contrato'}
            </strong>{' '}
            • Pendientes de reconexión para traspaso:{' '}
            <strong className="text-amber-300">{elementosPendientesTraspaso.length}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={cargarMaestros}
            disabled={cargando}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} /> Actualizar
          </button>
          <button
            type="button"
            onClick={() => setMostrarTraspaso((v) => !v)}
            disabled={elementosPendientesTraspaso.length === 0}
            className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <Repeat size={14} /> Traspasar a Siguiente Contrato ({elementosPendientesTraspaso.length})
          </button>
        </div>
      </div>

      {mostrarTraspaso && (
        <form
          onSubmit={ejecutarTraspasoContrato}
          className="bg-indigo-950/35 border border-indigo-700/70 rounded-xl p-5 space-y-4 text-xs"
        >
          <div>
            <h4 className="font-bold text-indigo-200 text-sm">
              Entrega de Elementos en Custodia por Cierre Contractual
            </h4>
            <p className="text-slate-300 mt-0.5">
              Los {elementosPendientesTraspaso.length} elemento(s) sin reconexión pasarán al contrato/contratista destino y permanecerán vinculados hasta que se genere su reconexión.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Contrato / Contratista Destino *</label>
              <select
                required
                value={contratoDestinoId}
                onChange={(e) => setContratoDestinoId(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-white"
              >
                <option value="">Seleccione contrato destino...</option>
                {contratosZona
                  .filter((c) => c.id !== contratoVigente?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.numero_contrato} — {c.nombre_contrato} ({c.fecha_inicio} a {c.fecha_fin})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Nro. Acta de Entrega / Traspaso</label>
              <input
                value={actaTraspaso}
                onChange={(e) => setActaTraspaso(e.target.value)}
                placeholder="Ej: ACTA-CIERRE-2026-01"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Observación</label>
              <input
                value={observacionTraspaso}
                onChange={(e) => setObservacionTraspaso(e.target.value)}
                placeholder="Entrega por terminación de vigencia 2026"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-white"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMostrarTraspaso(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={procesandoTraspaso}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
            >
              {procesandoTraspaso ? 'Traspasando...' : 'Confirmar Traspaso'}
            </button>
          </div>
        </form>
      )}

      {alertasReconexion.length > 0 && (
        <div className="bg-amber-950/40 border border-amber-700/70 rounded-xl p-5">
          <h3 className="font-bold text-amber-300 text-sm mb-3">
            Elementos en Custodia Requeridos para Reconexiones Pendientes ({alertasReconexion.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-amber-200/80 border-b border-amber-800/60">
                <tr>
                  <th className="p-2">Orden Reconexión</th>
                  <th className="p-2">Contrato</th>
                  <th className="p-2">Dirección</th>
                  <th className="p-2">Elemento Retirado</th>
                  <th className="p-2">Acta Retiro</th>
                  <th className="p-2">Cuadrilla Reconecta</th>
                  <th className="p-2">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-900/40">
                {alertasReconexion.map((al) => (
                  <tr key={al.custodia_id}>
                    <td className="p-2 font-mono font-bold text-white">{al.order_id_reconexion}</td>
                    <td className="p-2 font-mono">{al.codigo_contrato}</td>
                    <td className="p-2">{al.direccion}</td>
                    <td className="p-2 font-bold text-amber-300">
                      {al.elemento_nombre} ({al.cantidad} {al.unidad_medida})
                    </td>
                    <td className="p-2 font-mono">{al.numero_acta_retiro}</td>
                    <td className="p-2">{al.cuadrilla_asignada_reconexion}</td>
                    <td className="p-2">
                      <button
                        type="button"
                        onClick={() => despacharParaReconexion(al)}
                        className="flex items-center gap-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-2.5 py-1 rounded cursor-pointer"
                      >
                        <ArrowRightLeft size={13} /> Entregar a Cuadrilla
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <h3 className="font-bold text-white text-sm">
            Registrar Elemento Retirado de Usuario (Entrega de Cuadrilla)
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Buscar Orden o Contrato..."
              value={busquedaOrden}
              onChange={(e) => setBusquedaOrden(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={buscarOrdenOContrato}
              className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 px-3 py-1.5 rounded-lg text-xs cursor-pointer"
            >
              <Search size={14} /> Autocompletar
            </button>
          </div>
        </div>

        <form onSubmit={registrarElementoRetirado} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Nro. Acta Física Retiro *</label>
            <input
              required
              value={form.numero_acta_retiro}
              onChange={(e) => setForm({ ...form, numero_acta_retiro: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Cuadrilla que Retira *</label>
            <select
              required
              value={form.cuadrilla_retira_id}
              onChange={(e) => setForm({ ...form, cuadrilla_retira_id: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            >
              <option value="">Seleccione cuadrilla...</option>
              {cuadrillas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Código Contrato Usuario *</label>
            <input
              required
              type="number"
              value={form.codigo_contrato}
              onChange={(e) => setForm({ ...form, codigo_contrato: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Dirección Predio *</label>
            <input
              required
              value={form.direccion}
              onChange={(e) => setForm({ ...form, direccion: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Tipo Elemento *</label>
            <select
              value={form.elemento_id}
              onChange={(e) => {
                const el = catalogo.find((c) => c.id === e.target.value);
                setForm({
                  ...form,
                  elemento_id: e.target.value,
                  unidad_medida: el?.unidad_medida || 'UND'
                });
              }}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            >
              {catalogo.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Cantidad y Unidad *</label>
            <div className="flex gap-1">
              <input
                required
                type="number"
                step="0.01"
                value={form.cantidad}
                onChange={(e) => setForm({ ...form, cantidad: e.target.value })}
                className="w-2/3 bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
              />
              <select
                value={form.unidad_medida}
                onChange={(e) => setForm({ ...form, unidad_medida: e.target.value })}
                className="w-1/3 bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
              >
                <option value="UND">UND</option>
                <option value="MTS">MTS</option>
                <option value="CMS">CMS</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Fecha Retiro *</label>
            <input
              required
              type="date"
              value={form.fecha_retiro}
              onChange={(e) => setForm({ ...form, fecha_retiro: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2 px-3 rounded-lg cursor-pointer"
            >
              <PackagePlus size={15} /> Guardar en Custodia
            </button>
          </div>
        </form>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex justify-between items-center">
          <h3 className="font-semibold text-sm">
            Inventario de Elementos Retirados — {zonaActiva?.zona_nombre}
          </h3>
          <button
            type="button"
            onClick={exportarExcelOficial}
            className="flex items-center gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <FileSpreadsheet size={14} /> Exportar Formato Excel
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/70 text-slate-300 uppercase">
              <tr>
                <th className="p-3">Acta Retiro</th>
                <th className="p-3">Contrato</th>
                <th className="p-3">Dirección</th>
                <th className="p-3">Elemento</th>
                <th className="p-3">Cant.</th>
                <th className="p-3">Fecha</th>
                <th className="p-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {inventarioVisible.map((item) => {
                const origenNum = mapaContratos.get(item.contrato_origen_id)?.numero_contrato;
                return (
                  <tr key={item.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono text-blue-400">{item.numero_acta_retiro}</td>
                    <td className="p-3 font-mono">
                      {item.codigo_contrato}
                      {item.estado_custodia === 'TRANSFERIDO_CONTRATO' && origenNum && (
                        <span className="block text-[10px] text-indigo-300">
                          Origen: {origenNum}
                        </span>
                      )}
                    </td>
                    <td className="p-3">{item.direccion}</td>
                    <td className="p-3 font-semibold">{item.catalogo_elementos?.nombre}</td>
                    <td className="p-3">
                      {item.cantidad} {item.unidad_medida}
                    </td>
                    <td className="p-3">{item.fecha_retiro}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          item.estado_custodia === 'EN_CUSTODIA'
                            ? 'bg-amber-950 text-amber-300 border border-amber-700'
                            : item.estado_custodia === 'TRANSFERIDO_CONTRATO'
                              ? 'bg-indigo-950 text-indigo-300 border border-indigo-700'
                              : 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                        }`}
                      >
                        {item.estado_custodia}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
