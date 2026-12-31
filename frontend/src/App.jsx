import { useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabaseClient';
import * as XLSX from 'xlsx';
import ModuloP005 from './components/ModuloP005';
import ModuloSectorizacionFT005 from './components/ModuloSectorizacionFT005';
import ModuloFoliacion from './components/ModuloFoliacion';
import ModuloCustodiaElementos from './components/ModuloCustodiaElementos';
import ModuloCruceReconexiones from './components/ModuloCruceReconexiones';
import DashboardCartera from './components/DashboardCartera';
import DashboardEfectividad from './components/DashboardEfectividad';
import ModuloConfiguracion from './components/ModuloConfiguracion';
import ModuloCarteraPDF from './components/ModuloCarteraPDF';
import ModuloInformesActa from './components/ModuloInformesActa';
import {
  Building2,
  MapPin,
  LogOut,
  FileText,
  PackageCheck,
  AlertTriangle,
  RefreshCw,
  ClipboardList,
  Search,
  FileSpreadsheet,
  RotateCcw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  BarChart3,
  Layers,
  GitCompare,
  Users,
  Settings,
  Phone
} from 'lucide-react';

const SUPERADMIN_EMAIL = 'edgardogcz@gmail.com';
const BOGOTA_TZ = 'America/Bogota';

const formatoCOP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
});

const COLUMNAS_ORDENES = [
  { key: 'order_id', label: 'Orden', tipo: 'number' },
  { key: 'contrato', label: 'Contrato', tipo: 'number' },
  { key: 'periodo_factura', label: 'Período', tipo: 'string' },
  { key: 'direccion', label: 'Dirección', tipo: 'string' },
  { key: 'zona_geografica', label: 'Zona Geográfica', tipo: 'string' },
  { key: 'desunidad', label: 'Cuadrilla', tipo: 'string' },
  { key: 'nombre_tecnico', label: 'Técnico', tipo: 'string' },
  { key: 'actividad_folio', label: 'Actividad', tipo: 'string' },
  { key: 'estado_orden', label: 'Estado', tipo: 'string' },
  { key: 'estado_causal', label: 'Causalidad', tipo: 'string' },
  { key: 'valor_deuda', label: 'Valor Deuda', tipo: 'number' },
  { key: 'saldo_mora', label: 'Saldo en Mora', tipo: 'number' },
  { key: 'valor_pago', label: 'Valor Pago', tipo: 'number' },
  { key: 'fecha_pago', label: 'Fecha Pago', tipo: 'date' },
  { key: 'fecha_asignacion', label: 'Asignación', tipo: 'date' },
  { key: 'fecha_legalizacion', label: 'Legalización', tipo: 'date' }
];

