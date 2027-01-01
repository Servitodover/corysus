import React, { useEffect, useMemo, useState } from 'react';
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
  Lock,
  Filter
} from 'lucide-react';

const SUPERADMIN_EMAIL = 'edgardogcz@gmail.com';

const TABS_CONFIG = [
  { id: 'empresas', label: 'Empresas', icon: Building2 },
  { id: 'zonas', label: 'Zonas', icon: MapPin },
  { id: 'contratos', label: 'Contratos', icon: FileText },
  { id: 'cuadrillas', label: 'Cuadrillas', icon: Users },
  { id: 'usuarios', label: 'Usuarios Autorizados', icon: ShieldCheck }
];

const inputClass =
  'w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-blue-500';
const labelClass = 'block text-xs font-semibold text-slate-300 mb-1';
const cardClass = 'bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm';

export default function ModuloConfiguracion({ userEmail, onActualizacionMaestra }) {
  const esSuperAdmin = (userEmail || '').trim().toLowerCase() === SUPERADMIN_EMAIL;

  const [subTab, setSubTab] = useState('contratos');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mensaje, setMensaje] = useState({ tipo: '', texto: '' });

  const [empresas, setEmpresas] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [cuadrillas, setCuadrillas] = useState([]);
  const [usuarios, setUsuarios] = useState([]);

  const [filtroEmpresaId, setFiltroEmpresaId] = useState('');
  const [filtroContratoId, setFiltroContratoId] = useState('');

  const [editId, setEditId] = useState(null);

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
    if (esSuperAdmin) cargarTodo();
  }, [esSuperAdmin]);

  const contratosDisponiblesFiltro = useMemo(() => {
    if (!filtroEmpresaId) return contratos;
    return contratos.filter((c) => c.empresa_id === filtroEmpresaId);
  }, [contratos, filtroEmpresaId]);

  const contratoSeleccionado = useMemo(
    () => contratos.find((c) => c.id === filtroContratoId) || null,
    [contratos, filtroContratoId]
  );

  useEffect(() => {
    if (
      filtroContratoId &&
      contratoSeleccionado &&
      filtroEmpresaId &&
      contratoSeleccionado.empresa_id !== filtroEmpresaId
    ) {
      setFiltroContratoId('');
    }
  }, [filtroEmpresaId, filtroContratoId, contratoSeleccionado]);

  const empresasFiltradas = useMemo(() => {
    if (!filtroEmpresaId) return empresas;
    return empresas.filter((e) => e.id === filtroEmpresaId);
  }, [empresas, filtroEmpresaId]);

  const zonasFiltradas = useMemo(() => {
    let lista = zonas;
    if (filtroEmpresaId) lista = lista.filter((z) => z.empresa_id === filtroEmpresaId);
    if (contratoSeleccionado) lista = lista.filter((z) => z.id === contratoSeleccionado.zona_id);
    return lista;
  }, [zonas, filtroEmpresaId, contratoSeleccionado]);

  const contratosFiltrados = useMemo(() => {
    let lista = contratos;
    if (filtroEmpresaId) lista = lista.filter((c) => c.empresa_id === filtroEmpresaId);
    if (filtroContratoId) lista = lista.filter((c) => c.id === filtroContratoId);
    return lista;
  }, [contratos, filtroEmpresaId, filtroContratoId]);

  const cuadrillasFiltradas = useMemo(() => {
    if (contratoSeleccionado) {
      return cuadrillas.filter((c) => c.zona_id === contratoSeleccionado.zona_id);
    }
    if (filtroEmpresaId) {
      const idsZonasEmpresa = new Set(
        zonas.filter((z) => z.empresa_id === filtroEmpresaId).map((z) => z.id)
      );
      return cuadrillas.filter((c) => idsZonasEmpresa.has(c.zona_id));
    }
    return cuadrillas;
  }, [cuadrillas, zonas, filtroEmpresaId, contratoSeleccionado]);

  const usuariosFiltrados = useMemo(() => {
    let lista = usuarios;
    if (filtroEmpresaId) {
      lista = lista.filter((u) => !u.empresa_id || u.empresa_id === filtroEmpresaId);
    }
    if (contratoSeleccionado) {
      lista = lista.filter((u) => !u.zona_id || u.zona_id === contratoSeleccionado.zona_id);
    }
    return lista;
  }, [usuarios, filtroEmpresaId, contratoSeleccionado]);

  const limpiarFormularios = () => {
    setEditId(null);
    const empBase = filtroEmpresaId || empresas[0]?.id || '';
    const zonaBase = contratoSeleccionado?.zona_id || zonasFiltradas[0]?.id || zonas[0]?.id || '';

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
      empresa_id: empBase,
      codigo_zona: '',
      nombre: '',
      operating_zone_id_oracle: '',
      activa: true
    });
    setFormContrato({
      empresa_id: empBase,
      zona_id: zonaBase,
      numero_contrato: '',
      nombre_contrato: '',
      fecha_inicio: '',
      fecha_fin: '',
      activo: true
    });
    setFormCuadrilla({
      zona_id: zonaBase,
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
      empresa_id: empBase,
      zona_id: contratoSeleccionado?.zona_id || '',
      activo: true
    });
  };

  useEffect(() => {
    if (editId) return;
    const empBase = filtroEmpresaId || empresas[0]?.id || '';
    const zonaBase = contratoSeleccionado?.zona_id || zonasFiltradas[0]?.id || zonas[0]?.id || '';

    setFormZona((prev) => ({ ...prev, empresa_id: empBase }));
    setFormContrato((prev) => ({ ...prev, empresa_id: empBase, zona_id: zonaBase }));
    setFormCuadrilla((prev) => ({ ...prev, zona_id: zonaBase }));
    setFormUsuario((prev) => ({
      ...prev,
      empresa_id: empBase,
      zona_id: contratoSeleccionado?.zona_id || ''
    }));
  }, [filtroEmpresaId, filtroContratoId, contratoSeleccionado, editId, empresas, zonas, zonasFiltradas]);

  const cambiarSubTab = (nuevoTab) => {
    setSubTab(nuevoTab);
    limpiarFormularios();
  };

  if (!esSuperAdmin) {
    return (
      <div className="bg-slate-900 border border-red-800/70 rounded-xl p-8 text-center max-w-xl mx-auto mt-10">
        <Lock className="w-12 h-12 text-red-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-white">Acceso Restringido</h2>
        <p className="text-sm text-slate-300 mt-1">
          El módulo de Configuración Maestra está habilitado exclusivamente para el superadministrador.
        </p>
      </div>
    );
  }

  const notificarCambio = async () => {
    await cargarTodo();
    if (typeof onActualizacionMaestra === 'function') {
      onActualizacionMaestra();
    }
  };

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
      mostrarAlerta('ok', editId ? 'Empresa actualizada.' : 'Empresa creada.');
      limpiarFormularios();
      await notificarCambio();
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

  const guardarZona = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        empresa_id: formZona.empresa_id,
        codigo_zona: formZona.codigo_zona.trim().toUpperCase(),
        nombre: formZona.nombre.trim().toUpperCase(),
        operating_zone_id_oracle:
          formZona.operating_zone_id_oracle !== '' ? Number(formZona.operating_zone_id_oracle) : null,
        activa: Boolean(formZona.activa)
      };
      const { error } = editId
        ? await supabase.from('zonas').update(payload).eq('id', editId)
        : await supabase.from('zonas').insert([payload]);
      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Zona actualizada.' : 'Zona creada.');
      limpiarFormularios();
      await notificarCambio();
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

  const guardarContrato = async (e) => {
    e.preventDefault();
    if (
      formContrato.fecha_inicio &&
      formContrato.fecha_fin &&
      formContrato.fecha_fin < formContrato.fecha_inicio
    ) {
      mostrarAlerta('error', 'La fecha fin contractual no puede ser menor a la fecha de inicio.');
      return;
    }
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
      mostrarAlerta('ok', editId ? 'Contrato actualizado.' : 'Contrato creado.');
      limpiarFormularios();
      await notificarCambio();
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
          formCuadrilla.operating_unit_id_oracle !== ''
            ? Number(formCuadrilla.operating_unit_id_oracle)
            : null,
        activa: Boolean(formCuadrilla.activa)
      };
      const { error } = editId
        ? await supabase.from('cuadrillas').update(payload).eq('id', editId)
        : await supabase.from('cuadrillas').insert([payload]);
      if (error) throw error;
      mostrarAlerta('ok', editId ? 'Cuadrilla actualizada.' : 'Cuadrilla agregada.');
      limpiarFormularios();
      await notificarCambio();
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
      mostrarAlerta('ok', editId ? 'Usuario actualizado.' : 'Usuario autorizado.');
      limpiarFormularios();
      await notificarCambio();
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

  const eliminarRegistro = async (tabla, id, etiqueta) => {
    const confirmar = window.confirm(
      `¿Seguro que deseas eliminar "${etiqueta}" de ${tabla}?\n\nSi tiene registros operativos asociados, desactívalo en lugar de eliminarlo.`
    );
    if (!confirmar) return;
    try {
      const { error } = await supabase.from(tabla).delete().eq('id', id);
      if (error) throw error;
      mostrarAlerta('ok', 'Registro eliminado.');
      if (editId === id) limpiarFormularios();
      if (tabla === 'contratos' && filtroContratoId === id) setFiltroContratoId('');
      if (tabla === 'empresas' && filtroEmpresaId === id) {
        setFiltroEmpresaId('');
        setFiltroContratoId('');
      }
      await notificarCambio();
    } catch (err) {
      mostrarAlerta(
        'error',
        `No se pudo eliminar (tiene registros relacionados; edítalo y desactívalo): ${err.message}`
      );
    }
  };

  const getEmpresaNombre = (id) => {
    const emp = empresas.find((e) => e.id === id);
    return emp ? emp.nombre_comercial || emp.razon_social : '—';
  };

  const getZonaObj = (id) => zonas.find((item) => item.id === id) || null;

  const getZonaNombre = (id) => {
    const z = getZonaObj(id);
    return z ? `${z.nombre} (${z.codigo_zona})` : '—';
  };

  const zonaDelContratoSel = contratoSeleccionado ? getZonaObj(contratoSeleccionado.zona_id) : null;

  return (
    <div className="space-y-6 text-slate-100">
      <div className={`${cardClass} flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-blue-400">
            Administración Maestra • SuperAdmin
          </span>
          <h1 className="text-xl font-bold text-white mt-0.5">
            Empresas, Zonas, Contratos, Cuadrillas y Usuarios Autorizados
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Control de fechas de inicio y fin por contrato comercial y cuadrillas activas para la sincronización de Oracle CEDENAR.
          </p>
        </div>
        <button
          type="button"
          onClick={cargarTodo}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg transition cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar Catálogos
        </button>
      </div>

      {mensaje.texto && (
        <div
          className={`p-3.5 rounded-lg border text-sm font-medium flex items-center justify-between ${
            mensaje.tipo === 'error'
              ? 'bg-red-950/70 border-red-800 text-red-200'
              : 'bg-emerald-950/70 border-emerald-800 text-emerald-200'
          }`}
        >
          <span>{mensaje.texto}</span>
          <button
            type="button"
            onClick={() => setMensaje({ tipo: '', texto: '' })}
            className="text-current opacity-80 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Selector jerárquico: Primero Empresa, luego Contrato */}
      <div className={`${cardClass} space-y-4 border-blue-900/50 bg-slate-900/95`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-300">
            <Filter className="w-4 h-4" />
            Organizar por Empresa y Contrato Comercial
          </div>
          {(filtroEmpresaId || filtroContratoId) && (
            <button
              type="button"
              onClick={() => {
                setFiltroEmpresaId('');
                setFiltroContratoId('');
              }}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Ver todos los registros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>1. Seleccione la Empresa</label>
            <select
              value={filtroEmpresaId}
              onChange={(e) => {
                setFiltroEmpresaId(e.target.value);
                setFiltroContratoId('');
              }}
              className={inputClass}
            >
              <option value="">Todas las empresas ({empresas.length})</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre_comercial || e.razon_social} — NIT {e.nit}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={labelClass}>2. Seleccione el Contrato</label>
            <select
              value={filtroContratoId}
              onChange={(e) => setFiltroContratoId(e.target.value)}
              className={inputClass}
            >
              <option value="">Todos los contratos ({contratosDisponiblesFiltro.length})</option>
              {contratosDisponiblesFiltro.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.numero_contrato} — {c.nombre_contrato} ({c.fecha_inicio} a {c.fecha_fin})
                </option>
              ))}
            </select>
          </div>
        </div>

        {contratoSeleccionado && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-3 border-t border-slate-800 text-xs">
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <span className="text-slate-400 block">Contrato</span>
              <span className="font-mono font-bold text-blue-400 text-sm">
                {contratoSeleccionado.numero_contrato}
              </span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 lg:col-span-2">
              <span className="text-slate-400 block">Objeto / Nombre</span>
              <span className="font-semibold text-white">
                {contratoSeleccionado.nombre_contrato}
              </span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <span className="text-slate-400 block">Empresa / Zona</span>
              <span className="font-semibold text-slate-200 block">
                {getEmpresaNombre(contratoSeleccionado.empresa_id)}
              </span>
              <span className="text-slate-400">
                {zonaDelContratoSel
                  ? `${zonaDelContratoSel.nombre} (Oracle: ${zonaDelContratoSel.operating_zone_id_oracle ?? '—'})`
                  : '—'}
              </span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <span className="text-slate-400 block">Vigencia</span>
              <span className="font-mono text-emerald-400 block">
                {contratoSeleccionado.fecha_inicio}
              </span>
              <span className="font-mono text-slate-300">{contratoSeleccionado.fecha_fin}</span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 flex flex-col justify-between">
              <div>
                <span className="text-slate-400 block">Estado / Cuadrillas</span>
                <span
                  className={
                    contratoSeleccionado.activo
                      ? 'text-emerald-400 font-semibold'
                      : 'text-red-400 font-semibold'
                  }
                >
                  {contratoSeleccionado.activo ? 'Activo' : 'Inactivo'}
                </span>
                <span className="text-slate-400 ml-2">({cuadrillasFiltradas.length} cuadr.)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubTab('contratos');
                  editarContrato(contratoSeleccionado);
                }}
                className="text-blue-400 hover:text-blue-300 font-semibold text-left mt-1 cursor-pointer"
              >
                Editar este contrato →
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 bg-slate-900 p-2 rounded-xl border border-slate-800">
        {TABS_CONFIG.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => cambiarSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {subTab === 'empresas' && (
        <div className="space-y-6">
          <form onSubmit={guardarEmpresa} className={`${cardClass} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editId ? 'Editar Empresa' : 'Nueva Empresa'}
              </h2>
              {editId && (
                <button
                  type="button"
                  onClick={limpiarFormularios}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>NIT *</label>
                <input
                  required
                  value={formEmpresa.nit}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, nit: e.target.value })}
                  placeholder="900123456-1"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Razón Social *</label>
                <input
                  required
                  value={formEmpresa.razon_social}
                  onChange={(e) =>
                    setFormEmpresa({ ...formEmpresa, razon_social: e.target.value })
                  }
                  placeholder="SERVITODO ASOCIADOS S.A.S."
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Nombre Comercial</label>
                <input
                  value={formEmpresa.nombre_comercial}
                  onChange={(e) =>
                    setFormEmpresa({ ...formEmpresa, nombre_comercial: e.target.value })
                  }
                  placeholder="SERVITODO / BGL"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Teléfono</label>
                <input
                  value={formEmpresa.telefono}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, telefono: e.target.value })}
                  placeholder="3001234567"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Dirección</label>
                <input
                  value={formEmpresa.direccion}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, direccion: e.target.value })}
                  placeholder="Dirección principal"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>URL Logo (opcional)</label>
                <input
                  value={formEmpresa.logo_url}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, logo_url: e.target.value })}
                  placeholder="/logo-servitodo.png"
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formEmpresa.activa}
                  onChange={(e) => setFormEmpresa({ ...formEmpresa, activa: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-800 text-blue-500"
                />
                Empresa Activa
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Empresa'}
              </button>
            </div>
          </form>

          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-800/95 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">NIT</th>
                  <th className="p-3">Razón Social</th>
                  <th className="p-3">Nombre Comercial</th>
                  <th className="p-3">Teléfono</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {empresasFiltradas.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono text-slate-200">{emp.nit}</td>
                    <td className="p-3 font-semibold text-white">{emp.razon_social}</td>
                    <td className="p-3 text-slate-300">{emp.nombre_comercial || '—'}</td>
                    <td className="p-3 text-slate-300">{emp.telefono || '—'}</td>
                    <td className="p-3">
                      {emp.activa ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Activa
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-400">
                          <XCircle className="w-3.5 h-3.5" /> Inactiva
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => editarEmpresa(emp)}
                        className="text-blue-400 hover:text-blue-300 p-1 cursor-pointer"
                        title="Editar"
                      >
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => eliminarRegistro('empresas', emp.id, emp.razon_social)}
                        className="text-red-400 hover:text-red-300 p-1 cursor-pointer"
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

      {subTab === 'zonas' && (
        <div className="space-y-6">
          <form onSubmit={guardarZona} className={`${cardClass} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editId ? 'Editar Zona' : 'Nueva Zona Operativa'}
              </h2>
              {editId && (
                <button
                  type="button"
                  onClick={limpiarFormularios}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className={labelClass}>Empresa *</label>
                <select
                  required
                  value={formZona.empresa_id}
                  onChange={(e) => setFormZona({ ...formZona, empresa_id: e.target.value })}
                  className={inputClass}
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
                <label className={labelClass}>Código Zona *</label>
                <input
                  required
                  value={formZona.codigo_zona}
                  onChange={(e) => setFormZona({ ...formZona, codigo_zona: e.target.value })}
                  placeholder="ZONA_PASTO"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Nombre Zona *</label>
                <input
                  required
                  value={formZona.nombre}
                  onChange={(e) => setFormZona({ ...formZona, nombre: e.target.value })}
                  placeholder="ZONA PASTO"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>ID Zona Oracle</label>
                <input
                  type="number"
                  value={formZona.operating_zone_id_oracle}
                  onChange={(e) =>
                    setFormZona({ ...formZona, operating_zone_id_oracle: e.target.value })
                  }
                  placeholder="Ej: 332"
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formZona.activa}
                  onChange={(e) => setFormZona({ ...formZona, activa: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-800 text-blue-500"
                />
                Zona Activa
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Zona'}
              </button>
            </div>
          </form>

          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-800/95 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">Empresa</th>
                  <th className="p-3">Código</th>
                  <th className="p-3">Nombre</th>
                  <th className="p-3">ID Oracle</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {zonasFiltradas.map((z) => (
                  <tr key={z.id} className="hover:bg-slate-800/40">
                    <td className="p-3 text-slate-200">{getEmpresaNombre(z.empresa_id)}</td>
                    <td className="p-3 font-mono text-slate-300">{z.codigo_zona}</td>
                    <td className="p-3 font-semibold text-white">{z.nombre}</td>
                    <td className="p-3 font-mono text-blue-400">
                      {z.operating_zone_id_oracle ?? '—'}
                    </td>
                    <td className="p-3">
                      <span
                        className={
                          z.activa ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'
                        }
                      >
                        {z.activa ? 'Activa' : 'Inactiva'}
                      </span>
                    </td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => editarZona(z)}
                        className="text-blue-400 hover:text-blue-300 p-1 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => eliminarRegistro('zonas', z.id, z.nombre)}
                        className="text-red-400 hover:text-red-300 p-1 cursor-pointer"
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

      {subTab === 'contratos' && (
        <div className="space-y-6">
          <form onSubmit={guardarContrato} className={`${cardClass} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editId ? 'Editar Contrato' : 'Nuevo Contrato'}
              </h2>
              {editId && (
                <button
                  type="button"
                  onClick={limpiarFormularios}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Empresa *</label>
                <select
                  required
                  value={formContrato.empresa_id}
                  onChange={(e) =>
                    setFormContrato({ ...formContrato, empresa_id: e.target.value, zona_id: '' })
                  }
                  className={inputClass}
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
                <label className={labelClass}>Zona *</label>
                <select
                  required
                  value={formContrato.zona_id}
                  onChange={(e) => setFormContrato({ ...formContrato, zona_id: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Seleccione zona...</option>
                  {zonas
                    .filter(
                      (z) => !formContrato.empresa_id || z.empresa_id === formContrato.empresa_id
                    )
                    .map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nombre} ({z.codigo_zona})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Número de Contrato *</label>
                <input
                  required
                  value={formContrato.numero_contrato}
                  onChange={(e) =>
                    setFormContrato({ ...formContrato, numero_contrato: e.target.value })
                  }
                  placeholder="751-2026"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div className="md:col-span-3">
                <label className={labelClass}>Nombre / Objeto del Contrato *</label>
                <input
                  required
                  value={formContrato.nombre_contrato}
                  onChange={(e) =>
                    setFormContrato({ ...formContrato, nombre_contrato: e.target.value })
                  }
                  placeholder="SUSPENSIONES, RECONEXIONES Y RECUPERACIÓN DE CARTERA"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Fecha Inicio Extracción *</label>
                <input
                  type="date"
                  required
                  value={formContrato.fecha_inicio}
                  onChange={(e) => setFormContrato({ ...formContrato, fecha_inicio: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Fecha Fin Contractual *</label>
                <input
                  type="date"
                  required
                  value={formContrato.fecha_fin}
                  onChange={(e) => setFormContrato({ ...formContrato, fecha_fin: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formContrato.activo}
                  onChange={(e) => setFormContrato({ ...formContrato, activo: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-800 text-blue-500"
                />
                Contrato Activo
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Contrato'}
              </button>
            </div>
          </form>

          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-800/95 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">Empresa</th>
                  <th className="p-3">Zona</th>
                  <th className="p-3">Contrato</th>
                  <th className="p-3">Nombre</th>
                  <th className="p-3">Fecha Inicio</th>
                  <th className="p-3">Fecha Fin</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {contratosFiltrados.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setFiltroEmpresaId(c.empresa_id);
                      setFiltroContratoId(c.id);
                    }}
                    className={`cursor-pointer hover:bg-slate-800/40 ${
                      filtroContratoId === c.id ? 'bg-blue-950/30' : ''
                    }`}
                  >
                    <td className="p-3 text-slate-200">{getEmpresaNombre(c.empresa_id)}</td>
                    <td className="p-3 text-slate-300">{getZonaNombre(c.zona_id)}</td>
                    <td className="p-3 font-mono font-bold text-blue-400">{c.numero_contrato}</td>
                    <td className="p-3 max-w-xs truncate text-slate-200" title={c.nombre_contrato}>
                      {c.nombre_contrato}
                    </td>
                    <td className="p-3 font-mono text-emerald-400 font-semibold">
                      {c.fecha_inicio}
                    </td>
                    <td className="p-3 font-mono text-slate-300">{c.fecha_fin}</td>
                    <td className="p-3">
                      <span
                        className={
                          c.activo ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'
                        }
                      >
                        {c.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="p-3 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => editarContrato(c)}
                        className="text-blue-400 hover:text-blue-300 p-1 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => eliminarRegistro('contratos', c.id, c.numero_contrato)}
                        className="text-red-400 hover:text-red-300 p-1 cursor-pointer"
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

      {subTab === 'cuadrillas' && (
        <div className="space-y-6">
          <form onSubmit={guardarCuadrilla} className={`${cardClass} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editId ? 'Editar Cuadrilla' : 'Agregar Cuadrilla'}
              </h2>
              {editId && (
                <button
                  type="button"
                  onClick={limpiarFormularios}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className={labelClass}>Zona *</label>
                <select
                  required
                  value={formCuadrilla.zona_id}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, zona_id: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Seleccione zona...</option>
                  {zonasFiltradas.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.nombre} ({getEmpresaNombre(z.empresa_id)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Código Cuadrilla *</label>
                <input
                  required
                  value={formCuadrilla.codigo_cuadrilla}
                  onChange={(e) =>
                    setFormCuadrilla({ ...formCuadrilla, codigo_cuadrilla: e.target.value })
                  }
                  placeholder="CUAD-01"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Nombre Cuadrilla *</label>
                <input
                  required
                  value={formCuadrilla.nombre}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, nombre: e.target.value })}
                  placeholder="CUADRILLA TUMACO 01"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>ID Unidad Oracle *</label>
                <input
                  type="number"
                  required
                  value={formCuadrilla.operating_unit_id_oracle}
                  onChange={(e) =>
                    setFormCuadrilla({ ...formCuadrilla, operating_unit_id_oracle: e.target.value })
                  }
                  placeholder="Ej: 4521"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Nombre Líder</label>
                <input
                  value={formCuadrilla.lider_nombre}
                  onChange={(e) =>
                    setFormCuadrilla({ ...formCuadrilla, lider_nombre: e.target.value })
                  }
                  placeholder="Nombre del líder"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Cédula Líder</label>
                <input
                  value={formCuadrilla.lider_cedula}
                  onChange={(e) =>
                    setFormCuadrilla({
                      ...formCuadrilla,
                      lider_cedula: e.target.value.replace(/\D/g, '')
                    })
                  }
                  placeholder="Solo números"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Placa Vehículo</label>
                <input
                  value={formCuadrilla.placa_vehiculo}
                  onChange={(e) =>
                    setFormCuadrilla({ ...formCuadrilla, placa_vehiculo: e.target.value })
                  }
                  placeholder="ABC123"
                  className={`${inputClass} uppercase`}
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formCuadrilla.activa}
                  onChange={(e) => setFormCuadrilla({ ...formCuadrilla, activa: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-800 text-blue-500"
                />
                Cuadrilla Activa
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Agregar Cuadrilla'}
              </button>
            </div>
          </form>

          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-800/95 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">Zona</th>
                  <th className="p-3">Código</th>
                  <th className="p-3">Nombre</th>
                  <th className="p-3">ID Oracle</th>
                  <th className="p-3">Líder</th>
                  <th className="p-3">Placa</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {cuadrillasFiltradas.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="p-3 text-slate-200">{getZonaNombre(c.zona_id)}</td>
                    <td className="p-3 font-mono text-slate-300">{c.codigo_cuadrilla}</td>
                    <td className="p-3 font-semibold text-white">{c.nombre}</td>
                    <td className="p-3 font-mono font-bold text-blue-400">
                      {c.operating_unit_id_oracle ?? '—'}
                    </td>
                    <td className="p-3 text-slate-300">
                      {c.lider_nombre || '—'} {c.lider_cedula ? `(${c.lider_cedula})` : ''}
                    </td>
                    <td className="p-3 font-mono text-slate-300">{c.placa_vehiculo || '—'}</td>
                    <td className="p-3">
                      <span
                        className={
                          c.activa ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'
                        }
                      >
                        {c.activa ? 'Activa' : 'Inactiva'}
                      </span>
                    </td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => editarCuadrilla(c)}
                        className="text-blue-400 hover:text-blue-300 p-1 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => eliminarRegistro('cuadrillas', c.id, c.nombre)}
                        className="text-red-400 hover:text-red-300 p-1 cursor-pointer"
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

      {subTab === 'usuarios' && (
        <div className="space-y-6">
          <form onSubmit={guardarUsuario} className={`${cardClass} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {editId ? 'Editar Usuario Autorizado' : 'Autorizar Nuevo Usuario'}
              </h2>
              {editId && (
                <button
                  type="button"
                  onClick={limpiarFormularios}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Correo Google (Email) *</label>
                <input
                  type="email"
                  required
                  value={formUsuario.email}
                  onChange={(e) => setFormUsuario({ ...formUsuario, email: e.target.value })}
                  placeholder="usuario@gmail.com"
                  className={`${inputClass} lowercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Nombre Completo *</label>
                <input
                  required
                  value={formUsuario.nombre_completo}
                  onChange={(e) =>
                    setFormUsuario({ ...formUsuario, nombre_completo: e.target.value })
                  }
                  placeholder="NOMBRE COMPLETO"
                  className={`${inputClass} uppercase`}
                />
              </div>
              <div>
                <label className={labelClass}>Rol *</label>
                <select
                  required
                  value={formUsuario.rol}
                  onChange={(e) => setFormUsuario({ ...formUsuario, rol: e.target.value })}
                  className={inputClass}
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="COORDINADOR">COORDINADOR</option>
                  <option value="OPERADOR">OPERADOR</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Empresa Asignada</label>
                <select
                  value={formUsuario.empresa_id}
                  onChange={(e) =>
                    setFormUsuario({ ...formUsuario, empresa_id: e.target.value, zona_id: '' })
                  }
                  className={inputClass}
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
                <label className={labelClass}>Zona Asignada</label>
                <select
                  value={formUsuario.zona_id}
                  onChange={(e) => setFormUsuario({ ...formUsuario, zona_id: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Todas las zonas</option>
                  {zonas
                    .filter(
                      (z) => !formUsuario.empresa_id || z.empresa_id === formUsuario.empresa_id
                    )
                    .map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nombre}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formUsuario.activo}
                  onChange={(e) => setFormUsuario({ ...formUsuario, activo: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-800 text-blue-500"
                />
                Usuario Activo
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {editId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editId ? 'Guardar Cambios' : 'Autorizar Usuario'}
              </button>
            </div>
          </form>

          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-800/95 text-slate-300 uppercase">
                <tr>
                  <th className="p-3">Correo</th>
                  <th className="p-3">Nombre</th>
                  <th className="p-3">Rol</th>
                  <th className="p-3">Empresa</th>
                  <th className="p-3">Zona</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {usuariosFiltrados.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono font-semibold text-white">{u.email}</td>
                    <td className="p-3 text-slate-200">{u.nombre_completo}</td>
                    <td className="p-3">
                      <span className="font-bold px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800">
                        {u.rol}
                      </span>
                    </td>
                    <td className="p-3 text-slate-300">
                      {u.empresa_id ? getEmpresaNombre(u.empresa_id) : 'Todas'}
                    </td>
                    <td className="p-3 text-slate-300">
                      {u.zona_id ? getZonaNombre(u.zona_id) : 'Todas'}
                    </td>
                    <td className="p-3">
                      <span
                        className={
                          u.activo ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'
                        }
                      >
                        {u.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => editarUsuario(u)}
                        className="text-blue-400 hover:text-blue-300 p-1 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4 inline" />
                      </button>
                      <button
                        type="button"
                        onClick={() => eliminarRegistro('usuarios_autorizados', u.id, u.email)}
                        className="text-red-400 hover:text-red-300 p-1 cursor-pointer"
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
