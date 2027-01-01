import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CheckCircle2, Clock, Plus, Filter, RotateCcw, Calendar } from 'lucide-react';

function normalizarTexto(txt) {
  return String(txt || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function esOrdenAnulada(orden) {
  const estado = normalizarTexto(orden?.estado_orden);
  const causal = normalizarTexto(orden?.estado_causal);
  return estado.includes('ANULAD') || causal.includes('ANULAD');
}

function clasificarGrupoPdf(orden) {
  const folio = normalizarTexto(orden?.actividad_folio);
  const desc = normalizarTexto(orden?.actividad_desc);
  const clasif = normalizarTexto(orden?.actividad_clasificada);

  if (folio.includes('RECONEX')) return 'RECONEXIONES';
  if (folio.includes('VISITA')) return 'VISITAS';
  if (folio.includes('SUSPENS') || folio.includes('SEGUIM')) return 'SUSPENSIONES_SEGUIMIENTOS';

  const respaldo = `${desc} ${clasif}`;
  if (respaldo.includes('RECONEX')) return 'RECONEXIONES';
  if (respaldo.includes('VISITA')) return 'VISITAS';
  return 'SUSPENSIONES_SEGUIMIENTOS';
}

function esCuadrillaGeneral(orden, zonaActiva, contratoVigente) {
  const unidad = normalizarTexto(orden?.desunidad);
  if (!unidad || unidad === 'SIN CUADRILLA') return true;

  const candidatosEmpresa = [
    zonaActiva?.empresa_nombre,
    contratoVigente?.empresa_nombre,
    'CE-BGL INGENIERIA SAS',
    'BGL INGENIERIA SAS',
    'BGL INGENIERIA',
    'SERVITODO ASOCIADOS S.A.S.',
    'SERVITODO'
  ]
    .map(normalizarTexto)
    .filter(Boolean);

  return candidatosEmpresa.some(
    (emp) => unidad === emp || unidad.includes(emp) || emp.includes(unidad)
  );
}

function extraerFechaISO(valor) {
  if (!valor) return '';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
}

function perteneceAContrato(orden, contratoVigente) {
  if (!contratoVigente) return true;
  if (orden?.contrato_id && contratoVigente.id) {
    return String(orden.contrato_id) === String(contratoVigente.id);
  }
  const ref = extraerFechaISO(orden?.fecha_cambio_unidad || orden?.fecha_asignacion);
  if (!ref) return true;
  const ini = String(contratoVigente.fecha_inicio || '').slice(0, 10);
  const fin = String(contratoVigente.fecha_fin || '').slice(0, 10);
  if (ini && ref < ini) return false;
  if (fin && ref > fin) return false;
  return true;
}

function restarDiasISO(yyyyMmDd, dias) {
  const d = new Date(`${yyyyMmDd}T12:00:00-05:00`);
  d.setDate(d.getDate() - dias);
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
}

function construirVentana14a14(fechaCorteISO) {
  const base =
    fechaCorteISO || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const diaAnterior = restarDiasISO(base, 1);
  return {
    inicio: `${diaAnterior}T14:00`,
    fin: `${base}T14:00`
  };
}

function convertirInputBogotaAIso(valorInput, esFin = false) {
  if (!valorInput) return null;
  const normalizado = valorInput.length === 16 ? `${valorInput}:00` : valorInput;
  const sufijo = esFin ? '.999-05:00' : '.000-05:00';
  return `${normalizado}${sufijo}`;
}

function formatearRangoDisplay(inicioInput, finInput) {
  const fmt = (v) => (v ? v.replace('T', ' ') : '');
  if (inicioInput && finInput) return `${fmt(inicioInput)} a ${fmt(finInput)}`;
  return fmt(finInput || inicioInput);
}

async function urlAbase64(url) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export default function ModuloP005({ zonaActiva, usuario, contratoActivo = null }) {
  const hoyBogota = useMemo(
    () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }),
    []
  );

  const ventanaInicial = useMemo(() => construirVentana14a14(hoyBogota), [hoyBogota]);

  const [fechaCorte, setFechaCorte] = useState(hoyBogota);
  const [fechaHoraInicio, setFechaHoraInicio] = useState(ventanaInicial.inicio);
  const [fechaHoraFin, setFechaHoraFin] = useState(ventanaInicial.fin);

  const [contratoVigente, setContratoVigente] = useState(contratoActivo);
  const [ordenesFecha, setOrdenesFecha] = useState([]);
  const [anuladasOmitidas, setAnuladasOmitidas] = useState(0);
  const [cargandoOrdenes, setCargandoOrdenes] = useState(false);

  const [filtroCuadrilla, setFiltroCuadrilla] = useState('TODAS');
  const [filtroActividad, setFiltroActividad] = useState('TODAS');
  const [filtroEstado, setFiltroEstado] = useState('TODOS');
  const [incluirEjecutadas, setIncluirEjecutadas] = useState(true);
  const [incluirBolsaGeneral, setIncluirBolsaGeneral] = useState(true);

  const [actasHistorial, setActasHistorial] = useState([]);
  const [actaSeleccionada, setActaSeleccionada] = useState(null);
  const [detalleActa, setDetalleActa] = useState([]);
  const [responsable, setResponsable] = useState(usuario?.nombre || '');
  const [generando, setGenerando] = useState(false);

  useEffect(() => {
    setContratoVigente(contratoActivo || null);
  }, [contratoActivo]);

  useEffect(() => {
    if (usuario?.nombre && !responsable) {
      setResponsable(usuario.nombre);
    }
  }, [usuario, responsable]);

  useEffect(() => {
    if (!zonaActiva?.zona_id) return;
    cargarContratoYActas();
  }, [zonaActiva?.zona_id, zonaActiva?.empresa_id, contratoActivo?.id]);

  useEffect(() => {
    if (!zonaActiva?.zona_id || !fechaHoraInicio || !fechaHoraFin) return;
    cargarOrdenesParaSectorizar();
  }, [zonaActiva?.zona_id, contratoVigente?.id, fechaHoraInicio, fechaHoraFin]);

  function aplicarFechaCorte(nuevaFecha) {
    if (!nuevaFecha) return;
    setFechaCorte(nuevaFecha);
    const ventana = construirVentana14a14(nuevaFecha);
    setFechaHoraInicio(ventana.inicio);
    setFechaHoraFin(ventana.fin);
  }

  async function cargarContratoYActas() {
    const [{ data: contratosZona }, { data: actas }] = await Promise.all([
      supabase
        .from('contratos')
        .select('*')
        .eq('zona_id', zonaActiva.zona_id)
        .order('fecha_fin', { ascending: false }),
      supabase
        .from('actas_p005')
        .select('*, contratos(numero_contrato, nombre_contrato, fecha_inicio, fecha_fin)')
        .eq('zona_id', zonaActiva.zona_id)
        .order('consecutivo', { ascending: false })
        .limit(50)
    ]);

    let contratoElegido =
      contratoActivo ||
      (contratosZona || []).find((c) => c.activo === true) ||
      (contratosZona || [])[0] ||
      null;

    if (!contratoElegido && zonaActiva.empresa_id) {
      const { data: contratosEmpresa } = await supabase
        .from('contratos')
        .select('*')
        .eq('empresa_id', zonaActiva.empresa_id)
        .order('fecha_fin', { ascending: false });

      contratoElegido =
        (contratosEmpresa || []).find((c) => c.activo === true) ||
        (contratosEmpresa || [])[0] ||
        null;
    }

    setContratoVigente(contratoElegido);
    setActasHistorial(actas || []);
  }

  async function cargarOrdenesParaSectorizar() {
    setCargandoOrdenes(true);
    try {
      const inicioVentana = convertirInputBogotaAIso(fechaHoraInicio, false);
      const finVentana = convertirInputBogotaAIso(fechaHoraFin, true);

      const acumulado = [];
      const tamPagina = 1000;
      let desde = 0;
      let seguir = true;

      while (seguir) {
        const { data, error } = await supabase
          .from('ordenes_operativas')
          .select(
            'order_id, contrato_id, contrato, cuadrilla_id, operating_unit_id, desunidad, nombre_tecnico, actividad_folio, actividad_desc, actividad_clasificada, estado_orden, estado_causal, barrio, direccion, fecha_asignacion, fecha_legalizacion, fecha_cambio_unidad, acta_p005_id'
          )
          .eq('zona_id', zonaActiva.zona_id)
          .gte('fecha_cambio_unidad', inicioVentana)
          .lte('fecha_cambio_unidad', finVentana)
          .order('desunidad', { ascending: true })
          .order('order_id', { ascending: true })
          .range(desde, desde + tamPagina - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          acumulado.push(...data);
          desde += tamPagina;
          if (data.length < tamPagina) seguir = false;
        } else {
          seguir = false;
        }
      }

      const enContrato = acumulado.filter((o) => perteneceAContrato(o, contratoVigente));
      const activas = enContrato.filter((o) => !esOrdenAnulada(o));
      setAnuladasOmitidas(enContrato.length - activas.length);
      setOrdenesFecha(activas);
      setFiltroCuadrilla((prev) =>
        prev === 'TODAS' || activas.some((o) => (o.desunidad || 'SIN CUADRILLA').trim() === prev)
          ? prev
          : 'TODAS'
      );
      setFiltroActividad((prev) =>
        prev === 'TODAS' || activas.some((o) => (o.actividad_folio || '').trim() === prev)
          ? prev
          : 'TODAS'
      );
      setFiltroEstado((prev) =>
        prev === 'TODOS' || activas.some((o) => (o.estado_orden || '').trim() === prev)
          ? prev
          : 'TODOS'
      );
    } catch {
      setAnuladasOmitidas(0);
      setOrdenesFecha([]);
    } finally {
      setCargandoOrdenes(false);
    }
  }

  const opcionesCuadrilla = useMemo(() => {
    const set = new Set(
      ordenesFecha.map((o) => (o.desunidad || 'SIN CUADRILLA').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesFecha]);

  const opcionesActividad = useMemo(() => {
    const set = new Set(
      ordenesFecha.map((o) => (o.actividad_folio || '').trim()).filter(Boolean)
    );
    return ['TODAS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesFecha]);

  const opcionesEstado = useMemo(() => {
    const set = new Set(
      ordenesFecha.map((o) => (o.estado_orden || '').trim()).filter(Boolean)
    );
    return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [ordenesFecha]);

  const ordenesFiltradas = useMemo(() => {
    return ordenesFecha.filter((o) => {
      if (esOrdenAnulada(o)) return false;

      const cuadrillaNombre = (o.desunidad || 'SIN CUADRILLA').trim();
      const esBolsa = esCuadrillaGeneral(o, zonaActiva, contratoVigente);

      if (!incluirBolsaGeneral && esBolsa) return false;
      if (filtroCuadrilla !== 'TODAS' && cuadrillaNombre !== filtroCuadrilla) return false;
      if (filtroActividad !== 'TODAS' && (o.actividad_folio || '').trim() !== filtroActividad) return false;
      if (filtroEstado !== 'TODOS' && (o.estado_orden || '').trim() !== filtroEstado) return false;

      if (!incluirEjecutadas) {
        const estadoUpper = String(o.estado_orden || '').toUpperCase();
        const yaEjecutada =
          Boolean(o.fecha_legalizacion) ||
          estadoUpper.includes('EJECUT') ||
          estadoUpper.includes('LEGAL') ||
          estadoUpper.includes('CERRAD');
        if (yaEjecutada) return false;
      }
      return true;
    });
  }, [
    ordenesFecha,
    filtroCuadrilla,
    filtroActividad,
    filtroEstado,
    incluirEjecutadas,
    incluirBolsaGeneral,
    zonaActiva,
    contratoVigente
  ]);

  const ordenesOperativasActa = useMemo(
    () =>
      ordenesFiltradas.filter(
        (o) => !esOrdenAnulada(o) && !esCuadrillaGeneral(o, zonaActiva, contratoVigente)
      ),
    [ordenesFiltradas, zonaActiva, contratoVigente]
  );

  const resumenCuadrillas = useMemo(() => {
    const mapa = {};
    ordenesFiltradas.forEach((o) => {
      const nombre = (o.desunidad || 'SIN CUADRILLA').trim();
      if (!mapa[nombre]) {
        mapa[nombre] = {
          ordenes: [],
          esBolsa: esCuadrillaGeneral(o, zonaActiva, contratoVigente)
        };
      }
      mapa[nombre].ordenes.push(o.order_id);
    });
    return Object.entries(mapa).map(([cuadrilla, info]) => ({
      cuadrilla,
      cantidad: info.ordenes.length,
      ordenes: info.ordenes,
      esBolsa: info.esBolsa
    }));
  }, [ordenesFiltradas, zonaActiva, contratoVigente]);

  async function generarYDescargarP005() {
    if (ordenesFiltradas.length === 0) {
      alert('No hay órdenes que coincidan con el filtro seleccionado para generar el acta.');
      return;
    }

    const fechaActaStr = fechaCorte || (fechaHoraFin || hoyBogota).slice(0, 10);

    setGenerando(true);
    try {
      const payloadActa = {
        empresa_id: zonaActiva.empresa_id,
        zona_id: zonaActiva.zona_id,
        fecha_acta: fechaActaStr,
        responsable_entrega: responsable || usuario?.nombre || 'ADMINISTRADOR'
      };
      if (contratoVigente?.id) payloadActa.contrato_id = contratoVigente.id;

      const { data: nuevaActa, error: errActa } = await supabase
        .from('actas_p005')
        .insert(payloadActa)
        .select()
        .single();

      if (errActa) throw errActa;

      const candidatos = ordenesOperativasActa.filter((o) => o.cuadrilla_id);
      const idsCandidatos = candidatos.map((o) => o.order_id).filter(Boolean);

      let idsYaRegistrados = new Set();
      if (idsCandidatos.length > 0) {
        const { data: existentes, error: errExist } = await supabase
          .from('actas_p005_detalle')
          .select('order_id')
          .in('order_id', idsCandidatos.slice(0, 1000));
        if (!errExist && existentes) {
          idsYaRegistrados = new Set(existentes.map((r) => r.order_id));
        }
      }

      const detallesInsert = candidatos
        .filter((o) => !idsYaRegistrados.has(o.order_id))
        .map((o) => ({
          acta_id: nuevaActa.id,
          cuadrilla_id: o.cuadrilla_id,
          order_id: o.order_id,
          sector_ruta: o.barrio || '',
          operating_unit_id_impreso: o.operating_unit_id ?? null,
          desunidad_impreso: o.desunidad || null,
          actividad_impreso: o.actividad_folio || null,
          estado_impreso: o.estado_orden || null,
          fecha_legalizacion_impreso: o.fecha_legalizacion || null
        }));

      if (detallesInsert.length > 0) {
        const { error: errDet } = await supabase
          .from('actas_p005_detalle')
          .insert(detallesInsert);
        if (errDet) throw errDet;
      }

      await imprimirPdfP005(nuevaActa.consecutivo, fechaActaStr, ordenesFiltradas);
      await cargarOrdenesParaSectorizar();
      await cargarContratoYActas();
      await verDetalleRecepcion(nuevaActa);
    } catch (err) {
      alert('Error generando acta P005: ' + err.message);
    } finally {
      setGenerando(false);
    }
  }

  function construirFilasPorCuadrilla(subLista) {
    const porCuadrilla = {};
    subLista.forEach((o) => {
      const esBolsa = esCuadrillaGeneral(o, zonaActiva, contratoVigente);
      const baseNombre = (o.desunidad || 'SIN CUADRILLA').trim();
      const key = esBolsa ? `${baseNombre} (RELACIÓN SIN ENTREGAR)` : baseNombre;
      if (!porCuadrilla[key]) porCuadrilla[key] = [];
      porCuadrilla[key].push(o.order_id);
    });

    return Object.entries(porCuadrilla).map(([cuadrilla, ids]) => [
      cuadrilla,
      ids.length,
      ids.join(' - ')
    ]);
  }

  function dibujarEncabezadoHoja(doc, {
    consecutivo,
    textoRango,
    nombreEmpresa,
    nitEmpresa,
    logoBase64,
    tituloTipo,
    totalTipo,
    paginaGrupo,
    totalPaginasGrupo
  }) {
    let xEmpresa = 14;
    if (logoBase64) {
      try {
        doc.addImage(logoBase64, 'PNG', 14, 10, 18, 11, undefined, 'FAST');
        xEmpresa = 34;
      } catch {
        xEmpresa = 14;
      }
    }

    const anchoColEmpresa = 78 - xEmpresa;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(nombreEmpresa, xEmpresa, 13.5, { maxWidth: anchoColEmpresa });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    if (nitEmpresa) doc.text(`NIT: ${nitEmpresa}`, xEmpresa, 21);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(`SECTORIZACIÓN DE ACTIVIDADES — ${tituloTipo}`, 122, 13.5, {
      align: 'center',
      maxWidth: 78
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('CÓDIGO: FT-OP-005', 166, 12.5);
    doc.text('VERSIÓN: V1', 166, 17);
    doc.text(`No: ${String(consecutivo).padStart(5, '0')}`, 166, 21.5);

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.line(14, 25, 198, 25);

    doc.setFillColor(226, 232, 240);
    doc.rect(14, 26.5, 184, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(`TIPO DE HOJA: ${tituloTipo}`, 17, 30.8);
    doc.setFontSize(8);
    doc.text(
      `HOJA ${paginaGrupo} DE ${totalPaginasGrupo} • TOTAL: ${totalTipo}`,
      195,
      30.8,
      { align: 'right' }
    );

    const vigenciaTxt = contratoVigente
      ? `${String(contratoVigente.fecha_inicio || '').slice(0, 10)} a ${String(contratoVigente.fecha_fin || '').slice(0, 10)}`
      : 'N/A';

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(`REASIG. UNIDAD: ${textoRango}`, 14, 38, { maxWidth: 94 });
    doc.text(`ZONA: ${zonaActiva?.zona_nombre || ''}`, 110, 38, { maxWidth: 42 });
    doc.text(`CONTRATO: ${contratoVigente?.numero_contrato || 'N/A'}`, 154, 38);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    let yActual = 43;
    doc.text(`VIGENCIA CONTRATO: ${vigenciaTxt}`, 14, yActual);
    yActual += 5;
    if (contratoVigente?.nombre_contrato) {
      doc.text(`OBJETO: ${contratoVigente.nombre_contrato}`, 14, yActual, { maxWidth: 184 });
      yActual += 5;
    }
    doc.text(`RESPONSABLE ENTREGA: ${responsable || usuario?.nombre || ''}`, 14, yActual);
  }

  async function imprimirPdfP005(consecutivo, fechaStr, listaOrdenes) {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });

    const nombreEmpresa =
      contratoVigente?.empresa_nombre ||
      zonaActiva?.empresa_nombre ||
      'SERVITODO ASOCIADOS S.A.S.';
    const nitEmpresa = contratoVigente?.nit || zonaActiva?.nit || '';
    const logoUrl =
      contratoVigente?.logo_url ||
      zonaActiva?.logo_url ||
      `${window.location.origin}/logo-servitodo.png`;
    const logoBase64 = await urlAbase64(logoUrl);

    const grupos = [
      {
        tituloTipo: 'RECONEXION',
        ordenes: listaOrdenes.filter((o) => clasificarGrupoPdf(o) === 'RECONEXIONES')
      },
      {
        tituloTipo: 'SUSPENSION / SEGUIMIENTO',
        ordenes: listaOrdenes.filter((o) => clasificarGrupoPdf(o) === 'SUSPENSIONES_SEGUIMIENTOS')
      },
      {
        tituloTipo: 'VISITA',
        ordenes: listaOrdenes.filter((o) => clasificarGrupoPdf(o) === 'VISITAS')
      }
    ].filter((g) => g.ordenes.length > 0);

    const startYBase = contratoVigente?.nombre_contrato ? 56 : 51;
    const textoRango = formatearRangoDisplay(fechaHoraInicio, fechaHoraFin);

    grupos.forEach((grupo, idx) => {
      const paginaInicioGrupo = idx === 0 ? 1 : doc.getNumberOfPages() + 1;
      if (idx > 0) doc.addPage('letter', 'portrait');

      const filasTabla = construirFilasPorCuadrilla(grupo.ordenes);

      autoTable(doc, {
        startY: startYBase,
        head: [['CUADRILLA', 'CANT.', 'ÓRDENES ASIGNADAS / SECTOR']],
        body: filasTabla,
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 2.5, valign: 'middle' },
        headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 55, fontStyle: 'bold' },
          1: { cellWidth: 15, halign: 'center' },
          2: { cellWidth: 114 }
        },
        margin: { top: startYBase }
      });

      const paginaFinGrupo = doc.getNumberOfPages();
      const totalPaginasGrupo = paginaFinGrupo - paginaInicioGrupo + 1;

      for (let p = paginaInicioGrupo; p <= paginaFinGrupo; p++) {
        doc.setPage(p);
        dibujarEncabezadoHoja(doc, {
          consecutivo,
          textoRango,
          nombreEmpresa,
          nitEmpresa,
          logoBase64,
          tituloTipo: grupo.tituloTipo,
          totalTipo: grupo.ordenes.length,
          paginaGrupo: p - paginaInicioGrupo + 1,
          totalPaginasGrupo
        });
      }
    });

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    const contratoSlug = contratoVigente?.numero_contrato
      ? String(contratoVigente.numero_contrato).replace(/[^a-zA-Z0-9]+/g, '_')
      : 'GENERAL';
    doc.save(`FT-OP-005_${contratoSlug}_${zonaSlug}_${fechaStr}_No${consecutivo}.pdf`);
  }

  async function verDetalleRecepcion(acta) {
    setActaSeleccionada(acta);
    const { data } = await supabase
      .from('actas_p005_detalle')
      .select(
        '*, cuadrillas(nombre), ordenes_operativas(contrato, direccion, actividad_folio, nombre_tecnico)'
      )
      .eq('acta_id', acta.id)
      .order('order_id');
    setDetalleActa(data || []);
  }

  async function toggleRecepcionFisica(detalle) {
    const nuevoEstado = !detalle.recibida_fisicamente;
    const { error } = await supabase
      .from('actas_p005_detalle')
      .update({
        recibida_fisicamente: nuevoEstado,
        fecha_recepcion: nuevoEstado ? new Date().toISOString() : null,
        estado_recepcion: nuevoEstado ? 'RECIBIDA_OK' : 'PENDIENTE'
      })
      .eq('id', detalle.id);
    if (error) {
      alert('Error actualizando recepción física: ' + error.message);
      return;
    }
    await verDetalleRecepcion(actaSeleccionada);
  }

  function resetearFiltrosDia() {
    const ventana = construirVentana14a14(fechaCorte || hoyBogota);
    setFechaHoraInicio(ventana.inicio);
    setFechaHoraFin(ventana.fin);
    setFiltroCuadrilla('TODAS');
    setFiltroActividad('TODAS');
    setFiltroEstado('TODOS');
    setIncluirEjecutadas(true);
    setIncluirBolsaGeneral(true);
  }

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-base text-white">Generar Acta de Entrega FT-OP-005</h3>
            <p className="text-xs text-slate-400">
              Contrato:{' '}
              <strong className="text-slate-200">
                {contratoVigente
                  ? `${contratoVigente.numero_contrato} (${contratoVigente.fecha_inicio} a ${contratoVigente.fecha_fin})`
                  : 'Contrato general de zona'}
              </strong>{' '}
              • Empresa:{' '}
              <strong className="text-emerald-400">
                {contratoVigente?.empresa_nombre || zonaActiva?.empresa_nombre}
              </strong>{' '}
              • Ventana por defecto: <strong>14:00 día anterior a 14:00 fecha de corte</strong> (excluye anuladas)
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Calendar size={12} /> Fecha de Corte
              </label>
              <input
                type="date"
                value={fechaCorte}
                onChange={(e) => aplicarFechaCorte(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Reasignación Inicio</label>
              <input
                type="datetime-local"
                value={fechaHoraInicio}
                onChange={(e) => setFechaHoraInicio(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Reasignación Fin</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="datetime-local"
                  value={fechaHoraFin}
                  onChange={(e) => setFechaHoraFin(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => aplicarFechaCorte(fechaCorte || hoyBogota)}
                  title="Restablecer ventana 14:00 día anterior a 14:00 de la fecha elegida"
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 px-2.5 py-2 rounded-lg cursor-pointer"
                >
                  14:00→14:00
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Responsable Entrega</label>
              <input
                type="text"
                value={responsable}
                onChange={(e) => setResponsable(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
              />
            </div>
            <button
              type="button"
              onClick={generarYDescargarP005}
              disabled={generando || ordenesFiltradas.length === 0}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg cursor-pointer"
            >
              <Plus size={16} />{' '}
              {generando ? 'Generando PDF...' : `Generar PDF (${ordenesFiltradas.length})`}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs items-end">
          <div>
            <label className="block text-slate-400 mb-1">Cuadrilla</label>
            <select
              value={filtroCuadrilla}
              onChange={(e) => setFiltroCuadrilla(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {opcionesCuadrilla.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Actividad</label>
            <select
              value={filtroActividad}
              onChange={(e) => setFiltroActividad(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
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
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {opcionesEstado.map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>
          </div>

          <div className="pb-1">
            <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={incluirEjecutadas}
                onChange={(e) => setIncluirEjecutadas(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800"
              />
              Incluir ejecutadas
            </label>
          </div>

          <div className="pb-1">
            <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={incluirBolsaGeneral}
                onChange={(e) => setIncluirBolsaGeneral(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800"
              />
              Incluir bolsa empresa
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={resetearFiltrosDia}
              className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 px-3 py-1.5 rounded-lg cursor-pointer"
            >
              <RotateCcw size={13} /> Restablecer
            </button>
          </div>
        </div>

        <div className="pt-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Filter size={13} className="text-blue-400" />
              {cargandoOrdenes
                ? 'Consultando órdenes por fecha_cambio_unidad...'
                : `Seleccionadas: ${ordenesFiltradas.length} (${ordenesOperativasActa.length} cuadrillas en acta) • Omitidas: ${anuladasOmitidas} anuladas`}
            </span>
          </div>

          {resumenCuadrillas.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {resumenCuadrillas.map((item) => (
                <span
                  key={item.cuadrilla}
                  className={`text-[11px] border px-2.5 py-1 rounded-md ${
                    item.esBolsa
                      ? 'bg-cyan-950/50 border-cyan-800 text-cyan-200'
                      : 'bg-slate-800/90 border-slate-700 text-slate-200'
                  }`}
                >
                  <strong>{item.cuadrilla}:</strong> {item.cantidad} órdenes
                  {item.esBolsa ? ' (bolsa general)' : ''}
                </span>
              ))}
            </div>
          )}

          <div className="overflow-x-auto max-h-60 border border-slate-800 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/80 text-slate-300 uppercase sticky top-0">
                <tr>
                  <th className="p-2.5">Orden</th>
                  <th className="p-2.5">Contrato</th>
                  <th className="p-2.5">Cuadrilla</th>
                  <th className="p-2.5">Técnico</th>
                  <th className="p-2.5">Actividad</th>
                  <th className="p-2.5">Estado</th>
                  <th className="p-2.5">Cambio Unidad</th>
                  <th className="p-2.5">Barrio / Dirección</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {ordenesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-5 text-center text-slate-400">
                      No hay órdenes con cambio de unidad en el rango seleccionado.
                    </td>
                  </tr>
                ) : (
                  ordenesFiltradas.map((o) => (
                    <tr key={o.order_id} className="hover:bg-slate-800/40">
                      <td className="p-2.5 font-mono font-semibold text-blue-400">{o.order_id}</td>
                      <td className="p-2.5 font-mono">{o.contrato || '-'}</td>
                      <td className="p-2.5">{o.desunidad || 'SIN CUADRILLA'}</td>
                      <td className="p-2.5 text-slate-200">{o.nombre_tecnico || '-'}</td>
                      <td className="p-2.5">{o.actividad_folio || '-'}</td>
                      <td className="p-2.5">
                        {o.estado_orden || (o.fecha_legalizacion ? 'LEGALIZADA' : 'ASIGNADA')}
                      </td>
                      <td className="p-2.5 whitespace-nowrap text-emerald-300">
                        {o.fecha_cambio_unidad
                          ? new Date(o.fecha_cambio_unidad).toLocaleString('es-CO')
                          : '-'}
                      </td>
                      <td className="p-2.5">
                        {[o.barrio, o.direccion].filter(Boolean).join(' • ') || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 font-semibold text-sm">
            Actas Generadas (Vigencia Custodia 5 Años)
          </div>
          <div className="divide-y divide-slate-800 max-h-96 overflow-y-auto">
            {actasHistorial.map((a) => (
              <div
                key={a.id}
                onClick={() => verDetalleRecepcion(a)}
                className={`p-4 flex items-center justify-between cursor-pointer hover:bg-slate-800/50 ${
                  actaSeleccionada?.id === a.id ? 'bg-slate-800/80' : ''
                }`}
              >
                <div>
                  <p className="font-mono text-sm font-bold text-blue-400">
                    FT-OP-005 No. {String(a.consecutivo).padStart(5, '0')}
                    {a.contratos?.numero_contrato ? (
                      <span className="ml-2 text-xs text-indigo-300 font-normal">
                        Contrato {a.contratos.numero_contrato}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-400">
                    Fecha: {a.fecha_acta} • Vence custodia: {a.fecha_vencimiento_custodia}
                  </p>
                </div>
                <span className="text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                  Ver recepción →
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 font-semibold text-sm">
            {actaSeleccionada
              ? `Recepción Física — Acta No. ${String(actaSeleccionada.consecutivo).padStart(5, '0')}`
              : 'Selecciona un acta para recibir folios físicos'}
          </div>
          <div className="divide-y divide-slate-800 max-h-96 overflow-y-auto">
            {detalleActa.map((d) => (
              <div key={d.id} className="p-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-mono font-bold text-white">
                    Orden {d.order_id} — Contrato {d.ordenes_operativas?.contrato}
                  </p>
                  <p className="text-slate-400">
                    {d.cuadrillas?.nombre} • {d.ordenes_operativas?.nombre_tecnico || 'Sin técnico'} •{' '}
                    {d.ordenes_operativas?.direccion}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleRecepcionFisica(d)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                    d.recibida_fisicamente
                      ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700'
                      : 'bg-amber-950/80 text-amber-300 border border-amber-700'
                  }`}
                >
                  {d.recibida_fisicamente ? (
                    <>
                      <CheckCircle2 size={14} /> Recibida
                    </>
                  ) : (
                    <>
                      <Clock size={14} /> Pendiente
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
