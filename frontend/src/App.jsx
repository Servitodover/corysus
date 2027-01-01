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
  Phone,
  Briefcase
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

function obtenerHoyBogotaYmd() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const y = partes.find((p) => p.type === 'year')?.value || '2026';
  const m = partes.find((p) => p.type === 'month')?.value || '12';
  const d = partes.find((p) => p.type === 'day')?.value || '31';
  return `${y}-${m}-${d}`;
}

function obtenerPeriodoActualBogota() {
  const ymd = obtenerHoyBogotaYmd();
  const [y, m] = ymd.split('-');
  return `${m} ${y}`;
}

function fechaEnBogotaYmd(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const matchIso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (matchIso && !s.includes('T') && !s.includes('+') && !s.includes('Z')) {
    return matchIso[1];
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const y = partes.find((p) => p.type === 'year')?.value;
  const m = partes.find((p) => p.type === 'month')?.value;
  const day = partes.find((p) => p.type === 'day')?.value;
  return y && m && day ? `${y}-${m}-${day}` : '';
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

function obtenerPeriodoPagoMmYyyy(o) {
  const ymd = fechaEnBogotaYmd(o?.fecha_pago || o?.fecha_aplicacion);
  if (!ymd) return '';
  const [yyyy, mm] = ymd.split('-');
  return `${mm} ${yyyy}`;
}

function compararPeriodoAsc(a, b) {
  const parse = (p) => {
    const m = /^(\d{2})\s+(\d{4})$/.exec(String(p || '').trim());
    return m ? Number(m[2]) * 100 + Number(m[1]) : 999999;
  };
  const va = parse(a);
  const vb = parse(b);
  if (va !== vb) return va - vb;
  return String(a || '').localeCompare(String(b || ''), 'es');
}

function compararPeriodoDesc(a, b) {
  return compararPeriodoAsc(b, a);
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

function ordenPerteneceAContrato(o, contratoObj) {
  if (!contratoObj) return true;
  if (o?.contrato_id && contratoObj.id) {
    return String(o.contrato_id) === String(contratoObj.id);
  }
  const ref =
    fechaEnBogotaYmd(o?.fecha_asignacion) ||
    fechaEnBogotaYmd(o?.fecha_legalizacion) ||
    fechaEnBogotaYmd(o?.fecha_cambio_estado);
  if (!ref) return true;
  const ini = String(contratoObj.fecha_inicio || '').slice(0, 10);
  const fin = String(contratoObj.fecha_fin || '').slice(0, 10);
  if (ini && ref < ini) return false;
  if (fin && ref > fin) return false;
  return true;
}

export default function App() {
  const periodoActual = useMemo(() => obtenerPeriodoActualBogota(), []);
  const hoyYmd = useMemo(() => obtenerHoyBogotaYmd(), []);

  const [session, setSession] = useState(null);
  const [contexto, setContexto] = useState(null);
  const [zonaActiva, setZonaActiva] = useState(null);
  const [contratosZona, setContratosZona] = useState([]);
  const [contratoComercialId, setContratoComercialId] = useState('TODOS');
  const [loading, setLoading] = useState(true);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [errorAuth, setErrorAuth] = useState('');
  const [tab, setTab] = useState('ordenes');

  const [ordenes, setOrdenes] = useState([]);
  const [totalEnBd, setTotalEnBd] = useState(0);
  const [alertasReconexion, setAlertasReconexion] = useState([]);

  const [filtroTexto, setFiltroTexto] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState(() => obtenerPeriodoActualBogota());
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

  const correoUsuario = (session?.user?.email || contexto?.usuario?.email || '')
    .trim()
    .toLowerCase();

  const esSuperAdmin = correoUsuario === SUPERADMIN_EMAIL;

  const empresasDisponibles = useMemo(() => {
    const mapa = new Map();
    for (const z of contexto?.zonas_disponibles || []) {
      const key = String(z.empresa_id || z.empresa_nombre || '');
      if (!key) continue;
      if (!mapa.has(key)) {
        mapa.set(key, {
          empresa_id: z.empresa_id,
          empresa_nombre: z.empresa_nombre || 'Sin Empresa',
          nit: z.nit || '',
          logo_url: z.logo_url || ''
        });
      }
    }
    return Array.from(mapa.values());
  }, [contexto?.zonas_disponibles]);

  const zonasDeEmpresa = useMemo(() => {
    if (!zonaActiva) return contexto?.zonas_disponibles || [];
    const empKey = String(zonaActiva.empresa_id || zonaActiva.empresa_nombre || '');
    return (contexto?.zonas_disponibles || []).filter(
      (z) => String(z.empresa_id || z.empresa_nombre || '') === empKey
    );
  }, [contexto?.zonas_disponibles, zonaActiva]);

  const puedeCambiarEmpresa =
    (esSuperAdmin || contexto?.usuario?.rol === 'ADMIN') && empresasDisponibles.length > 1;

  const empresaActiva = useMemo(
    () => ({
      nombre: zonaActiva?.empresa_nombre || '',
      nit: zonaActiva?.nit || '',
      logo_url: zonaActiva?.logo_url || ''
    }),
    [zonaActiva]
  );

  const contratoActivo = useMemo(() => {
    if (contratoComercialId === 'TODOS') return null;
    return contratosZona.find((c) => String(c.id) === String(contratoComercialId)) || null;
  }, [contratosZona, contratoComercialId]);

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
        setContratosZona([]);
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

  async function cargarContratosZona(zona) {
    if (!zona?.zona_id) {
      setContratosZona([]);
      setContratoComercialId('TODOS');
      return;
    }

    let query = supabase
      .from('contratos')
      .select('id, empresa_id, zona_id, numero_contrato, nombre_contrato, fecha_inicio, fecha_fin, activo')
      .eq('zona_id', zona.zona_id)
      .order('fecha_fin', { ascending: false });

    if (zona.empresa_id) {
      query = query.eq('empresa_id', zona.empresa_id);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) {
      setContratosZona([]);
      setContratoComercialId('TODOS');
      return;
    }

    setContratosZona(data);
    const vigente =
      data.find(
        (c) =>
          c.activo &&
          String(c.fecha_inicio || '').slice(0, 10) <= hoyYmd &&
          String(c.fecha_fin || '').slice(0, 10) >= hoyYmd
      ) ||
      data.find((c) => c.activo) ||
      data[0];

    setContratoComercialId(vigente ? String(vigente.id) : 'TODOS');
  }

  useEffect(() => {
    if (!zonaActiva?.zona_id) return;
    setFiltroPeriodo(periodoActual);
    cargarContratosZona(zonaActiva);
    cargarDatosZona(zonaActiva.zona_id);
  }, [zonaActiva?.zona_id, zonaActiva?.empresa_id, periodoActual, hoyYmd]);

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

      const listaOrdenes = resOrdenes.status === 'fulfilled' ? resOrdenes.value || [] : [];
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

  const ordenesContrato = useMemo(() => {
    if (!contratoActivo) return ordenes;
    return ordenes.filter((o) => ordenPerteneceAContrato(o, contratoActivo));
  }, [ordenes, contratoActivo]);

  const totalAnuladasZona = useMemo(
    () =>
      ordenesContrato.filter((o) => {
        const est = String(o.estado_orden || '').toUpperCase();
        const cau = String(o.estado_causal || '').toUpperCase();
        return est.includes('ANUL') || cau.includes('ANULAD');
      }).length,
    [ordenesContrato]
  );

  const opcionesPeriodo = useMemo(() => {
    const set = new Set([periodoActual]);
    for (const o of ordenesContrato) {
      const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
      const perPag = obtenerPeriodoPagoMmYyyy(o);
      if (perCar) set.add(perCar);
      if (perPag) set.add(perPag);
    }
    return ['TODAS', ...Array.from(set).sort(compararPeriodoDesc)];
  }, [ordenesContrato, periodoActual]);

  const opcionesCuadrilla = useMemo(() => {
    const valores = new Set(ordenesContrato.map((o) => (o.desunidad || '').trim()).filter(Boolean));
    return ['TODAS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesContrato]);

  const opcionesTecnico = useMemo(() => {
    const valores = new Set(ordenesContrato.map((o) => obtenerTecnicoVisible(o)).filter(Boolean));
    return ['TODOS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesContrato]);

  const opcionesZonaGeo = useMemo(() => {
    const valores = new Set(
      ordenesContrato.map((o) => (o.zona_geografica || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesContrato]);

  const opcionesActividad = useMemo(() => {
    const valores = new Set(
      ordenesContrato.map((o) => (o.actividad_folio || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesContrato]);

  const opcionesEstado = useMemo(() => {
    const valores = new Set(
      ordenesContrato.map((o) => (o.estado_orden || '').trim()).filter(Boolean)
    );
    return ['TODOS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesContrato]);

  const opcionesCausal = useMemo(() => {
    const valores = new Set(
      ordenesContrato.map((o) => (o.estado_causal || '').trim()).filter(Boolean)
    );
    return ['TODOS', ...Array.from(valores).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesContrato]);

  function toggleOrdenColumna(key) {
    setOrdenColumna((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc'
    }));
  }

  function limpiarFiltros() {
    setFiltroTexto('');
    setFiltroPeriodo(periodoActual);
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

    const filtradas = ordenesContrato.filter((o) => {
      const tecVisible = obtenerTecnicoVisible(o);

      if (filtroPeriodo !== 'TODAS') {
        const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura);
        const perPag = obtenerPeriodoPagoMmYyyy(o);
        const pago = esReconexionOrden(o) ? 0 : Number(o?.valor_pago) || 0;
        const coincideCartera = perCar === filtroPeriodo;
        const coincidePago = perPag === filtroPeriodo && pago > 0;
        if (!coincideCartera && !coincidePago) return false;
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

      if (filtroCuadrilla !== 'TODAS' && (o.desunidad || '').trim() !== filtroCuadrilla) return false;
      if (filtroTecnico !== 'TODOS' && tecVisible !== filtroTecnico) return false;
      if (filtroZonaGeo !== 'TODAS' && (o.zona_geografica || '').trim() !== filtroZonaGeo) return false;
      if (filtroActividad !== 'TODAS' && (o.actividad_folio || '').trim() !== filtroActividad) return false;
      if (filtroEstado !== 'TODOS' && (o.estado_orden || '').trim() !== filtroEstado) return false;
      if (filtroCausal !== 'TODAS' && (o.estado_causal || '').trim() !== filtroCausal) return false;

      const tAsig = o.fecha_asignacion ? new Date(o.fecha_asignacion).getTime() : null;
      if (dAsigDesde !== null && (tAsig === null || tAsig < dAsigDesde)) return false;
      if (dAsigHasta !== null && (tAsig === null || tAsig > dAsigHasta)) return false;

      const tLeg = o.fecha_legalizacion ? new Date(o.fecha_legalizacion).getTime() : null;
      if (soloPendienteLeg && tLeg !== null) return false;
      if (dLegDesde !== null && (tLeg === null || tLeg < dLegDesde)) return false;
      if (dLegHasta !== null && (tLeg === null || tLeg > dLegHasta)) return false;

      return true;
    });

    const colDef = COLUMNAS_ORDENES.find((c) => c.key === ordenColumna.key) || COLUMNAS_ORDENES[0];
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

      return String(valA || '').localeCompare(String(valB || ''), 'es', { sensitivity: 'base' }) * factor;
    });
  }, [
    ordenesContrato,
    filtroPeriodo,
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

    const porPeriodoMap = new Map();
    const asegurarPeriodo = (per) => {
      const clave = per || 'SIN-PERIODO';
      if (!porPeriodoMap.has(clave)) {
        porPeriodoMap.set(clave, {
          periodo: clave,
          ordenes: 0,
          deuda: 0,
          mora: 0,
          pagos: 0
        });
      }
      return porPeriodoMap.get(clave);
    };

    for (const o of ordenesProcesadas) {
      const esRec = esReconexionOrden(o);
      const perCar = normalizarPeriodoMmYyyy(o?.periodo_factura) || 'SIN-PERIODO';
      const perPag = obtenerPeriodoPagoMmYyyy(o);
      const deuda = esRec ? 0 : Number(o.valor_deuda) || 0;
      const mora = esRec ? 0 : Number(o.saldo_mora) || 0;
      const pago = esRec ? 0 : Number(o.valor_pago) || 0;

      const filaCar = asegurarPeriodo(perCar);
      filaCar.ordenes += 1;
      filaCar.deuda += deuda;
      filaCar.mora += mora;

      if (pago > 0) {
        const filaPag = asegurarPeriodo(perPag || perCar);
        filaPag.pagos += pago;
      }
    }

    const porPeriodo = Array.from(porPeriodoMap.values()).sort((a, b) =>
      compararPeriodoAsc(a.periodo, b.periodo)
    );

    const periodoUnico =
      filtroPeriodo !== 'TODAS' ? filtroPeriodo : porPeriodo.length === 1 ? porPeriodo[0].periodo : null;
    const filaUnica = periodoUnico ? porPeriodoMap.get(periodoUnico) : null;

    return {
      total: ordenesProcesadas.length,
      pendientesLeg,
      legalizadas,
      esMultiperiodo: porPeriodo.length > 1 && filtroPeriodo === 'TODAS',
      porPeriodo,
      totalDeuda: filaUnica ? filaUnica.deuda : 0,
      totalMora: filaUnica ? filaUnica.mora : 0,
      totalPagos: filaUnica ? filaUnica.pagos : 0,
      porZonaGeo: agruparConteosOrdenes(ordenesProcesadas, (o) => o.zona_geografica),
      porEstado: agruparConteosOrdenes(ordenesProcesadas, (o) => o.estado_orden),
      porActividad: agruparConteosOrdenes(ordenesProcesadas, (o) => o.actividad_folio),
      porCuadrilla: agruparConteosOrdenes(ordenesProcesadas, (o) => o.desunidad),
      porCausal: agruparConteosOrdenes(ordenesProcesadas, (o) => o.estado_causal)
    };
  }, [ordenesProcesadas, filtroPeriodo]);

  function exportarOrdenesExcel() {
    const filas = ordenesProcesadas.map((o, idx) => {
      const esRec = esReconexionOrden(o);
      const pagoNeto = esRec ? 0 : Number(o.valor_pago) || 0;
      const fechaPagoRef = o.fecha_pago || o.fecha_aplicacion;

      return {
        ITEM: idx + 1,
        CONTRATO_COMERCIAL: contratoActivo?.numero_contrato || '',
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
    const contratoSlug = contratoActivo?.numero_contrato
      ? String(contratoActivo.numero_contrato).replace(/[^a-zA-Z0-9]+/g, '_')
      : 'TODOS';
    const perSlug = filtroPeriodo === 'TODAS' ? 'MULTIPERIODO' : filtroPeriodo.replace(/\s+/g, '_');
    const hoy = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `ORDENES_CEDENAR_${zonaSlug}_${contratoSlug}_${perSlug}_${hoy}.xlsx`);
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

        <div className="flex flex-wrap items-center gap-3">
          {puedeCambiarEmpresa && (
            <div className="flex items-center gap-2 bg-slate-800 px-3 py-2 rounded-lg border border-slate-700">
              <Building2 size={16} className="text-blue-400" />
              <select
                value={String(zonaActiva?.empresa_id || zonaActiva?.empresa_nombre || '')}
                onChange={(e) => {
                  const empKey = e.target.value;
                  const primeraZona = (contexto?.zonas_disponibles || []).find(
                    (z) => String(z.empresa_id || z.empresa_nombre || '') === empKey
                  );
                  if (primeraZona) setZonaActiva(primeraZona);
                }}
                className="bg-transparent text-sm font-medium text-white focus:outline-none max-w-[240px]"
                title="Seleccionar empresa"
              >
                {empresasDisponibles.map((emp) => (
                  <option
                    key={String(emp.empresa_id || emp.empresa_nombre)}
                    value={String(emp.empresa_id || emp.empresa_nombre)}
                    className="bg-slate-900"
                  >
                    {emp.empresa_nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2 bg-slate-800 px-3 py-2 rounded-lg border border-slate-700">
            <MapPin size={16} className="text-emerald-400" />
            {esSuperAdmin || contexto.usuario.rol === 'ADMIN' || zonasDeEmpresa.length > 1 ? (
              <select
                value={zonaActiva?.zona_id || ''}
                onChange={(e) => {
                  const sel = zonasDeEmpresa.find((z) => z.zona_id === e.target.value);
                  if (sel) setZonaActiva(sel);
                }}
                className="bg-transparent text-sm font-medium text-white focus:outline-none"
              >
                {zonasDeEmpresa.map((z) => (
                  <option key={z.zona_id} value={z.zona_id} className="bg-slate-900">
                    {z.zona_nombre}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm font-medium">{zonaActiva?.zona_nombre}</span>
            )}
          </div>

          <div className="flex items-center gap-2 bg-slate-800 px-3 py-2 rounded-lg border border-slate-700">
            <Briefcase size={16} className="text-indigo-400" />
            <select
              value={contratoComercialId}
              onChange={(e) => setContratoComercialId(e.target.value)}
              className="bg-transparent text-sm font-medium text-white focus:outline-none max-w-[300px]"
              title="Contrato comercial de recuperación de cartera"
            >
              <option value="TODOS" className="bg-slate-900">
                Todos los contratos de la zona
              </option>
              {contratosZona.map((c) => (
                <option key={c.id} value={c.id} className="bg-slate-900">
                  {c.numero_contrato} — {c.nombre_contrato} ({String(c.fecha_inicio).slice(0, 10)} a{' '}
                  {String(c.fecha_fin).slice(0, 10)})
                </option>
              ))}
            </select>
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
              <strong>¡Atención Bodega!</strong> Hay <strong>{alertasReconexion.length}</strong>{' '}
              elemento(s) en custodia que deben enviarse nuevamente a campo para reconexiones
              pendientes en <strong>{zonaActiva?.zona_nombre}</strong>.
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
          <DashboardCartera
            ordenes={ordenesContrato}
            zonaActiva={zonaActiva}
            contratoActivo={contratoActivo}
          />
        )}

        {tab === 'efectividad' && (
          <DashboardEfectividad
            ordenes={ordenesContrato}
            zonaActiva={zonaActiva}
            contratoActivo={contratoActivo}
          />
        )}

        {tab === 'cruce' && (
          <ModuloCruceReconexiones
            ordenes={ordenesContrato}
            zonaActiva={zonaActiva}
            contratoActivo={contratoActivo}
          />
        )}

        {tab === 'sectorizacion' && (
          <ModuloSectorizacionFT005
            ordenes={ordenesContrato}
            zonaActiva={zonaActiva}
            empresaActiva={empresaActiva}
            usuarioConectado={nombreUsuarioConectado}
            contratoActivo={contratoActivo}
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
                  Contrato comercial:{' '}
                  <strong className="text-indigo-300">
                    {contratoActivo
                      ? `${contratoActivo.numero_contrato} (${String(contratoActivo.fecha_inicio).slice(0, 10)} a ${String(contratoActivo.fecha_fin).slice(0, 10)})`
                      : 'Todos'}
                  </strong>{' '}
                  • Período: <strong className="text-slate-200">{filtroPeriodo}</strong> • Filtradas:{' '}
                  <strong className="text-slate-200">{ordenesProcesadas.length}</strong> • En contrato:{' '}
                  <strong className="text-slate-200">{ordenesContrato.length}</strong> ({totalAnuladasZona} anuladas) • Total en Supabase:{' '}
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
                  onClick={() => {
                    cargarContratosZona(zonaActiva);
                    cargarDatosZona(zonaActiva.zona_id);
                  }}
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
                      {per === 'TODAS' ? 'Todos los períodos (cuenta de cobro)' : per}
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
              {resumenOrdenesFiltradas.esMultiperiodo ? (
                <div className="bg-slate-900 border border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-300">
                      Resumen por Período (cartera y pagos NO acumulados entre meses)
                    </span>
                    <span className="text-slate-400">
                      Actividades: <strong className="text-white">{resumenOrdenesFiltradas.total}</strong> • Legalizadas:{' '}
                      <strong className="text-emerald-400">{resumenOrdenesFiltradas.legalizadas}</strong> • Pendientes:{' '}
                      <strong className="text-amber-400">{resumenOrdenesFiltradas.pendientesLeg}</strong>
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-800/80 text-slate-300 uppercase">
                        <tr>
                          <th className="p-2.5">Período</th>
                          <th className="p-2.5 text-right">Órdenes</th>
                          <th className="p-2.5 text-right">Valor Deuda</th>
                          <th className="p-2.5 text-right">Saldo en Mora</th>
                          <th className="p-2.5 text-right">Pagos netos</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {resumenOrdenesFiltradas.porPeriodo.map((fila) => (
                          <tr key={fila.periodo}>
                            <td className="p-2.5 font-mono text-indigo-300">{fila.periodo}</td>
                            <td className="p-2.5 text-right font-mono">{fila.ordenes}</td>
                            <td className="p-2.5 text-right font-mono text-slate-100">
                              {formatoCOP.format(fila.deuda)}
                            </td>
                            <td className="p-2.5 text-right font-mono text-amber-300">
                              {formatoCOP.format(fila.mora)}
                            </td>
                            <td className="p-2.5 text-right font-mono text-emerald-400">
                              {formatoCOP.format(fila.pagos)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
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
              )}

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
                      <td colSpan={COLUMNAS_ORDENES.length} className="p-8 text-center text-slate-400">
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
          <ModuloP005
            zonaActiva={zonaActiva}
            usuario={contexto.usuario}
            contratoActivo={contratoActivo}
          />
        )}

        {tab === 'foliacion' && (
          <ModuloFoliacion
            ordenes={ordenesContrato}
            zonaActiva={zonaActiva}
            contratoActivo={contratoActivo}
          />
        )}

        {tab === 'custodia' && (
          <ModuloCustodiaElementos
            zonaActiva={zonaActiva}
            contratoActivo={contratoActivo}
            alertasReconexion={alertasReconexion}
            onActualizarAlertas={() => cargarDatosZona(zonaActiva.zona_id)}
          />
        )}

        {tab === 'configuracion' && esSuperAdmin && (
          <ModuloConfiguracion
            userEmail={correoUsuario}
            onActualizacionMaestra={() => {
              cargarContexto();
              if (zonaActiva?.zona_id) {
                cargarContratosZona(zonaActiva);
                cargarDatosZona(zonaActiva.zona_id);
              }
            }}
          />
        )}

        {tab === 'cartera-pdf' && (
          <ModuloCarteraPDF
            zonaActiva={zonaActiva}
            usuario={contexto.usuario}
			contratoActivo={contratoActivo}
            onCarteraActualizada={() => cargarDatosZona(zonaActiva.zona_id)}
          />
        )}

        {tab === 'informes-acta' && (
          <ModuloInformesActa
            ordenes={ordenesContrato}
            zonaActiva={zonaActiva}
            contratoActivo={contratoActivo}
          />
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
