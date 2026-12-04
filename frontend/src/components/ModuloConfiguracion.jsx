import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import {
  Building2,
  MapPin,
  FileText,
  Users,
  ShieldCheck,
  Plus,
  Pencil,
  Trash2,
  Save,
  X,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Lock
} from 'lucide-react';

const SUPERADMIN_EMAIL = 'edgardogcz@gmail.com';

const TABS_CONFIG = [
  { id: 'empresas', label: 'Empresas', icon: Building2 },
  { id: 'zonas', label: 'Zonas', icon: MapPin },
  { id: 'contratos', label: 'Contratos', icon: FileText },
  { id: 'cuadrillas', label: 'Cuadrillas', icon: Users },
  { id: 'usuarios', label: 'Usuarios Autorizados', icon: ShieldCheck }
];

export default function ModuloConfiguracion({ userEmail }) {
  const esSuperAdmin = (userEmail || '').trim().toLowerCase() === SUPERADMIN_EMAIL;

  const [subTab, setSubTab] = useState('empresas');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mensaje, setMensaje] = useState({ tipo: '', texto: '' });

  // Catálogos maestros
  const [empresas, setEmpresas] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [cuadrillas, setCuadrillas] = useState([]);
  const [usuarios, setUsuarios] = useState([]);

  // Estado de edición por entidad
  const [editId, setEditId] = useState(null);

  // Formularios
  const [formEmpresa, setFormEmpresa] = useState({
    nit: '',
    razon_social: '',
    nombre_comercial: '',
    logo_url: '',
    telefono: '',
    direccion: '',
    activa: true
  });

  const [formZona, setFormZona] = useState({
    empresa_id: '',
    codigo_zona: '',
    nombre: '',
    operating_zone_id_oracle: '',
    activa: true
  });

  const [formContrato, setFormContrato] = useState({
    empresa_id: '',
    zona_id: '',
    numero_contrato: '',
    nombre_contrato: '',
    fecha_inicio: '',
    fecha_fin: '',
    activo: true
  });

  const [formCuadrilla, setFormCuadrilla] = useState({
    zona_id: '',
    codigo_cuadrilla: '',
    nombre: '',
    lider_nombre: '',
    lider_cedula: '',
    placa_vehiculo: '',
    operating_unit_id_oracle: '',
    activa: true
  });

  const [formUsuario, setFormUsuario] = useState({
    email: '',
    nombre_completo: '',
    rol: 'OPERADOR',
    empresa_id: '',
    zona_id: '',
    activo: true
  });

  const mostrarAlerta = (tipo, texto) => {
    setMensaje({ tipo, texto });
    setTimeout(() => setMensaje({ tipo: '', texto: '' }), 5000);
  };

  const cargarTodo = async () => {
    setLoading(true);
    try {
      const [resEmp, resZon, resCon, resCua, resUsu] = await Promise.all([
        supabase.from('empresas').select('*').order('razon_social', { ascending: true }),
        supabase.from('zonas').select('*').order('nombre', { ascending: true }),
        supabase.from('contratos').select('*').order('fecha_inicio', { ascending: false }),
        supabase.from('cuadrillas').select('*').order('codigo_cuadrilla', { ascending: true }),
        supabase.from('usuarios_autorizados').select('*').order('nombre_completo', { ascending: true })
      ]);

      if (resEmp.error) throw resEmp.error;
      if (resZon.error) throw resZon.error;
      if (resCon.error) throw resCon.error;
      if (resCua.error) throw resCua.error;
      if (resUsu.error) throw resUsu.error;

      setEmpresas(resEmp.data || []);
      setZonas(resZon.data || []);
      setContratos(resCon.data || []);
      setCuadrillas(resCua.data || []);
      setUsuarios(resUsu.data || []);
    } catch (err) {
      mostrarAlerta('error', `Error cargando configuración: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (esSuperAdmin) {
      cargarTodo();
    }
  }, [esSuperAdmin]);

  const limpiarFormularios = () => {
    setEditId(null);
    setFormEmpresa({
      nit: '',
      razon_social: '',
      nombre_comercial: '',
      logo_url: '',
      telefono: '',
      direccion: '',
      activa: true
    });
    setFormZona({
      empresa_id: empresas[0]?.id || '',
      codigo_zona: '',
      nombre: '',
      operating_zone_id_oracle: '',
      activa: true
    });
    setFormContrato({
      empresa_id: empresas[0]?.id || '',
      zona_id: zonas[0]?.id || '',
      numero_contrato: '',
      nombre_contrato: '',
      fecha_inicio: '',
      fecha_fin: '',
      activo: true
    });
    setFormCuadrilla({
      zona_id: zonas[0]?.id || '',
      codigo_cuadrilla: '',
      nombre: '',
      lider_nombre: '',
      lider_cedula: '',
      placa_vehiculo: '',
      operating_unit_id_oracle: '',
      activa: true
    });
    setFormUsuario({
      email: '',
      nombre_completo: '',
      rol: 'OPERADOR',
      empresa_id: empresas[0]?.id || '',
      zona_id: '',
      activo: true
    });
  };

  const cambiarSubTab = (nuevoTab) => {
    setSubTab(nuevoTab);
    limpiarFormularios();
  };

  if (!esSuperAdmin) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-8 text-center max-w-xl mx-auto mt-10 shadow-sm">
        <Lock className="w-12 h-12 text-red-500 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-800">Acceso Restringido</h2>
        <p className="text-sm text-slate-600 mt-1">
          El módulo de Configuración Maestra está habilitado exclusivamente para el administrador principal del sistema.
        </p>
      </div>
    );
  }

  // ==================== HANDLERS EMPRESAS ====================
  const guardarEmpresa = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        nit: formEmpresa.nit.trim(),
        razon_social: formEmpresa.razon_social.trim().toUpperCase(),
        nombre_comercial: formEmpresa.nombre_comercial.trim().toUpperCase() || null,
        logo_url: formEmpresa.logo_url.trim() || null,
        telefono: formEmpresa.telefono.trim() || null,
        direccion: formEmpresa.direccion.trim() || null,
        activa: Boolean(formEmpresa.activa)
      };

      const { error } = editId
        ? await supabase.from('empresas').update(payload).eq('id', editId)
        : await supabase.from('empresas').insert([payload]);

      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Empresa actualizada correctamente.' : 'Empresa creada correctamente.');
      limpiarFormularios();
      await cargarTodo();
    } catch (err) {
      mostrarAlerta('error', `Error en Empresas: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const editarEmpresa = (row) => {
    setEditId(row.id);
    setFormEmpresa({
      nit: row.nit || '',
      razon_social: row.razon_social || '',
      nombre_comercial: row.nombre_comercial || '',
      logo_url: row.logo_url || '',
      telefono: row.telefono || '',
      direccion: row.direccion || '',
      activa: row.activa
    });
  };

  // ==================== HANDLERS ZONAS ====================
  const guardarZona = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        empresa_id: formZona.empresa_id,
        codigo_zona: formZona.codigo_zona.trim().toUpperCase(),
        nombre: formZona.nombre.trim().toUpperCase(),
        operating_zone_id_oracle: formZona.operating_zone_id_oracle !== '' ? Number(formZona.operating_zone_id_oracle) : null,
        activa: Boolean(formZona.activa)
      };

      const { error } = editId
        ? await supabase.from('zonas').update(payload).eq('id', editId)
        : await supabase.from('zonas').insert([payload]);

      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Zona actualizada correctamente.' : 'Zona creada correctamente.');
      limpiarFormularios();
      await cargarTodo();
    } catch (err) {
      mostrarAlerta('error', `Error en Zonas: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const editarZona = (row) => {
    setEditId(row.id);
    setFormZona({
      empresa_id: row.empresa_id || '',
      codigo_zona: row.codigo_zona || '',
      nombre: row.nombre || '',
      operating_zone_id_oracle: row.operating_zone_id_oracle ?? '',
      activa: row.activa
    });
  };

  // ==================== HANDLERS CONTRATOS ====================
  const guardarContrato = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        empresa_id: formContrato.empresa_id,
        zona_id: formContrato.zona_id,
        numero_contrato: formContrato.numero_contrato.trim().toUpperCase(),
        nombre_contrato: formContrato.nombre_contrato.trim().toUpperCase(),
        fecha_inicio: formContrato.fecha_inicio,
        fecha_fin: formContrato.fecha_fin,
        activo: Boolean(formContrato.activo)
      };

      const { error } = editId
        ? await supabase.from('contratos').update(payload).eq('id', editId)
        : await supabase.from('contratos').insert([payload]);

      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Contrato actualizado correctamente.' : 'Contrato creado correctamente.');
      limpiarFormularios();
      await cargarTodo();
    } catch (err) {
      mostrarAlerta('error', `Error en Contratos: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const editarContrato = (row) => {
    setEditId(row.id);
    setFormContrato({
      empresa_id: row.empresa_id || '',
      zona_id: row.zona_id || '',
      numero_contrato: row.numero_contrato || '',
      nombre_contrato: row.nombre_contrato || '',
      fecha_inicio: row.fecha_inicio || '',
      fecha_fin: row.fecha_fin || '',
      activo: row.activo
    });
  };

  // ==================== HANDLERS CUADRILLAS ====================
  const guardarCuadrilla = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        zona_id: formCuadrilla.zona_id,
        codigo_cuadrilla: formCuadrilla.codigo_cuadrilla.trim().toUpperCase(),
        nombre: formCuadrilla.nombre.trim().toUpperCase(),
        lider_nombre: formCuadrilla.lider_nombre.trim().toUpperCase() || null,
        lider_cedula: formCuadrilla.lider_cedula.replace(/\D/g, '') || null,
        placa_vehiculo: formCuadrilla.placa_vehiculo.trim().toUpperCase() || null,
        operating_unit_id_oracle:
          formCuadrilla.operating_unit_id_oracle !== '' ? Number(formCuadrilla.operating_unit_id_oracle) : null,
        activa: Boolean(formCuadrilla.activa)
      };

      const { error } = editId
        ? await supabase.from('cuadrillas').update(payload).eq('id', editId)
        : await supabase.from('cuadrillas').insert([payload]);

      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Cuadrilla actualizada correctamente.' : 'Cuadrilla agregada correctamente.');
      limpiarFormularios();
      await cargarTodo();
    } catch (err) {
      mostrarAlerta('error', `Error en Cuadrillas: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const editarCuadrilla = (row) => {
    setEditId(row.id);
    setFormCuadrilla({
      zona_id: row.zona_id || '',
      codigo_cuadrilla: row.codigo_cuadrilla || '',
      nombre: row.nombre || '',
      lider_nombre: row.lider_nombre || '',
      lider_cedula: row.lider_cedula || '',
      placa_vehiculo: row.placa_vehiculo || '',
      operating_unit_id_oracle: row.operating_unit_id_oracle ?? '',
      activa: row.activa
    });
  };

  // ==================== HANDLERS USUARIOS ====================
  const guardarUsuario = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        email: formUsuario.email.trim().toLowerCase(),
        nombre_completo: formUsuario.nombre_completo.trim().toUpperCase(),
        rol: formUsuario.rol,
        empresa_id: formUsuario.empresa_id || null,
        zona_id: formUsuario.zona_id || null,
        activo: Boolean(formUsuario.activo)
      };

      const { error } = editId
        ? await supabase.from('usuarios_autorizados').update(payload).eq('id', editId)
        : await supabase.from('usuarios_autorizados').insert([payload]);

      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Usuario actualizado correctamente.' : 'Usuario autorizado agregado.');
      limpiarFormularios();
      await cargarTodo();
    } catch (err) {
      mostrarAlerta('error', `Error en Usuarios: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const editarUsuario = (row) => {
    setEditId(row.id);
    setFormUsuario({
      email: row.email || '',
      nombre_completo: row.nombre_completo || '',
      rol: row.rol || 'OPERADOR',
      empresa_id: row.empresa_id || '',
      zona_id: row.zona_id || '',
      activo: row.activo
    });
  };

  // ==================== ELIMINACIÓN GENÉRICA ====================
  const eliminarRegistro = async (tabla, id, etiqueta) => {
    const confirmar = window.confirm(
      `¿Seguro que deseas eliminar "${etiqueta}" de ${tabla}?\n\nNota: Si tiene registros operativos asociados, desactívalo en lugar de eliminarlo.`
    );
    if (!confirmar) return;

    try {
      const { error } = await supabase.from(tabla).delete().eq('id', id);
      if (error) throw error;
      mostrarAlerta('ok', 'Registro eliminado.');
      if (editId === id) limpiarFormularios();
      await cargarTodo();
    } catch (err) {
      mostrarAlerta(
        'error',
        `No se pudo eliminar (probablemente tiene historial asociado; edítalo y desactívalo): ${err.message}`
      );
    }
  };

  // Helpers de búsqueda de nombres
  const getEmpresaNombre = (id) => {
    const emp = empresas.find((e) => e.id === id);
    return emp ? emp.nombre_comercial || emp.razon_social : '—';
  };

  const getZonaNombre = (id) => {
    const z = zonas.find((item) => item.id === id);
    return z ? `${z.nombre} (${z.codigo_zona})` : '—';
  };

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
            Administración Maestra • SuperAdmin
          </span>
          <h1 className="text-xl font-bold text-slate-900 mt-0.5">
            Configuración de Empresas, Zonas, Contratos, Cuadrillas y Usuarios
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Las fechas de inicio de cada contrato y las cuadrillas activas gobiernan automáticamente la extracción desde Oracle CEDENAR.
          </p>
        </div>
        <button
          onClick={cargarTodo}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar Catálogos
        </button>
      </div>

      {/* Alertas */}
      {mensaje.texto && (
        <div
          className={`p-3.5 rounded-lg border text-sm font-medium flex items-center justify-between ${
            mensaje.tipo === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{mensaje.texto}</span>
          <button onClick={() => setMensaje({ tipo: '', texto: '' })}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navegación interna de tablas */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
        {TABS_CONFIG.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => cambiarSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ==================== 1. TAB EMPRESAS ==================== */}
      {subTab === 'empresas' && (
        <div className="space-y-6">
          <form onSubmit={guardarEmpresa} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">
                {editId ? 'Editar Empresa' : 'Nueva Empresa'}
              </h2>
              {editId && (
                <button type="button" onClick={limpiarFormularios} className="text-xs text-slate-500 hover:text-slate-800">
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">NIT *</label>
                <input
                  required
                  value={formEmpresa.nit}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, nit: e.target.value })}
                  placeholder="900123456-1"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Razón Social *</label>
                <input
                  required
                  value={formEmpresa.razon_social}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, razon_social: e.target.value })}
                  placeholder="SERVITODO ASOCIADOS S.A.S."
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre Comercial</label>
                <input
                  value={formEmpresa.nombre_comercial}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, nombre_comercial: e.target.value })}
                  placeholder="SERVITODO / BGL"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Teléfono</label>
                <input
                  value={formEmpresa.telefono}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, telefono: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Dirección</label>
                <input
                  value={formEmpresa.direccion}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, direccion: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">URL Logo (opcional)</label>
                <input
                  value={formEmpresa.logo_url}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, logo_url: e.target.value })}
                  placeholder="/logo-servitodo.png"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formEmpresa.activa}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, activa: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Empresa Activa
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Empresa'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b">
                <tr>
                  <th className="px-4 py-3">NIT</th>
                  <th className="px-4 py-3">Razón Social</th>
                  <th className="px-4 py-3">Nombre Comercial</th>
                  <th className="px-4 py-3">Teléfono</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {empresas.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs">{emp.nit}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{emp.razon_social}</td>
                    <td className="px-4 py-3">{emp.nombre_comercial || '—'}</td>
                    <td className="px-4 py-3">{emp.telefono || '—'}</td>
                    <td className="px-4 py-3">
                      {emp.activa ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Activa
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">
                          <XCircle className="w-3.5 h-3.5" /> Inactiva
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button onClick={() => editarEmpresa(emp)} className="text-indigo-600 hover:text-indigo-900 p-1" title="Editar">
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        onClick={() => eliminarRegistro('empresas', emp.id, emp.razon_social)}
                        className="text-red-600 hover:text-red-900 p-1"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== 2. TAB ZONAS ==================== */}
      {subTab === 'zonas' && (
        <div className="space-y-6">
          <form onSubmit={guardarZona} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">{editId ? 'Editar Zona' : 'Nueva Zona Operativa'}</h2>
              {editId && (
                <button type="button" onClick={limpiarFormularios} className="text-xs text-slate-500 hover:text-slate-800">
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Empresa *</label>
                <select
                  required
                  value={formZona.empresa_id}
                  onChange={(e) => setFormZona({ ...formZona, empresa_id: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Seleccione empresa...</option>
                  {empresas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre_comercial || e.razon_social}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Código Zona *</label>
                <input
                  required
                  value={formZona.codigo_zona}
                  onChange={(e) => setFormZona({ ...formZona, codigo_zona: e.target.value })}
                  placeholder="ZONA_PASTO"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre Zona *</label>
                <input
                  required
                  value={formZona.nombre}
                  onChange={(e) => setFormZona({ ...formZona, nombre: e.target.value })}
                  placeholder="ZONA PASTO"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ID Zona Oracle (operating_zone_id)</label>
                <input
                  type="number"
                  value={formZona.operating_zone_id_oracle}
                  onChange={(e) => setFormZona({ ...formZona, operating_zone_id_oracle: e.target.value })}
                  placeholder="Ej: 332"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formZona.activa}
                  onChange={(e) => setFormZona({ ...formZona, activa: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Zona Activa (sincronizar en Oracle)
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Zona'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b">
                <tr>
                  <th className="px-4 py-3">Empresa</th>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">ID Oracle</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {zonas.map((z) => (
                  <tr key={z.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{getEmpresaNombre(z.empresa_id)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{z.codigo_zona}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{z.nombre}</td>
                    <td className="px-4 py-3 font-mono">{z.operating_zone_id_oracle ?? '—'}</td>
                    <td className="px-4 py-3">
                      {z.activa ? (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Activa</span>
                      ) : (
                        <span className="text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Inactiva</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button onClick={() => editarZona(z)} className="text-indigo-600 hover:text-indigo-900 p-1">
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        onClick={() => eliminarRegistro('zonas', z.id, z.nombre)}
                        className="text-red-600 hover:text-red-900 p-1"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== 3. TAB CONTRATOS ==================== */}
      {subTab === 'contratos' && (
        <div className="space-y-6">
          <form onSubmit={guardarContrato} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">
                {editId ? 'Editar Contrato' : 'Nuevo Contrato (Define fecha de inicio de extracción)'}
              </h2>
              {editId && (
                <button type="button" onClick={limpiarFormularios} className="text-xs text-slate-500 hover:text-slate-800">
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Empresa *</label>
                <select
                  required
                  value={formContrato.empresa_id}
                  onChange={(e) => setFormContrato({ ...formContrato, empresa_id: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Seleccione empresa...</option>
                  {empresas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre_comercial || e.razon_social}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Zona *</label>
                <select
                  required
                  value={formContrato.zona_id}
                  onChange={(e) => setFormContrato({ ...formContrato, zona_id: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Seleccione zona...</option>
                  {zonas
                    .filter((z) => !formContrato.empresa_id || z.empresa_id === formContrato.empresa_id)
                    .map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nombre} ({z.codigo_zona})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Número de Contrato *</label>
                <input
                  required
                  value={formContrato.numero_contrato}
                  onChange={(e) => setFormContrato({ ...formContrato, numero_contrato: e.target.value })}
                  placeholder="751-2026"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Objeto / Nombre del Contrato *</label>
                <input
                  required
                  value={formContrato.nombre_contrato}
                  onChange={(e) => setFormContrato({ ...formContrato, nombre_contrato: e.target.value })}
                  placeholder="SUSPENSIONES, RECONEXIONES Y RECUPERACIÓN DE CARTERA"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Fecha Inicio Extracción *</label>
                <input
                  type="date"
                  required
                  value={formContrato.fecha_inicio}
                  onChange={(e) => setFormContrato({ ...formContrato, fecha_inicio: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Fecha Fin Contractual *</label>
                <input
                  type="date"
                  required
                  value={formContrato.fecha_fin}
                  onChange={(e) => setFormContrato({ ...formContrato, fecha_fin: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formContrato.activo}
                  onChange={(e) => setFormContrato({ ...formContrato, activo: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Contrato Activo (habilita extracción automática desde su Fecha Inicio hasta hoy)
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Contrato'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b">
                <tr>
                  <th className="px-4 py-3">Empresa</th>
                  <th className="px-4 py-3">Zona</th>
                  <th className="px-4 py-3">Contrato</th>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">Fecha Inicio</th>
                  <th className="px-4 py-3">Fecha Fin</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contratos.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{getEmpresaNombre(c.empresa_id)}</td>
                    <td className="px-4 py-3">{getZonaNombre(c.zona_id)}</td>
                    <td className="px-4 py-3 font-mono font-bold text-indigo-700">{c.numero_contrato}</td>
                    <td className="px-4 py-3 max-w-xs truncate" title={c.nombre_contrato}>{c.nombre_contrato}</td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-emerald-700">{c.fecha_inicio}</td>
                    <td className="px-4 py-3 font-mono text-xs">{c.fecha_fin}</td>
                    <td className="px-4 py-3">
                      {c.activo ? (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Activo</span>
                      ) : (
                        <span className="text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Inactivo</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button onClick={() => editarContrato(c)} className="text-indigo-600 hover:text-indigo-900 p-1">
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        onClick={() => eliminarRegistro('contratos', c.id, c.numero_contrato)}
                        className="text-red-600 hover:text-red-900 p-1"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== 4. TAB CUADRILLAS ==================== */}
      {subTab === 'cuadrillas' && (
        <div className="space-y-6">
          <form onSubmit={guardarCuadrilla} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">
                {editId ? 'Editar Cuadrilla' : 'Agregar Nueva Cuadrilla'}
              </h2>
              {editId && (
                <button type="button" onClick={limpiarFormularios} className="text-xs text-slate-500 hover:text-slate-800">
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Zona *</label>
                <select
                  required
                  value={formCuadrilla.zona_id}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, zona_id: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Seleccione zona...</option>
                  {zonas.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.nombre} ({getEmpresaNombre(z.empresa_id)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Código Cuadrilla *</label>
                <input
                  required
                  value={formCuadrilla.codigo_cuadrilla}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, codigo_cuadrilla: e.target.value })}
                  placeholder="CUAD-01"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre Cuadrilla *</label>
                <input
                  required
                  value={formCuadrilla.nombre}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, nombre: e.target.value })}
                  placeholder="CUADRILLA TUMACO 01"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ID Unidad Oracle (operating_unit_id) *</label>
                <input
                  type="number"
                  required
                  value={formCuadrilla.operating_unit_id_oracle}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, operating_unit_id_oracle: e.target.value })}
                  placeholder="Ej: 4521"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre Líder</label>
                <input
                  value={formCuadrilla.lider_nombre}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, lider_nombre: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Cédula Líder</label>
                <input
                  value={formCuadrilla.lider_cedula}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, lider_cedula: e.target.value.replace(/\D/g, '') })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Placa Vehículo</label>
                <input
                  value={formCuadrilla.placa_vehiculo}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, placa_vehiculo: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formCuadrilla.activa}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, activa: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Cuadrilla Activa (incluir en sincronización automática de Oracle)
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Cuadrilla'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b">
                <tr>
                  <th className="px-4 py-3">Zona</th>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">ID Oracle</th>
                  <th className="px-4 py-3">Líder</th>
                  <th className="px-4 py-3">Placa</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cuadrillas.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{getZonaNombre(c.zona_id)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{c.codigo_cuadrilla}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{c.nombre}</td>
                    <td className="px-4 py-3 font-mono font-bold text-indigo-700">{c.operating_unit_id_oracle ?? '—'}</td>
                    <td className="px-4 py-3 text-xs">
                      {c.lider_nombre || '—'} {c.lider_cedula ? `(${c.lider_cedula})` : ''}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{c.placa_vehiculo || '—'}</td>
                    <td className="px-4 py-3">
                      {c.activa ? (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Activa</span>
                      ) : (
                        <span className="text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Inactiva</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button onClick={() => editarCuadrilla(c)} className="text-indigo-600 hover:text-indigo-900 p-1">
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        onClick={() => eliminarRegistro('cuadrillas', c.id, c.nombre)}
                        className="text-red-600 hover:text-red-900 p-1"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== 5. TAB USUARIOS AUTORIZADOS ==================== */}
      {subTab === 'usuarios' && (
        <div className="space-y-6">
          <form onSubmit={guardarUsuario} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">
                {editId ? 'Editar Usuario Autorizado' : 'Autorizar Nuevo Usuario (Google Login)'}
              </h2>
              {editId && (
                <button type="button" onClick={limpiarFormularios} className="text-xs text-slate-500 hover:text-slate-800">
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Correo Google (Email) *</label>
                <input
                  type="email"
                  required
                  value={formUsuario.email}
                  onChange={(e) => setFormUsuario({ ...formUsuario, email: e.target.value })}
                  placeholder="usuario@gmail.com"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm lowercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre Completo *</label>
                <input
                  required
                  value={formUsuario.nombre_completo}
                  onChange={(e) => setFormUsuario({ ...formUsuario, nombre_completo: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Rol *</label>
                <select
                  required
                  value={formUsuario.rol}
                  onChange={(e) => setFormUsuario({ ...formUsuario, rol: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="COORDINADOR">COORDINADOR</option>
                  <option value="OPERADOR">OPERADOR</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Empresa Asignada</label>
                <select
                  value={formUsuario.empresa_id}
                  onChange={(e) => setFormUsuario({ ...formUsuario, empresa_id: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Todas / Sin restricción</option>
                  {empresas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre_comercial || e.razon_social}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Zona Asignada</label>
                <select
                  value={formUsuario.zona_id}
                  onChange={(e) => setFormUsuario({ ...formUsuario, zona_id: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Todas las zonas</option>
                  {zonas
                    .filter((z) => !formUsuario.empresa_id || z.empresa_id === formUsuario.empresa_id)
                    .map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nombre}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formUsuario.activo}
                  onChange={(e) => setFormUsuario({ ...formUsuario, activo: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Usuario Activo (puede ingresar a la aplicación)
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Autorizar Usuario'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b">
                <tr>
                  <th className="px-4 py-3">Correo</th>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">Rol</th>
                  <th className="px-4 py-3">Empresa</th>
                  <th className="px-4 py-3">Zona</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usuarios.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{u.email}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{u.nombre_completo}</td>
                    <td className="px-4 py-3">
                      <span className="text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">{u.rol}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">{u.empresa_id ? getEmpresaNombre(u.empresa_id) : 'Todas'}</td>
                    <td className="px-4 py-3 text-xs">{u.zona_id ? getZonaNombre(u.zona_id) : 'Todas'}</td>
                    <td className="px-4 py-3">
                      {u.activo ? (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Activo</span>
                      ) : (
                        <span className="text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Inactivo</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button onClick={() => editarUsuario(u)} className="text-indigo-600 hover:text-indigo-900 p-1">
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        onClick={() => eliminarRegistro('usuarios_autorizados', u.id, u.email)}
                        className="text-red-600 hover:text-red-900 p-1"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}