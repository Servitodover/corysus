import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import * as XLSX from 'xlsx';
import { PackagePlus, ArrowRightLeft, FileSpreadsheet, Search } from 'lucide-react';

export default function ModuloCustodiaElementos({ zonaActiva, alertasReconexion, onActualizarAlertas }) {
  const [catalogo, setCatalogo] = useState([]);
  const [cuadrillas, setCuadrillas] = useState([]);
  const [contratoVigente, setContratoVigente] = useState(null);
  const [inventarioCustodia, setInventarioCustodia] = useState([]);

  // Formulario de ingreso diario cuando la cuadrilla entrega elementos retirados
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
    fecha_retiro: new Date().toISOString().split('T')[0],
    observacion_retiro: ''
  });

  useEffect(() => {
    if (!zonaActiva) return;
    cargarMaestros();
  }, [zonaActiva]);

  async function cargarMaestros() {
    const [{ data: cat }, { data: cuad }, { data: cont }, { data: inv }] = await Promise.all([
      supabase.from('catalogo_elementos').select('*').eq('activo', true).order('nombre'),
      supabase.from('cuadrillas').select('*').eq('zona_id', zonaActiva.zona_id).eq('activa', true).order('nombre'),
      supabase.from('contratos').select('*').eq('zona_id', zonaActiva.zona_id).eq('activo', true).limit(1),
      supabase
        .from('custodia_elementos')
        .select('*, catalogo_elementos(nombre), cuadrillas!custodia_elementos_cuadrilla_retira_id_fkey(nombre)')
        .eq('zona_id', zonaActiva.zona_id)
        .order('creado_en', { ascending: false })
        .limit(150)
    ]);

    setCatalogo(cat || []);
    setCuadrillas(cuad || []);
    setContratoVigente(cont?.[0] || null);
    setInventarioCustodia(inv || []);
    if (cat?.length > 0) {
      setForm((f) => ({ ...f, elemento_id: cat[0].id, unidad_medida: cat[0].unidad_medida }));
    }
  }

  async function buscarOrdenOContrato() {
    if (!busquedaOrden) return;
    const num = Number(busquedaOrden);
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
    if (!contratoVigente) return alert('Falta configurar un contrato activo en esta zona.');

    const { error } = await supabase.from('custodia_elementos').insert({
      contrato_id: contratoVigente.id,
      empresa_id: zonaActiva.empresa_id,
      zona_id: zonaActiva.zona_id,
      order_id_suspension: ordenEncontrada?.order_id || null,
      numero_acta_retiro: form.numero_acta_retiro,
      cuadrilla_retira_id: form.cuadrilla_retira_id,
      codigo_contrato: Number(form.codigo_contrato),
      producto: ordenEncontrada?.producto || null,
      direccion: form.direccion,
      elemento_id: form.elemento_id,
      cantidad: Number(form.cantidad),
      unidad_medida: form.unidad_medida,
      fecha_retiro: form.fecha_retiro,
      observacion_retiro: form.observacion_retiro,
      estado_custodia: 'EN_CUSTODIA'
    });

    if (error) return alert('Error guardando elemento: ' + error.message);

    setForm((f) => ({ ...f, cantidad: '1', observacion_retiro: '' }));
    await cargarMaestros();
    onActualizarAlertas();
  }

  async function despacharParaReconexion(alerta) {
    const { error } = await supabase
      .from('custodia_elementos')
      .update({
        estado_custodia: 'DESPACHADO_RECONEXION',
        order_id_reconexion: alerta.order_id_reconexion,
        fecha_entrega_reconexion: new Date().toISOString()
      })
      .eq('id', alerta.custodia_id);

    if (error) return alert('Error al despachar elemento: ' + error.message);
    await cargarMaestros();
    onActualizarAlertas();
  }

  function exportarExcelOficial() {
    const filas = inventarioCustodia.map((item, idx) => ({
      ITEM: idx + 1,
      CODIGO: item.codigo_contrato,
      DIRECCION: item.direccion,
      TIPO: item.catalogo_elementos?.nombre || '',
      'MTS/UND': `${item.cantidad} ${item.unidad_medida}`,
      'FECHA DE REGISTRO': item.fecha_retiro,
      'ACTA RETIRO': item.numero_acta_retiro,
      ESTADO: item.estado_custodia
    }));

    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'REGISTRO ELEMENTOS');
    XLSX.writeFile(wb, `REGISTRO_ACOMETIDAS_BREAKER_${zonaActiva.zona_nombre}.xlsx`);
  }

  return (
    <div className="space-y-6">
      {/* Alertas de Elementos en Bodega que deben salir a Reconexión */}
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
                    <td className="p-2 font-bold text-amber-300">{al.elemento_nombre} ({al.cantidad} {al.unidad_medida})</td>
                    <td className="p-2 font-mono">{al.numero_acta_retiro}</td>
                    <td className="p-2">{al.cuadrilla_asignada_reconexion}</td>
                    <td className="p-2">
                      <button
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

      {/* Formulario de Registro Diario al Recibir Actas */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <h3 className="font-bold text-white text-sm">Registrar Elemento Retirado de Usuario (Entrega de Cuadrilla)</h3>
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
                <option key={c.id} value={c.id}>{c.nombre}</option>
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
                setForm({ ...form, elemento_id: e.target.value, unidad_medida: el?.unidad_medida || 'UND' });
              }}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white"
            >
              {catalogo.map((c) => (
                <option key={c.id} value={c.id}>{c.nombre}</option>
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

      {/* Tabla de Inventario en Custodia y Exportación Excel */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex justify-between items-center">
          <h3 className="font-semibold text-sm">Inventario de Elementos Retirados — {zonaActiva?.zona_nombre}</h3>
          <button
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
              {inventarioCustodia.map((item) => (
                <tr key={item.id} className="hover:bg-slate-800/40">
                  <td className="p-3 font-mono text-blue-400">{item.numero_acta_retiro}</td>
                  <td className="p-3 font-mono">{item.codigo_contrato}</td>
                  <td className="p-3">{item.direccion}</td>
                  <td className="p-3 font-semibold">{item.catalogo_elementos?.nombre}</td>
                  <td className="p-3">{item.cantidad} {item.unidad_medida}</td>
                  <td className="p-3">{item.fecha_retiro}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      item.estado_custodia === 'EN_CUSTODIA'
                        ? 'bg-amber-950 text-amber-300 border border-amber-700'
                        : 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                    }`}>
                      {item.estado_custodia}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}