function obtenerPeriodoActualBogota() {
  const partes = new Intl.DateTimeFormat('es-CO', {
    timeZone: BOGOTA_TZ,
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(new Date());
  const mes = partes.find((p) => p.type === 'month')?.value || '12';
  const anio = partes.find((p) => p.type === 'year')?.value || '2026';
  return `${mes} ${anio}`;
}

function normalizarPeriodoMmYyyy(raw) {
  if (!raw) return '';
  const limpio = String(raw).trim().replace(/\s+/g, ' ');
  const mMesAnio = /^(\d{1,2})[\s\/\-](\d{4})$/.exec(limpio);
  if (mMesAnio) return `${mMesAnio[1].padStart(2, '0')} ${mMesAnio[2]}`;
  const mAnioMes = /^(\d{4})[\s\/\-](\d{1,2})$/.exec(limpio);
  if (mAnioMes) return `${mAnioMes[2].padStart(2, '0')} ${mAnioMes[1]}`;
  return limpio.toUpperCase();
}

function compararPeriodoDesc(a, b) {
  const parse = (p) => {
    const m = /^(\d{2})\s+(\d{4})$/.exec(String(p || '').trim());
    return m ? Number(m[2]) * 100 + Number(m[1]) : -1;
  };
  const va = parse(a);
  const vb = parse(b);
  if (va !== vb) return vb - va;
  return String(b || '').localeCompare(String(a || ''), 'es');
}

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function esReconexionOrden(o) {
  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  return (
    folio.includes('RECO') ||
    desc.includes('RECO') ||
    folio.includes('RECONEX') ||
    desc.includes('RECONEX')
  );
}

function esOrdenSuspensionOVisita(o) {
  const est = normalizarTexto(o?.estado_orden);
  const cau = normalizarTexto(o?.estado_causal);
  if (est.includes('ANUL') || cau.includes('ANULAD')) return false;
  if (esReconexionOrden(o)) return false;

  const combinado = `${normalizarTexto(o?.actividad_folio)} ${normalizarTexto(o?.actividad_desc)}`;
  return (
    combinado.includes('SUSPEN') ||
    combinado.includes('SEGUIM') ||
    combinado.includes('VISITA') ||
    combinado.includes('RECUPE')
  );
}

function obtenerTecnicoVisible(o) {
  const nom = String(o?.nombre_tecnico || '').trim();
  if (nom) return nom;
  const usr = String(o?.usuario_legaliza || '').trim();
  if (usr) return usr;
  if (o?.cod_tecnico !== null && o?.cod_tecnico !== undefined && String(o.cod_tecnico).trim() !== '') {
    return `COD. ${String(o.cod_tecnico).trim()}`;
  }
  return '';
}

function agruparConteosOrdenes(lista, selector) {
  const mapa = new Map();
  for (const item of lista) {
    const clave = String(selector(item) || 'SIN DATO').trim() || 'SIN DATO';
    mapa.set(clave, (mapa.get(clave) || 0) + 1);
  }
  return Array.from(mapa.entries())
    .map(([etiqueta, cantidad]) => ({ etiqueta, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad || a.etiqueta.localeCompare(b.etiqueta, 'es'));
}

export default function App() {
  const periodoActual = useMemo(() => obtenerPeriodoActualBogota(), []);

  const [session, setSession] = useState(null);
  const [contexto, setContexto] = useState(null);
  const [zonaActiva, setZonaActiva] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [errorAuth, setErrorAuth] = useState('');
  const [tab, setTab] = useState('ordenes');

  const [ordenes, setOrdenes] = useState([]);
  const [totalEnBd, setTotalEnBd] = useState(0);
  const [alertasReconexion, setAlertasReconexion] = useState([]);

  const [filtroTexto, setFiltroTexto] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState(() => obtenerPeriodoActualBogota());
  const [filtroContrato, setFiltroContrato] = useState('TODOS');
  const [filtroCuadrilla, setFiltroCuadrilla] = useState('TODAS');
  const [filtroTecnico, setFiltroTecnico] = useState('TODOS');
  const [filtroZonaGeo, setFiltroZonaGeo] = useState('TODAS');
  const [filtroActividad, setFiltroActividad] = useState('TODAS');
  const [filtroEstado, setFiltroEstado] = useState('TODOS');
  const [filtroCausal, setFiltroCausal] = useState('TODAS');
  const [asigDesde, setAsigDesde] = useState('');
  const [asigHasta, setAsigHasta] = useState('');
  const [legDesde, setLegDesde] = useState('');
  const [legHasta, setLegHasta] = useState('');
  const [soloPendienteLeg, setSoloPendienteLeg] = useState(false);

  const [ordenColumna, setOrdenColumna] = useState({
    key: 'fecha_asignacion',
    dir: 'desc'
  });

  const correoUsuario = (
    session?.user?.email ||
    contexto?.usuario?.email ||
    ''
  )
    .trim()
    .toLowerCase();

  const esSuperAdmin = correoUsuario === SUPERADMIN_EMAIL;

  const empresaActiva = useMemo(
    () => ({
      nombre: zonaActiva?.empresa_nombre || '',
      nit: zonaActiva?.nit || '',
      logo_url: zonaActiva?.logo_url || ''
    }),
    [zonaActiva]
  );

  const nombreUsuarioConectado =
    contexto?.usuario?.nombre ||
    session?.user?.user_metadata?.full_name ||
    session?.user?.email ||
    'USUARIO CONECTADO';

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) cargarContexto();
      else setLoading(false);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) cargarContexto();
      else {
        setContexto(null);
        setZonaActiva(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (tab === 'configuracion' && !esSuperAdmin) {
      setTab('ordenes');
    }
  }, [tab, esSuperAdmin]);

  async function cargarContexto() {
    setLoading(true);
    setErrorAuth('');
    const { data, error } = await supabase.rpc('obtener_contexto_usuario');
    if (error || !data?.autorizado) {
      setErrorAuth('Tu correo de Gmail no está autorizado o se encuentra inactivo en el sistema.');
      await supabase.auth.signOut();
      setLoading(false);
      return;
    }
    setContexto(data);
    if (data.zonas_disponibles?.length > 0) {
      setZonaActiva(data.zonas_disponibles[0]);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (!zonaActiva?.zona_id) return;
    setFiltroPeriodo(periodoActual);
    setFiltroContrato('TODOS');
    cargarDatosZona(zonaActiva.zona_id);
  }, [zonaActiva?.zona_id, periodoActual]);

  async function cargarTodasOrdenesZona(zonaId) {
    const todas = [];
    const tamPagina = 1000;
    let desde = 0;
    let seguir = true;

    while (seguir) {
      const { data, error } = await supabase
        .from('ordenes_operativas')
        .select('*')
        .eq('zona_id', zonaId)
        .order('order_id', { ascending: true })
        .range(desde, desde + tamPagina - 1);

      if (error) throw error;

      if (data && data.length > 0) {
        todas.push(...data);
        desde += tamPagina;
        if (data.length < tamPagina) seguir = false;
      } else {
        seguir = false;
      }
    }

    return todas;
  }

  async function cargarDatosZona(zonaId) {
    if (!zonaId) return;
    setCargandoDatos(true);
    try {
      const [resOrdenes, resCount, resAlertas] = await Promise.allSettled([
        cargarTodasOrdenesZona(zonaId),
        supabase
          .from('ordenes_operativas')
          .select('*', { count: 'exact', head: true })
          .eq('zona_id', zonaId),
        supabase.rpc('alertas_elementos_para_reconexion', { p_zona_id: zonaId })
      ]);

      const listaOrdenes =
        resOrdenes.status === 'fulfilled' ? resOrdenes.value || [] : [];

      const conteoExacto =
        resCount.status === 'fulfilled' && !resCount.value.error && resCount.value.count !== null
          ? resCount.value.count
          : listaOrdenes.length;

      const listaAlertas =
        resAlertas.status === 'fulfilled' && !resAlertas.value.error
          ? resAlertas.value.data || []
          : [];

      setOrdenes(listaOrdenes);
      setTotalEnBd(conteoExacto);
      setAlertasReconexion(listaAlertas);
    } finally {
      setCargandoDatos(false);
    }
  }

  async function loginGoogle() {
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin }
    });
  }

  const totalAnuladasZona = useMemo(
    () =>
      ordenes.filter((o) => {
        const est = String(o.estado_orden || '').toUpperCase();
        const cau = String(o.estado_causal || '').toUpperCase();
        return est.includes('ANUL') || cau.includes('ANULAD');
      }).length,
    [ordenes]
  );

  const opcionesPeriodo = useMemo(() => {
    const set = new Set([periodoActual]);
    for (const o of ordenes) {
      const per = normalizarPeriodoMmYyyy(o?.periodo_factura);
      if (per) set.add(per);
    }
    return ['TODAS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [ordenes, periodoActual]);

  const opcionesContrato = useMemo(() => {
    const set = new Set();
    for (const o of ordenes) {
      if (o?.contrato !== null && o?.contrato !== undefined && String(o.contrato).trim() !== '') {
        set.add(String(o.contrato).trim());
      }
    }
    return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))];
  }, [ordenes]);

  const opcionesCuadrilla = useMemo(() => {
    const valores = new Set(
      ordenes.map((o) => (o.desunidad || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  const opcionesTecnico = useMemo(() => {
    const valores = new Set(
      ordenes.map((o) => obtenerTecnicoVisible(o)).filter(Boolean)
    );
    return ['TODOS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  const opcionesZonaGeo = useMemo(() => {
    const valores = new Set(
      ordenes.map((o) => (o.zona_geografica || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  const opcionesActividad = useMemo(() => {
    const valores = new Set(
      ordenes.map((o) => (o.actividad_folio || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  const opcionesEstado = useMemo(() => {
    const valores = new Set(
      ordenes.map((o) => (o.estado_orden || '').trim()).filter(Boolean)
    );
    return ['TODOS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  const opcionesCausal = useMemo(() => {
    const valores = new Set(
      ordenes.map((o) => (o.estado_causal || '').trim()).filter(Boolean)
    );
    return ['TODOS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenes]);

  function toggleOrdenColumna(key) {
    setOrdenColumna((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc'
    }));
  }

  function limpiarFiltros() {
    setFiltroTexto('');
    setFiltroPeriodo(periodoActual);
    setFiltroContrato('TODOS');
    setFiltroCuadrilla('TODAS');
    setFiltroTecnico('TODOS');
    setFiltroZonaGeo('TODAS');
    setFiltroActividad('TODAS');
    setFiltroEstado('TODOS');
    setFiltroCausal('TODAS');
    setAsigDesde('');
    setAsigHasta('');
    setLegDesde('');
    setLegHasta('');
    setSoloPendienteLeg(false);
  }

  const ordenesProcesadas = useMemo(() => {
    const q = filtroTexto.trim().toLowerCase();
    const dAsigDesde = asigDesde ? new Date(`${asigDesde}T00:00:00-05:00`).getTime() : null;
    const dAsigHasta = asigHasta ? new Date(`${asigHasta}T23:59:59.999-05:00`).getTime() : null;
    const dLegDesde = legDesde ? new Date(`${legDesde}T00:00:00-05:00`).getTime() : null;
    const dLegHasta = legHasta ? new Date(`${legHasta}T23:59:59.999-05:00`).getTime() : null;

    const filtradas = ordenes.filter((o) => {
      const tecVisible = obtenerTecnicoVisible(o);

      if (filtroPeriodo !== 'TODAS') {
        const per = normalizarPeriodoMmYyyy(o?.periodo_factura);
        if (per !== filtroPeriodo) return false;
      }

      if (filtroContrato !== 'TODOS' && String(o?.contrato || '').trim() !== filtroContrato) {
        return false;
      }

      if (q) {
        const coincide =
          String(o.order_id ?? '').trim().toLowerCase().includes(q) ||
          String(o.contrato ?? '').trim().toLowerCase().includes(q) ||
          String(o.producto ?? '').trim().toLowerCase().includes(q) ||
          normalizarPeriodoMmYyyy(o.periodo_factura).toLowerCase().includes(q) ||
          (o.direccion || '').toLowerCase().includes(q) ||
          (o.zona_geografica || '').toLowerCase().includes(q) ||
          (o.desunidad || '').toLowerCase().includes(q) ||
          tecVisible.toLowerCase().includes(q) ||
          (o.actividad_folio || '').toLowerCase().includes(q) ||
          (o.estado_orden || '').toLowerCase().includes(q) ||
          (o.estado_causal || '').toLowerCase().includes(q);
        if (!coincide) return false;
      }

      if (filtroCuadrilla !== 'TODAS' && (o.desunidad || '').trim() !== filtroCuadrilla) {
        return false;
      }

      if (filtroTecnico !== 'TODOS' && tecVisible !== filtroTecnico) {
        return false;
      }

      if (filtroZonaGeo !== 'TODAS' && (o.zona_geografica || '').trim() !== filtroZonaGeo) {
        return false;
      }

      if (filtroActividad !== 'TODAS' && (o.actividad_folio || '').trim() !== filtroActividad) {
        return false;
      }

      if (filtroEstado !== 'TODOS' && (o.estado_orden || '').trim() !== filtroEstado) {
        return false;
      }

      if (filtroCausal !== 'TODAS' && (o.estado_causal || '').trim() !== filtroCausal) {
        return false;
      }

      const tAsig = o.fecha_asignacion ? new Date(o.fecha_asignacion).getTime() : null;
      if (dAsigDesde !== null && (tAsig === null || tAsig < dAsigDesde)) return false;
      if (dAsigHasta !== null && (tAsig === null || tAsig > dAsigHasta)) return false;

      const tLeg = o.fecha_legalizacion ? new Date(o.fecha_legalizacion).getTime() : null;
      if (soloPendienteLeg && tLeg !== null) return false;
      if (dLegDesde !== null && (tLeg === null || tLeg < dLegDesde)) return false;
      if (dLegHasta !== null && (tLeg === null || tLeg > dLegHasta)) return false;

      return true;
    });

    const colDef =
      COLUMNAS_ORDENES.find((c) => c.key === ordenColumna.key) || COLUMNAS_ORDENES[0];
    const factor = ordenColumna.dir === 'asc' ? 1 : -1;

    return [...filtradas].sort((a, b) => {
      if (colDef.key === 'periodo_factura') {
        return (
          compararPeriodoDesc(
            normalizarPeriodoMmYyyy(a.periodo_factura),
            normalizarPeriodoMmYyyy(b.periodo_factura)
          ) * factor
        );
      }

      const valA = colDef.key === 'nombre_tecnico' ? obtenerTecnicoVisible(a) : a[colDef.key];
      const valB = colDef.key === 'nombre_tecnico' ? obtenerTecnicoVisible(b) : b[colDef.key];

      if (colDef.tipo === 'number') {
        return ((Number(valA) || 0) - (Number(valB) || 0)) * factor;
      }

      if (colDef.tipo === 'date') {
        const timeA = valA ? new Date(valA).getTime() : null;
        const timeB = valB ? new Date(valB).getTime() : null;
        if (timeA === null && timeB === null) return 0;
        if (timeA === null) return 1;
        if (timeB === null) return -1;
        return (timeA - timeB) * factor;
      }

      return (
        String(valA || '').localeCompare(String(valB || ''), 'es', {
          sensitivity: 'base'
        }) * factor
      );
    });
  }, [
    ordenes,
    filtroPeriodo,
    filtroContrato,
    filtroTexto,
    filtroCuadrilla,
    filtroTecnico,
    filtroZonaGeo,
    filtroActividad,
    filtroEstado,
    filtroCausal,
    asigDesde,
    asigHasta,
    legDesde,
    legHasta,
    soloPendienteLeg,
    ordenColumna
  ]);

  const resumenOrdenesFiltradas = useMemo(() => {
    const pendientesLeg = ordenesProcesadas.filter((o) => !o.fecha_legalizacion).length;
    const legalizadas = ordenesProcesadas.length - pendientesLeg;
    const totalDeuda = ordenesProcesadas.reduce(
      (acc, o) => acc + (esReconexionOrden(o) ? 0 : Number(o.valor_deuda) || 0),
      0
    );
    const totalMora = ordenesProcesadas.reduce(
      (acc, o) => acc + (esReconexionOrden(o) ? 0 : Number(o.saldo_mora) || 0),
      0
    );
    const totalPagos = ordenesProcesadas.reduce(
      (acc, o) => acc + (esReconexionOrden(o) ? 0 : Number(o.valor_pago) || 0),
      0
    );

    return {
      total: ordenesProcesadas.length,
      pendientesLeg,
      legalizadas,
      totalDeuda,
      totalMora,
      totalPagos,
      porZonaGeo: agruparConteosOrdenes(ordenesProcesadas, (o) => o.zona_geografica),
      porEstado: agruparConteosOrdenes(ordenesProcesadas, (o) => o.estado_orden),
      porActividad: agruparConteosOrdenes(ordenesProcesadas, (o) => o.actividad_folio),
      porCuadrilla: agruparConteosOrdenes(ordenesProcesadas, (o) => o.desunidad),
      porCausal: agruparConteosOrdenes(ordenesProcesadas, (o) => o.estado_causal)
    };
  }, [ordenesProcesadas]);

  function exportarOrdenesExcel() {
    const filas = ordenesProcesadas.map((o, idx) => {
      const esRec = esReconexionOrden(o);
      const pagoNeto = esRec ? 0 : Number(o.valor_pago) || 0;
      const fechaPagoRef = o.fecha_pago || o.fecha_aplicacion;

      return {
        ITEM: idx + 1,
        ORDEN: o.order_id ?? '',
        CONTRATO: o.contrato ?? '',
        PRODUCTO: o.producto ?? '',
        PERIODO_FACTURA: normalizarPeriodoMmYyyy(o.periodo_factura),
        DIRECCION: o.direccion ?? '',
        BARRIO: o.barrio ?? '',
        ZONA_GEOGRAFICA: o.zona_geografica ?? '',
        CUADRILLA: o.desunidad ?? '',
        TECNICO: obtenerTecnicoVisible(o),
        ACTIVIDAD: o.actividad_folio ?? '',
        ESTADO: o.estado_orden ?? '',
        CAUSALIDAD: o.estado_causal ?? '',
        VALOR_DEUDA: esRec ? 0 : o.valor_deuda !== null && o.valor_deuda !== undefined ? Number(o.valor_deuda) : '',
        SALDO_MORA: esRec ? 0 : o.saldo_mora !== null && o.saldo_mora !== undefined ? Number(o.saldo_mora) : '',
        VALOR_PAGO: pagoNeto,
        VALOR_FINANCIADO: esRec ? 0 : Number(o.valor_financiado) || 0,
        FECHA_PAGO: fechaPagoRef ? new Date(fechaPagoRef).toLocaleDateString('es-CO') : '',
        FECHA_ASIGNACION: o.fecha_asignacion
          ? new Date(o.fecha_asignacion).toLocaleDateString('es-CO')
          : '',
        FECHA_LEGALIZACION: o.fecha_legalizacion
          ? new Date(o.fecha_legalizacion).toLocaleDateString('es-CO')
          : 'Pendiente'
      };
    });

    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ordenes_CEDENAR');

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .toUpperCase();
    const perSlug = filtroPeriodo === 'TODAS' ? 'HISTORICO' : filtroPeriodo.replace(/\s+/g, '_');
    const hoy = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `ORDENES_CEDENAR_${zonaSlug}_${perSlug}_${hoy}.xlsx`);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200">
        Cargando sesión operativa...
      </div>
    );
  }

  if (!session || !contexto) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-slate-950 px-4">
        <div className="flex-1 flex items-center justify-center py-8">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl">
            <h1 className="text-2xl font-bold text-white mb-2">CORYSUS Operaciones</h1>
            <p className="text-slate-400 text-sm mb-6">
              Control de Cortes, Reconexiones, Actas FT-OP-005, Foliación y Custodia de Elementos
            </p>
            {errorAuth && (
              <div className="mb-4 p-3 rounded-lg bg-red-950/60 border border-red-800 text-red-300 text-xs">
                {errorAuth}
              </div>
            )}
            <button
              onClick={loginGoogle}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl transition cursor-pointer"
            >
              Ingresar con cuenta Google autorizada
            </button>
          </div>
        </div>

        <footer className="py-4 text-center text-[11px] text-slate-500 border-t border-slate-900">
          Desarrollado por <strong className="text-slate-300">SION INGENIERÍA DE SOFTWARE S.A.S.</strong> • Cel:{' '}
          <strong className="text-slate-300">3207889633</strong> • Copyright © 2026 SION INGENIERÍA DE SOFTWARE S.A.S.
        </footer>
      </div>
    );
  }

  const tabClass = (activo) =>
    'px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 flex items-center gap-2 transition cursor-pointer ' +
    (activo
      ? 'border-blue-500 text-blue-400 bg-slate-900'
      : 'border-transparent text-slate-400 hover:text-slate-200');

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="bg-slate-900 border-b border-slate-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {zonaActiva?.logo_url ? (
            <img
              src={zonaActiva.logo_url}
              alt="Logo Empresa"
              className="h-11 w-auto object-contain bg-white rounded p-1"
            />
          ) : (
            <div className="h-11 w-11 rounded-lg bg-blue-900/50 border border-blue-700 flex items-center justify-center">
              <Building2 className="text-blue-400" size={22} />
            </div>
          )}
          <div>
            <h2 className="font-bold text-lg leading-tight">
              {zonaActiva?.empresa_nombre || 'Sin Empresa'}
            </h2>
            <p className="text-xs text-slate-400">
              NIT: {zonaActiva?.nit} • Usuario: {contexto.usuario.nombre} ({contexto.usuario.rol})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 bg-slate-800 px-3 py-2 rounded-lg border border-slate-700">
            <MapPin size={16} className="text-emerald-400" />
            {contexto.usuario.rol === 'ADMIN' ? (
              <select
                value={zonaActiva?.zona_id || ''}
                onChange={(e) => {
                  const sel = contexto.zonas_disponibles.find(
                    (z) => z.zona_id === e.target.value
                  );
                  setZonaActiva(sel);
                }}
                className="bg-transparent text-sm font-medium text-white focus:outline-none"
              >
                {contexto.zonas_disponibles.map((z) => (
                  <option key={z.zona_id} value={z.zona_id} className="bg-slate-900">
                    {z.empresa_nombre} — {z.zona_nombre}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm font-medium">{zonaActiva?.zona_nombre}</span>
            )}
          </div>

          <button
            onClick={() => supabase.auth.signOut()}
            className="p-2 text-slate-400 hover:text-red-400 transition cursor-pointer"
            title="Cerrar sesión"
          >
            <LogOut size={20} />
          </button>
        </div>
      </header>

      {alertasReconexion.length > 0 && (
        <div className="bg-amber-950/70 border-b border-amber-700/60 px-6 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-amber-200 text-sm">
            <AlertTriangle className="text-amber-400 shrink-0" size={20} />
            <span>
              <strong>¡Atención Bodega!</strong> Hay{' '}
              <strong>{alertasReconexion.length}</strong> elemento(s) en custodia que deben enviarse nuevamente a campo para reconexiones pendientes en{' '}
              <strong>{zonaActiva?.zona_nombre}</strong>.
            </span>
          </div>
          <button
            onClick={() => setTab('custodia')}
            className="text-xs bg-amber-500 text-slate-950 font-semibold px-3 py-1.5 rounded-lg hover:bg-amber-400 cursor-pointer"
          >
            Ver Elementos a Reinstalar
          </button>
        </div>
      )}

      <nav className="px-6 pt-4 border-b border-slate-800 flex flex-wrap gap-2">
        <button onClick={() => setTab('dashboard')} className={tabClass(tab === 'dashboard')}>
          <BarChart3 size={16} /> Dashboard Cartera
        </button>
        <button onClick={() => setTab('efectividad')} className={tabClass(tab === 'efectividad')}>
          <Users size={16} /> Efectividad
        </button>
        <button onClick={() => setTab('cruce')} className={tabClass(tab === 'cruce')}>
          <GitCompare size={16} /> Suspensión vs. Reconexión
        </button>
        <button onClick={() => setTab('ordenes')} className={tabClass(tab === 'ordenes')}>
          <ClipboardList size={16} /> Órdenes CEDENAR ({totalEnBd})
        </button>
        <button onClick={() => setTab('sectorizacion')} className={tabClass(tab === 'sectorizacion')}>
          <MapPin size={16} /> Sectorización FT-OP-005
        </button>
        <button onClick={() => setTab('p005')} className={tabClass(tab === 'p005')}>
          <FileText size={16} /> Actas FT-OP-005 (Custodia 5 años)
        </button>
        <button onClick={() => setTab('foliacion')} className={tabClass(tab === 'foliacion')}>
          <Layers size={16} /> Foliación de Actas
        </button>
        <button onClick={() => setTab('custodia')} className={tabClass(tab === 'custodia')}>
          <PackageCheck size={16} /> Elementos Retirados / Reconexión
        </button>
        <button onClick={() => setTab('cartera-pdf')} className={tabClass(tab === 'cartera-pdf')}>
          <FileText size={16} /> Cartera PDF CEDENAR
        </button>
        <button onClick={() => setTab('informes-acta')} className={tabClass(tab === 'informes-acta')}>
          <BarChart3 size={16} /> Informes de Acta
        </button>
        {esSuperAdmin && (
          <button onClick={() => setTab('configuracion')} className={tabClass(tab === 'configuracion')}>
            <Settings size={16} /> Configuración
          </button>
        )}
      </nav>

      <main className="p-6 flex-1">
        {tab === 'dashboard' && (
          <DashboardCartera ordenes={ordenes} zonaActiva={zonaActiva} />
        )}

        {tab === 'efectividad' && (
          <DashboardEfectividad ordenes={ordenes} zonaActiva={zonaActiva} />
        )}

        {tab === 'cruce' && (
          <ModuloCruceReconexiones ordenes={ordenes} zonaActiva={zonaActiva} />
        )}

        {tab === 'sectorizacion' && (
          <ModuloSectorizacionFT005
            ordenes={ordenes}
            zonaActiva={zonaActiva}
            empresaActiva={empresaActiva}
            usuarioConectado={nombreUsuarioConectado}
          />
        )}

        {tab === 'ordenes' && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 className="font-semibold text-sm">
                  Órdenes Sincronizadas — {zonaActiva?.zona_nombre}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Período: <strong className="text-indigo-300">{filtroPeriodo}</strong> • Contrato:{' '}
                  <strong className="text-slate-200">{filtroContrato}</strong> • Filtradas:{' '}
                  <strong className="text-slate-200">{ordenesProcesadas.length}</strong> • Cargadas:{' '}
                  <strong className="text-slate-200">{ordenes.length}</strong> ({totalAnuladasZona} anuladas) • Total en Supabase:{' '}
                  <strong className="text-emerald-400">{totalEnBd}</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={limpiarFiltros}
                  className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 rounded-lg cursor-pointer"
                >
                  <RotateCcw size={13} /> Limpiar filtros
                </button>

                <button
                  type="button"
                  onClick={exportarOrdenesExcel}
                  disabled={ordenesProcesadas.length === 0}
                  className="flex items-center gap-1.5 text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer"
                >
                  <FileSpreadsheet size={14} /> Exportar Excel ({ordenesProcesadas.length})
                </button>

                <button
                  type="button"
                  onClick={() => cargarDatosZona(zonaActiva.zona_id)}
                  className="flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 rounded-lg cursor-pointer"
                >
                  <RefreshCw size={14} className={cargandoDatos ? 'animate-spin' : ''} />{' '}
                  {cargandoDatos ? 'Actualizando...' : 'Actualizar'}
                </button>
              </div>
            </div>

            <div className="p-4 bg-slate-950/50 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Búsqueda rápida</label>
                <div className="relative">
                  <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Orden, contrato, período, técnico..."
                    value={filtroTexto}
                    onChange={(e) => setFiltroTexto(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Período (MM YYYY)</label>
                <select
                  value={filtroPeriodo}
                  onChange={(e) => setFiltroPeriodo(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesPeriodo.map((per) => (
                    <option key={per} value={per}>
                      {per === 'TODAS' ? 'Todos los períodos' : per}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Contrato</label>
                <select
                  value={filtroContrato}
                  onChange={(e) => setFiltroContrato(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesContrato.map((c) => (
                    <option key={c} value={c}>
                      {c === 'TODOS' ? 'Todos' : c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Zona Geográfica</label>
                <select
                  value={filtroZonaGeo}
                  onChange={(e) => setFiltroZonaGeo(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesZonaGeo.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Cuadrilla</label>
                <select
                  value={filtroCuadrilla}
                  onChange={(e) => setFiltroCuadrilla(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesCuadrilla.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Técnico</label>
                <select
                  value={filtroTecnico}
                  onChange={(e) => setFiltroTecnico(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesTecnico.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Actividad</label>
                <select
                  value={filtroActividad}
                  onChange={(e) => setFiltroActividad(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesActividad.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Estado</label>
                <select
                  value={filtroEstado}
                  onChange={(e) => setFiltroEstado(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesEstado.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Causalidad</label>
                <select
                  value={filtroCausal}
                  onChange={(e) => setFiltroCausal(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                >
                  {opcionesCausal.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Asignación desde</label>
                <input
                  type="date"
                  value={asigDesde}
                  onChange={(e) => setAsigDesde(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Asignación hasta</label>
                <input
                  type="date"
                  value={asigHasta}
                  onChange={(e) => setAsigHasta(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Legalización desde</label>
                <input
                  type="date"
                  value={legDesde}
                  onChange={(e) => setLegDesde(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Legalización hasta</label>
                <input
                  type="date"
                  value={legHasta}
                  onChange={(e) => setLegHasta(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center pt-4">
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={soloPendienteLeg}
                    onChange={(e) => setSoloPendienteLeg(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800 text-blue-500 focus:ring-0"
                  />
                  Solo pendientes legalización
                </label>
              </div>
            </div>

            <div className="p-4 bg-slate-950/70 border-b border-slate-800 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
                <div className="bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-400">Total filtradas</span>
                  <strong className="text-lg font-mono text-white">{resumenOrdenesFiltradas.total}</strong>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-400">Legalizadas</span>
                  <strong className="text-lg font-mono text-emerald-400">{resumenOrdenesFiltradas.legalizadas}</strong>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-400">Pendientes leg.</span>
                  <strong className="text-lg font-mono text-amber-400">{resumenOrdenesFiltradas.pendientesLeg}</strong>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-400">Valor Deuda</span>
                  <strong className="text-base font-mono text-slate-100">
                    {formatoCOP.format(resumenOrdenesFiltradas.totalDeuda)}
                  </strong>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-400">Saldo en Mora</span>
                  <strong className="text-base font-mono text-amber-300">
                    {formatoCOP.format(resumenOrdenesFiltradas.totalMora)}
                  </strong>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-400">Pagos netos</span>
                  <strong className="text-base font-mono text-emerald-400">
                    {formatoCOP.format(resumenOrdenesFiltradas.totalPagos)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3 space-y-2">
                  <p className="text-[11px] font-bold uppercase text-cyan-300">Zona Geográfica</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {resumenOrdenesFiltradas.porZonaGeo.map((item) => (
                      <span
                        key={`zg_${item.etiqueta}`}
                        className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-[11px]"
                      >
                        <span className="text-slate-200">{item.etiqueta}</span>
                        <strong className="font-mono text-cyan-300">{item.cantidad}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3 space-y-2">
                  <p className="text-[11px] font-bold uppercase text-emerald-300">Estado</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {resumenOrdenesFiltradas.porEstado.map((item) => (
                      <span
                        key={`est_${item.etiqueta}`}
                        className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-[11px]"
                      >
                        <span className="text-slate-200">{item.etiqueta}</span>
                        <strong className="font-mono text-emerald-300">{item.cantidad}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3 space-y-2">
                  <p className="text-[11px] font-bold uppercase text-blue-300">Actividad</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {resumenOrdenesFiltradas.porActividad.map((item) => (
                      <span
                        key={`act_${item.etiqueta}`}
                        className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-[11px]"
                      >
                        <span className="text-slate-200">{item.etiqueta}</span>
                        <strong className="font-mono text-blue-300">{item.cantidad}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3 space-y-2">
                  <p className="text-[11px] font-bold uppercase text-indigo-300">Cuadrilla</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {resumenOrdenesFiltradas.porCuadrilla.map((item) => (
                      <span
                        key={`cua_${item.etiqueta}`}
                        className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-[11px]"
                      >
                        <span className="text-slate-200 truncate max-w-[140px]" title={item.etiqueta}>
                          {item.etiqueta}
                        </span>
                        <strong className="font-mono text-indigo-300">{item.cantidad}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3 space-y-2">
                  <p className="text-[11px] font-bold uppercase text-amber-300">Causalidad</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {resumenOrdenesFiltradas.porCausal.map((item) => (
                      <span
                        key={`cau_${item.etiqueta}`}
                        className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-[11px]"
                      >
                        <span className="text-slate-200 truncate max-w-[140px]" title={item.etiqueta}>
                          {item.etiqueta}
                        </span>
                        <strong className="font-mono text-amber-300">{item.cantidad}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="w-full overflow-x-auto overflow-y-auto max-h-[62vh] pb-2">
              <table className="w-full min-w-[1520px] text-left text-xs">
                <thead className="bg-slate-800/95 text-slate-300 uppercase sticky top-0 z-10">
                  <tr>
                    {COLUMNAS_ORDENES.map((col) => {
                      const activa = ordenColumna.key === col.key;
                      const esMonto =
                        col.key === 'valor_deuda' ||
                        col.key === 'saldo_mora' ||
                        col.key === 'valor_pago';
                      return (
                        <th
                          key={col.key}
                          onClick={() => toggleOrdenColumna(col.key)}
                          title={`Ordenar por ${col.label}`}
                          className={`p-3 cursor-pointer select-none hover:bg-slate-700/80 hover:text-white transition whitespace-nowrap ${
                            esMonto ? 'text-right' : ''
                          }`}
                        >
                          <div className={`inline-flex items-center gap-1.5 ${esMonto ? 'justify-end w-full' : ''}`}>
                            <span>{col.label}</span>
                            {activa ? (
                              ordenColumna.dir === 'asc' ? (
                                <ArrowUp size={13} className="text-blue-400" />
                              ) : (
                                <ArrowDown size={13} className="text-blue-400" />
                              )
                            ) : (
                              <ArrowUpDown size={12} className="text-slate-500" />
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {ordenesProcesadas.length === 0 ? (
                    <tr>
                      <td
                        colSpan={COLUMNAS_ORDENES.length}
                        className="p-8 text-center text-slate-400"
                      >
                        No se encontraron órdenes con los filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    ordenesProcesadas.map((o) => {
                      const tec = obtenerTecnicoVisible(o);
                      const esRec = esReconexionOrden(o);
                      const tieneDeuda = !esRec && o.valor_deuda !== null && o.valor_deuda !== undefined && o.valor_deuda !== '';
                      const tieneMora = !esRec && o.saldo_mora !== null && o.saldo_mora !== undefined && o.saldo_mora !== '';
                      const pagoNeto = esRec ? 0 : Number(o.valor_pago) || 0;
                      const fechaPagoRef = o.fecha_pago || o.fecha_aplicacion;

                      return (
                        <tr key={o.order_id} className="hover:bg-slate-800/40">
                          <td className="p-3 font-mono font-semibold text-blue-400">{o.order_id}</td>
                          <td className="p-3 font-mono">{o.contrato}</td>
                          <td className="p-3 font-mono text-indigo-300 whitespace-nowrap">
                            {normalizarPeriodoMmYyyy(o.periodo_factura) || '-'}
                          </td>
                          <td className="p-3">{o.direccion}</td>
                          <td className="p-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                String(o.zona_geografica || '').toUpperCase() === 'RURAL'
                                  ? 'bg-amber-950/80 text-amber-300 border border-amber-800/70'
                                  : 'bg-cyan-950/80 text-cyan-300 border border-cyan-800/70'
                              }`}
                            >
                              {o.zona_geografica || '-'}
                            </span>
                          </td>
                          <td className="p-3">{o.desunidad || '-'}</td>
                          <td className="p-3 text-slate-200">{tec || '-'}</td>
                          <td className="p-3">{o.actividad_folio}</td>
                          <td className="p-3">{o.estado_orden}</td>
                          <td className="p-3 text-amber-300">{o.estado_causal || '-'}</td>
                          <td className="p-3 text-right font-mono text-slate-200 whitespace-nowrap">
                            {tieneDeuda ? formatoCOP.format(Number(o.valor_deuda) || 0) : '-'}
                          </td>
                          <td className="p-3 text-right font-mono text-amber-300 whitespace-nowrap">
                            {tieneMora ? formatoCOP.format(Number(o.saldo_mora) || 0) : '-'}
                          </td>
                          <td className="p-3 text-right font-mono text-emerald-400 whitespace-nowrap">
                            {formatoCOP.format(pagoNeto)}
                          </td>
                          <td className="p-3 whitespace-nowrap text-slate-300">
                            {fechaPagoRef ? new Date(fechaPagoRef).toLocaleDateString('es-CO') : '-'}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {o.fecha_asignacion
                              ? new Date(o.fecha_asignacion).toLocaleDateString('es-CO')
                              : '-'}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {o.fecha_legalizacion
                              ? new Date(o.fecha_legalizacion).toLocaleDateString('es-CO')
                              : 'Pendiente'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'p005' && (
          <ModuloP005 zonaActiva={zonaActiva} usuario={contexto.usuario} />
        )}

        {tab === 'foliacion' && (
          <ModuloFoliacion ordenes={ordenes} zonaActiva={zonaActiva} />
        )}

        {tab === 'custodia' && (
          <ModuloCustodiaElementos
            zonaActiva={zonaActiva}
            alertasReconexion={alertasReconexion}
            onActualizarAlertas={() => cargarDatosZona(zonaActiva.zona_id)}
          />
        )}

        {tab === 'configuracion' && esSuperAdmin && (
          <ModuloConfiguracion
            userEmail={correoUsuario}
            onActualizacionMaestra={() => {
              cargarContexto();
              if (zonaActiva?.zona_id) cargarDatosZona(zonaActiva.zona_id);
            }}
          />
        )}

        {tab === 'cartera-pdf' && (
          <ModuloCarteraPDF
            zonaActiva={zonaActiva}
            usuario={contexto.usuario}
            onCarteraActualizada={() => cargarDatosZona(zonaActiva.zona_id)}
          />
        )}

        {tab === 'informes-acta' && (
          <ModuloInformesActa ordenes={ordenes} zonaActiva={zonaActiva} />
        )}
      </main>

      <footer className="bg-slate-900/90 border-t border-slate-800 px-6 py-3.5 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <div>
          Acerca de: desarrollado por{' '}
          <strong className="text-white">SION INGENIERÍA DE SOFTWARE S.A.S.</strong> •{' '}
          <span className="inline-flex items-center gap-1 text-slate-300">
            <Phone size={12} className="text-emerald-400" /> Cel: <strong>3207889633</strong>
          </span>
        </div>
        <div className="text-[11px] text-slate-500">
          Copyright © 2026 SION INGENIERÍA DE SOFTWARE S.A.S. Todos los derechos reservados.
        </div>
      </footer>
    </div>
  );
}
