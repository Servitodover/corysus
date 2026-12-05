import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CheckCircle2, Clock, Plus, Filter, RotateCcw, Printer } from 'lucide-react';

function normalizarTexto(txt) {
  return String(txt || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function clasificarGrupoPdf(orden) {
  const folio = normalizarTexto(orden?.actividad_folio);
  const desc = normalizarTexto(orden?.actividad_desc);
  const clasif = normalizarTexto(orden?.actividad_clasificada);
  const texto = `${folio} ${desc} ${clasif}`;

  if (folio === 'RECONEXION' || texto.includes('RECONEX')) {
    return 'RECONEXIONES';
  }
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

export default function ModuloP005({ zonaActiva, usuario }) {
  const hoyBogota = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

  const ayerBogota = useMemo(() => {
    const d = new Date(`${hoyBogota}T12:00:00-05:00`);
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  }, [hoyBogota]);

  const [fechaDesde, setFechaDesde] = useState(ayerBogota);
  const [fechaHasta, setFechaHasta] = useState(hoyBogota);
  const [estadoImpresion, setEstadoImpresion] = useState('NO_IMPRESAS');

  const [contratoVigente, setContratoVigente] = useState(null);
  const [ordenesFecha, setOrdenesFecha] = useState([]);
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
  const [marcandoImpresas, setMarcandoImpresas] = useState(false);

  useEffect(() => {
    if (usuario?.nombre && !responsable) {
      setResponsable(usuario.nombre);
    }
  }, [usuario, responsable]);

  useEffect(() => {
    if (!zonaActiva) return;
    cargarContratoYActas();
  }, [zonaActiva]);

  useEffect(() => {
    if (!zonaActiva || !fechaHasta) return;
    cargarOrdenesParaSectorizar();
  }, [zonaActiva, fechaDesde, fechaHasta, estadoImpresion]);

  async function cargarContratoYActas() {
    const [{ data: contratosZona }, { data: actas }] = await Promise.all([
      supabase
        .from('contratos')
        .select('*')
        .eq('zona_id', zonaActiva.zona_id)
        .order('creado_en', { ascending: false }),
      supabase
        .from('actas_p005')
        .select('*, contratos(numero_contrato, nombre_contrato)')
        .eq('zona_id', zonaActiva.zona_id)
        .order('consecutivo', { ascending: false })
        .limit(50)
    ]);

    let contratoElegido =
      (contratosZona || []).find((c) => c.activo === true) ||
      (contratosZona || [])[0] ||
      null;

    if (!contratoElegido && zonaActiva.empresa_id) {
      const { data: contratosEmpresa } = await supabase
        .from('contratos')
        .select('*')
        .eq('empresa_id', zonaActiva.empresa_id)
        .order('creado_en', { ascending: false });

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
    const inicioBase = fechaDesde || fechaHasta;
    const inicioVentana = `${inicioBase}T00:00:00-05:00`;
    const finVentana = `${fechaHasta}T23:59:59.999-05:00`;

    let query = supabase
      .from('ordenes_operativas')
      .select(
        'order_id, contrato, cuadrilla_id, operating_unit_id, desunidad, actividad_folio, actividad_desc, actividad_clasificada, estado_orden, barrio, direccion, fecha_asignacion, fecha_legalizacion, impreso_p005, fecha_impresion_p005, acta_p005_id'
      )
      .eq('zona_id', zonaActiva.zona_id)
      .gte('fecha_asignacion', inicioVentana)
      .lte('fecha_asignacion', finVentana)
      .order('desunidad', { ascending: true })
      .order('order_id', { ascending: true })
      .limit(5000);

    if (estadoImpresion === 'NO_IMPRESAS') {
      query = query.eq('impreso_p005', false);
    } else if (estadoImpresion === 'IMPRESAS') {
      query = query.eq('impreso_p005', true);
    }

    const { data, error } = await query;
    setOrdenesFecha(!error ? data || [] : []);
    setFiltroCuadrilla('TODAS');
    setFiltroActividad('TODAS');
    setFiltroEstado('TODOS');
    setCargandoOrdenes(false);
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
      const cuadrillaNombre = (o.desunidad || 'SIN CUADRILLA').trim();
      const esBolsa = esCuadrillaGeneral(o, zonaActiva, contratoVigente);

      if (!incluirBolsaGeneral && esBolsa) {
        return false;
      }
      if (filtroCuadrilla !== 'TODAS' && cuadrillaNombre !== filtroCuadrilla) {
        return false;
      }
      if (filtroActividad !== 'TODAS' && (o.actividad_folio || '').trim() !== filtroActividad) {
        return false;
      }
      if (filtroEstado !== 'TODOS' && (o.estado_orden || '').trim() !== filtroEstado) {
        return false;
      }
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

  const ordenesOperativasImprimibles = useMemo(
    () => ordenesFiltradas.filter((o) => !esCuadrillaGeneral(o, zonaActiva, contratoVigente)),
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

  async function marcarOrdenesComoImpresas(listaOrdenes, actaId = null) {
    const elegibles = listaOrdenes.filter(
      (o) => !esCuadrillaGeneral(o, zonaActiva, contratoVigente)
    );
    const ids = elegibles.map((o) => o.order_id).filter(Boolean);
    if (ids.length === 0) return;

    const ahoraIso = new Date().toISOString();
    const chunkSize = 500;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const lote = ids.slice(i, i + chunkSize);
      const payload = {
        impreso_p005: true,
        fecha_impresion_p005: ahoraIso
      };
      if (actaId) payload.acta_p005_id = actaId;

      const { error } = await supabase
        .from('ordenes_operativas')
        .update(payload)
        .in('order_id', lote);

      if (error) throw error;
    }
  }

  async function manejarMarcarVisiblesImpresas() {
    if (ordenesOperativasImprimibles.length === 0) {
      alert('No hay órdenes de cuadrillas operativas pendientes para marcar (las de bolsa general no se marcan).');
      return;
    }
    const ok = window.confirm(
      `¿Marcar ${ordenesOperativasImprimibles.length} orden(es) de cuadrillas operativas como YA IMPRESAS en FT-OP-005?\n(Las órdenes de la bolsa/empresa general permanecerán sin marcar).`
    );
    if (!ok) return;

    setMarcandoImpresas(true);
    try {
      await marcarOrdenesComoImpresas(ordenesOperativasImprimibles);
      await cargarOrdenesParaSectorizar();
    } catch (err) {
      alert('Error al marcar órdenes como impresas: ' + err.message);
    } finally {
      setMarcandoImpresas(false);
    }
  }

  async function generarYDescargarP005() {
    if (ordenesFiltradas.length === 0) {
      alert('No hay órdenes que coincidan con el filtro seleccionado para generar el acta.');
      return;
    }

    setGenerando(true);
    try {
      const payloadActa = {
        empresa_id: zonaActiva.empresa_id,
        zona_id: zonaActiva.zona_id,
        fecha_acta: fechaHasta,
        responsable_entrega: responsable || usuario?.nombre || 'ADMINISTRADOR'
      };
      if (contratoVigente?.id) {
        payloadActa.contrato_id = contratoVigente.id;
      }

      const { data: nuevaActa, error: errActa } = await supabase
        .from('actas_p005')
        .insert(payloadActa)
        .select()
        .single();

      if (errActa) throw errActa;

      const detallesInsert = ordenesOperativasImprimibles
        .filter((o) => o.cuadrilla_id)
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

      await marcarOrdenesComoImpresas(ordenesOperativasImprimibles, nuevaActa.id);
      await imprimirPdfP005(nuevaActa.consecutivo, fechaHasta, ordenesFiltradas);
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
    fechaStr,
    nombreEmpresa,
    nitEmpresa,
    logoBase64,
    tituloTipo,
    totalTipo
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
    if (nitEmpresa) {
      doc.text(`NIT: ${nitEmpresa}`, xEmpresa, 21);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(
      `SECTORIZACIÓN DE ACTIVIDADES — ${tituloTipo}`,
      122,
      13.5,
      { align: 'center', maxWidth: 78 }
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('CÓDIGO: FT-OP-005', 166, 12.5);
    doc.text('VERSIÓN: V1', 166, 17);
    doc.text(`No: ${String(consecutivo).padStart(5, '0')}`, 166, 21.5);

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.line(14, 25, 198, 25);

    const textoRango =
      fechaDesde && fechaDesde !== fechaHasta
        ? `${fechaDesde} a ${fechaHasta}`
        : fechaStr;

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`FECHA ASIG.: ${textoRango}`, 14, 30.5);
    doc.text(`ZONA: ${zonaActiva?.zona_nombre || ''}`, 78, 30.5);
    doc.text(`CONTRATO: ${contratoVigente?.numero_contrato || 'N/A'}`, 140, 30.5);
    doc.text(`TOTAL: ${totalTipo}`, 178, 30.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    if (contratoVigente?.nombre_contrato) {
      doc.text(`OBJETO: ${contratoVigente.nombre_contrato}`, 14, 36, { maxWidth: 184 });
    }
    doc.text(
      `RESPONSABLE ENTREGA: ${responsable || usuario?.nombre || ''}`,
      14,
      contratoVigente?.nombre_contrato ? 41 : 36
    );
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

    const ordenesSuspSeg = listaOrdenes.filter(
      (o) => clasificarGrupoPdf(o) === 'SUSPENSIONES_SEGUIMIENTOS'
    );
    const ordenesRecon = listaOrdenes.filter(
      (o) => clasificarGrupoPdf(o) === 'RECONEXIONES'
    );

    const hojas = [
      {
        tituloTipo: 'SEGUIMIENTOS Y SUSPENSIONES',
        ordenes: ordenesSuspSeg
      },
      {
        tituloTipo: 'RECONEXIONES',
        ordenes: ordenesRecon
      }
    ].filter((h) => h.ordenes.length > 0);

    const startYBase = contratoVigente?.nombre_contrato ? 45 : 40;

    hojas.forEach((hoja, idx) => {
      if (idx > 0) {
        doc.addPage('letter', 'portrait');
      }

      dibujarEncabezadoHoja(doc, {
        consecutivo,
        fechaStr,
        nombreEmpresa,
        nitEmpresa,
        logoBase64,
        tituloTipo: hoja.tituloTipo,
        totalTipo: hoja.ordenes.length
      });

      const filasTabla = construirFilasPorCuadrilla(hoja.ordenes);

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
        }
      });
    });

    const zonaSlug = String(zonaActiva?.zona_nombre || 'ZONA').replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`FT-OP-005_${zonaSlug}_${fechaStr}_No${consecutivo}.pdf`);
  }

  async function verDetalleRecepcion(acta) {
    setActaSeleccionada(acta);
    const { data } = await supabase
      .from('actas_p005_detalle')
      .select('*, cuadrillas(nombre), ordenes_operativas(contrato, direccion, actividad_folio)')
      .eq('acta_id', acta.id)
      .order('order_id');
    setDetalleActa(data || []);
  }

  async function toggleRecepcionFisica(detalle) {
    const nuevoEstado = !detalle.recibida_fisicamente;
    await supabase
      .from('actas_p005_detalle')
      .update({
        recibida_fisicamente: nuevoEstado,
        fecha_recepcion: nuevoEstado ? new Date().toISOString() : null,
        estado_recepcion: nuevoEstado ? 'RECIBIDA_OK' : 'PENDIENTE'
      })
      .eq('id', detalle.id);
    verDetalleRecepcion(actaSeleccionada);
  }

  function resetearFiltrosDia() {
    setFechaDesde(ayerBogota);
    setFechaHasta(hoyBogota);
    setEstadoImpresion('NO_IMPRESAS');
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
              • PDF en hojas separadas: Seguimientos/Suspensiones y Reconexiones
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Asig. Desde</label>
              <input
                type="date"
                value={fechaDesde}
                onChange={(e) => setFechaDesde(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Asig. Hasta</label>
              <input
                type="date"
                value={fechaHasta}
                onChange={(e) => setFechaHasta(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Control Impresión</label>
              <select
                value={estadoImpresion}
                onChange={(e) => setEstadoImpresion(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
              >
                <option value="NO_IMPRESAS">Solo pendientes de imprimir</option>
                <option value="TODAS">Todas (incluye ya impresas)</option>
                <option value="IMPRESAS">Solo ya impresas en P005</option>
              </select>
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
              onClick={manejarMarcarVisiblesImpresas}
              disabled={marcandoImpresas || ordenesOperativasImprimibles.length === 0}
              className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-200 text-sm font-medium px-3.5 py-2 rounded-lg cursor-pointer"
            >
              <Printer size={15} />
              {marcandoImpresas
                ? 'Marcando...'
                : `Marcar cuadrillas (${ordenesOperativasImprimibles.length})`}
            </button>
            <button
              type="button"
              onClick={generarYDescargarP005}
              disabled={generando || ordenesFiltradas.length === 0}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg cursor-pointer"
            >
              <Plus size={16} />{' '}
              {generando
                ? 'Generando PDF...'
                : `Generar PDF (${ordenesFiltradas.length} / marca ${ordenesOperativasImprimibles.length})`}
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
                ? 'Consultando órdenes asignadas...'
                : `Seleccionadas: ${ordenesFiltradas.length} (${ordenesOperativasImprimibles.length} cuadrillas a marcar + ${ordenesFiltradas.length - ordenesOperativasImprimibles.length} bolsa general sin marcar)`}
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
                  {item.esBolsa ? ' (sin marcar)' : ''}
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
                  <th className="p-2.5">Actividad</th>
                  <th className="p-2.5">Estado</th>
                  <th className="p-2.5">Impresión P005</th>
                  <th className="p-2.5">Barrio / Dirección</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {ordenesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-5 text-center text-slate-400">
                      No hay órdenes asignadas pendientes con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  ordenesFiltradas.map((o) => {
                    const esBolsa = esCuadrillaGeneral(o, zonaActiva, contratoVigente);
                    return (
                      <tr key={o.order_id} className="hover:bg-slate-800/40">
                        <td className="p-2.5 font-mono font-semibold text-blue-400">{o.order_id}</td>
                        <td className="p-2.5 font-mono">{o.contrato || '-'}</td>
                        <td className="p-2.5">{o.desunidad || 'SIN CUADRILLA'}</td>
                        <td className="p-2.5">{o.actividad_folio || '-'}</td>
                        <td className="p-2.5">
                          {o.estado_orden || (o.fecha_legalizacion ? 'LEGALIZADA' : 'ASIGNADA')}
                        </td>
                        <td className="p-2.5">
                          {esBolsa ? (
                            <span className="text-cyan-300 font-semibold">Relación (Sin marcar)</span>
                          ) : o.impreso_p005 ? (
                            <span className="text-emerald-400 font-semibold">Ya impresa</span>
                          ) : (
                            <span className="text-amber-300 font-semibold">Pendiente</span>
                          )}
                        </td>
                        <td className="p-2.5">
                          {[o.barrio, o.direccion].filter(Boolean).join(' • ') || '-'}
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
                    {d.cuadrillas?.nombre} • {d.ordenes_operativas?.direccion}
                  </p>
                </div>
                <button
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