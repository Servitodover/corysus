import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Upload,
  FileText,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const RE_ACTA = /ACTA DE (?:SEGUIMIENTO\s+)?SUSPENSI[ÓO]N No:\s*(\d+)/i;
const RE_ACTA_FLEX = /ACTA\s+DE\s+(?:SEGUIMIENTO\s+)?SUSPENS[IÍÓ]N\s*(?:No\.?|N[°º]?|#)?\s*[:\-]?\s*(\d+)/i;
const RE_CONTRATO = /Contrato:\s*(\d+)/i;
const RE_PRODUCTO = /Producto:\s*\|?\s*(\d+)/i;
const RE_PERIODO = /Periodo Factura\s*\|?\s*(\d{1,2}[\s\/\-]\d{4}|\d{4}[\s\/\-]\d{1,2})/i;
const RE_DEUDA = /Valor deuda:\s*\|?\s*\$?\s*([\d,\.]+)/i;
const RE_MORA = /Saldo en mora\s*:\s*\|?\s*\$?\s*([\d,\.]+)/i;
const RE_JUR = /C\.\s*Cobro Juridico\s*:\s*\|?\s*\$?\s*([\d,\.]*)/i;
const RE_INV = /C\.\s*Investigaci[óo]n\s*:\s*\|?\s*\$?\s*([\d,\.]*)/i;
const RE_FACT = /Facturas con Deuda\s*:\s*(\d+)/i;

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function limpiarTextoPdf(raw) {
  return String(raw || '')
    .replace(/\u00A0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarPeriodoFactura(raw) {
  if (!raw) return null;
  const limpio = String(raw).trim().replace(/\s+/g, ' ');
  const mMesAnio = limpio.match(/^(\d{1,2})[\s\/\-](\d{4})$/);
  if (mMesAnio) {
    return `${mMesAnio[1].padStart(2, '0')} ${mMesAnio[2]}`;
  }
  const mAnioMes = limpio.match(/^(\d{4})[\s\/\-](\d{1,2})$/);
  if (mAnioMes) {
    return `${mAnioMes[2].padStart(2, '0')} ${mAnioMes[1]}`;
  }
  return limpio;
}

function esSuspensionOSeguimiento(orden) {
  const txt = `${normalizarTexto(orden?.actividad_folio)} ${normalizarTexto(orden?.actividad_desc)}`;
  if (txt.includes('RECONEX') || txt.includes('RECO')) return false;
  return txt.includes('SUSPEN') || txt.includes('SEGUIM');
}

function parseCop(raw) {
  if (!raw) return null;
  let s = String(raw).replace(/[^\d,\.]/g, '').trim();
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    const parts = s.split(',');
    s = parts[parts.length - 1].length === 3 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (s.includes('.')) {
    const parts = s.split('.');
    if (parts.length > 2 || parts[parts.length - 1].length === 3) {
      s = s.replace(/\./g, '');
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

async function calcularSha256(buffer) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function construirTextoPagina(items = []) {
  const ordenados = [...items].sort((a, b) => {
    const ya = a?.transform?.[5] ?? 0;
    const yb = b?.transform?.[5] ?? 0;
    if (Math.abs(ya - yb) > 3) return yb - ya;
    const xa = a?.transform?.[4] ?? 0;
    const xb = b?.transform?.[4] ?? 0;
    return xa - xb;
  });
  return ordenados.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
}

async function extraerRegistrosPdf(file) {
  const buffer = await file.arrayBuffer();
  const sha256 = await calcularSha256(buffer.slice(0));
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const porOrden = new Map();
  let paginasConTexto = 0;

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const txt = construirTextoPagina(content.items);
    const txtPlano = limpiarTextoPdf(txt);
    if (txtPlano.length > 0) paginasConTexto += 1;

    const mActa = RE_ACTA.exec(txt) || RE_ACTA_FLEX.exec(txtPlano);
    if (!mActa) continue;

    const orderId = Number(mActa[1]);
    const mDeuda = RE_DEUDA.exec(txt) || RE_DEUDA.exec(txtPlano);
    const mMora = RE_MORA.exec(txt) || RE_MORA.exec(txtPlano);
    const mJur = RE_JUR.exec(txt) || RE_JUR.exec(txtPlano);
    const mInv = RE_INV.exec(txt) || RE_INV.exec(txtPlano);
    const mFact = RE_FACT.exec(txt) || RE_FACT.exec(txtPlano);
    const mCon = RE_CONTRATO.exec(txt) || RE_CONTRATO.exec(txtPlano);
    const mPro = RE_PRODUCTO.exec(txt) || RE_PRODUCTO.exec(txtPlano);
    const mPer = RE_PERIODO.exec(txt) || RE_PERIODO.exec(txtPlano);

    const periodoNormalizado = mPer ? normalizarPeriodoFactura(mPer[1]) : null;
    const prev = porOrden.get(orderId);

    const deudaVal = mDeuda ? parseCop(mDeuda[1]) : null;
    const moraVal = mMora ? parseCop(mMora[1]) : null;
    const jurVal = mJur ? parseCop(mJur[1]) || 0 : 0;
    const invVal = mInv ? parseCop(mInv[1]) || 0 : 0;
    const factVal = mFact ? Number(mFact[1]) : null;

    porOrden.set(orderId, {
      order_id: orderId,
      contrato: mCon ? Number(mCon[1]) : prev?.contrato ?? null,
      producto: mPro ? Number(mPro[1]) : prev?.producto ?? null,
      periodo_factura: periodoNormalizado || prev?.periodo_factura || null,
      valor_deuda: deudaVal !== null ? deudaVal : prev?.valor_deuda ?? null,
      saldo_mora: moraVal !== null ? moraVal : prev?.saldo_mora ?? null,
      cobro_juridico: jurVal || prev?.cobro_juridico || 0,
      investigacion: invVal || prev?.investigacion || 0,
      facturas_deuda: factVal !== null ? factVal : prev?.facturas_deuda ?? null
    });
  }

  return {
    nombre_archivo: file.name,
    archivo_sha256: sha256,
    total_paginas: pdf.numPages,
    paginas_con_texto: paginasConTexto,
    registros: Array.from(porOrden.values())
  };
}

export default function ModuloCarteraPDF({ zonaActiva, usuario, onCarteraActualizada }) {
  const [historial, setHistorial] = useState([]);
  const [totalHistorial, setTotalHistorial] = useState(0);
  const [paginaActual, setPaginaActual] = useState(1);
  const [tamanoPagina, setTamanoPagina] = useState(15);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [forzarDuplicado, setForzarDuplicado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (zonaActiva?.zona_id) {
      setPaginaActual(1);
      cargarHistorial(1, tamanoPagina);
    }
  }, [zonaActiva?.zona_id]);

  async function cargarHistorial(pagina = paginaActual, tamano = tamanoPagina) {
    if (!zonaActiva?.zona_id) return;
    setCargandoHistorial(true);
    const desde = (pagina - 1) * tamano;
    const hasta = desde + tamano - 1;

    const { data, count, error: errHist } = await supabase
      .from('importaciones_cartera_pdf')
      .select('*', { count: 'exact' })
      .eq('zona_id', zonaActiva.zona_id)
      .order('creado_en', { ascending: false })
      .range(desde, hasta);

    if (errHist) {
      setError('Error cargando historial PDF: ' + errHist.message);
    }
    setHistorial(data || []);
    setTotalHistorial(typeof count === 'number' ? count : (data || []).length);
    setCargandoHistorial(false);
  }

  function cambiarPagina(nuevaPagina) {
    const totalPaginas = Math.max(1, Math.ceil(totalHistorial / tamanoPagina));
    const clamped = Math.min(Math.max(1, nuevaPagina), totalPaginas);
    setPaginaActual(clamped);
    cargarHistorial(clamped, tamanoPagina);
  }

  function cambiarTamanoPagina(nuevoTamano) {
    const tam = Number(nuevoTamano) || 15;
    setTamanoPagina(tam);
    setPaginaActual(1);
    cargarHistorial(1, tam);
  }

  async function onSeleccionarArchivos(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !zonaActiva?.zona_id) return;

    setProcesando(true);
    setError('');
    setMensaje('');
    setPreview(null);

    try {
      const resultados = [];
      for (const file of files) {
        const parsed = await extraerRegistrosPdf(file);

        const { data: existente } = await supabase
          .from('importaciones_cartera_pdf')
          .select('id, nombre_archivo, creado_en, ordenes_actualizadas')
          .eq('zona_id', zonaActiva.zona_id)
          .eq('archivo_sha256', parsed.archivo_sha256)
          .maybeSingle();

        resultados.push({
          ...parsed,
          yaCargado: Boolean(existente),
          cargaPrevia: existente || null
        });
      }
      setPreview(resultados);
    } catch (err) {
      setError('Error leyendo PDF(s): ' + (err.message || err));
    } finally {
      setProcesando(false);
    }
  }

  async function confirmarCarga() {
    if (!preview || preview.length === 0 || !zonaActiva?.zona_id) return;
    setProcesando(true);
    setError('');
    setMensaje('');

    try {
      let totalActualizadas = 0;
      let totalNoEncontradas = 0;
      let totalSinMatchZona = 0;
      let archivosOmitidos = 0;

      for (const item of preview) {
        if (item.yaCargado && !forzarDuplicado) {
          archivosOmitidos += 1;
          continue;
        }

        if (!item.registros || item.registros.length === 0) {
          throw new Error(
            `El archivo ${item.nombre_archivo} no tuvo órdenes detectadas; no se registró en el historial.`
          );
        }

        const ids = item.registros.map((r) => r.order_id);
        const ordenesZonaMap = new Map();

        for (let i = 0; i < ids.length; i += 500) {
          const chunk = ids.slice(i, i + 500);
          const { data: rows, error: errQ } = await supabase
            .from('ordenes_operativas')
            .select('order_id, actividad_folio, actividad_desc')
            .eq('zona_id', zonaActiva.zona_id)
            .in('order_id', chunk);
          if (errQ) throw errQ;
          (rows || []).forEach((r) => ordenesZonaMap.set(Number(r.order_id), r));
        }

        let actualizadas = 0;
        let noEncontradas = 0;
        let sinMatchZona = 0;
        const detalles = [];

        for (const reg of item.registros) {
          const ordenBd = ordenesZonaMap.get(reg.order_id);
          if (!ordenBd) sinMatchZona += 1;
          const aplica = ordenBd && esSuspensionOSeguimiento(ordenBd);

          if (aplica) {
            const payloadUpdate = {
              cobro_juridico: reg.cobro_juridico,
              investigacion: reg.investigacion,
              facturas_deuda: reg.facturas_deuda,
              acta_cedenar_origen: item.nombre_archivo,
              cartera_actualizada_en: new Date().toISOString()
            };
            if (reg.valor_deuda !== null) payloadUpdate.valor_deuda = reg.valor_deuda;
            if (reg.saldo_mora !== null) payloadUpdate.saldo_mora = reg.saldo_mora;
            if (reg.periodo_factura) payloadUpdate.periodo_factura = reg.periodo_factura;

            const { error: errUpd } = await supabase
              .from('ordenes_operativas')
              .update(payloadUpdate)
              .eq('zona_id', zonaActiva.zona_id)
              .eq('order_id', reg.order_id);
            if (errUpd) throw errUpd;
            actualizadas += 1;
          } else {
            noEncontradas += 1;
          }

          detalles.push({
            ...reg,
            zona_id: zonaActiva.zona_id,
            encontrada_en_ordenes: Boolean(aplica)
          });
        }

        const { data: imp, error: errImp } = await supabase
          .from('importaciones_cartera_pdf')
          .upsert(
            {
              empresa_id: zonaActiva.empresa_id,
              zona_id: zonaActiva.zona_id,
              nombre_archivo: item.nombre_archivo,
              archivo_sha256: item.archivo_sha256,
              total_paginas: item.total_paginas,
              ordenes_detectadas: item.registros.length,
              ordenes_actualizadas: actualizadas,
              ordenes_no_encontradas: noEncontradas,
              creado_por: usuario?.nombre || usuario?.email || 'USUARIO'
            },
            { onConflict: 'zona_id,archivo_sha256' }
          )
          .select()
          .single();

        if (errImp) throw errImp;

        if (detalles.length > 0 && imp?.id) {
          for (let i = 0; i < detalles.length; i += 500) {
            const chunk = detalles.slice(i, i + 500).map((d) => ({ ...d, importacion_id: imp.id }));
            const { error: errDet } = await supabase
              .from('cartera_pdf_detalle')
              .upsert(chunk, { onConflict: 'importacion_id,order_id' });
            if (errDet) throw errDet;
          }
        }

        totalActualizadas += actualizadas;
        totalNoEncontradas += noEncontradas;
        totalSinMatchZona += sinMatchZona;
      }

      setMensaje(
        `Proceso finalizado: ${totalActualizadas} orden(es) actualizadas, ${totalNoEncontradas} no encontradas/no aplican (${totalSinMatchZona} sin match en esta zona), ${archivosOmitidos} archivo(s) duplicado(s) omitido(s).`
      );
      setPreview(null);
      setPaginaActual(1);
      await cargarHistorial(1, tamanoPagina);
      if (onCarteraActualizada) onCarteraActualizada();
    } catch (err) {
      setError('Error guardando cartera en Supabase: ' + (err.message || err));
    } finally {
      setProcesando(false);
    }
  }

  const hayRegistrosValidos =
    Array.isArray(preview) &&
    preview.some((item) => (!item.yaCargado || forzarDuplicado) && (item.registros?.length || 0) > 0);

  const totalPaginas = Math.max(1, Math.ceil(totalHistorial / tamanoPagina));
  const inicioRango = totalHistorial === 0 ? 0 : (paginaActual - 1) * tamanoPagina + 1;
  const finRango = Math.min(totalHistorial, paginaActual * tamanoPagina);

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <FileText size={18} className="text-emerald-400" />
              Captura de Cartera desde Actas PDF — {zonaActiva?.zona_nombre}
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Sube uno o varios PDFs de actas de suspensión o seguimiento de CEDENAR. Valida por SHA-256 y actualiza cartera en órdenes de <strong>Suspensión / Seguimiento</strong> sin sobrescribir con nulos.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2 rounded-lg cursor-pointer">
            <Upload size={16} />
            {procesando ? 'Procesando...' : 'Seleccionar PDF(s)'}
            <input
              type="file"
              accept=".pdf,application/pdf"
              multiple
              disabled={procesando}
              onChange={onSeleccionarArchivos}
              className="hidden"
            />
          </label>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={forzarDuplicado}
            onChange={(e) => setForzarDuplicado(e.target.checked)}
            className="rounded border-slate-600 bg-slate-800"
          />
          Permitir reprocesar si el PDF ya existe en el historial de esta zona
        </label>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/60 border border-red-800 text-red-200 text-xs">
            {error}
          </div>
        )}
        {mensaje && (
          <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-800 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 size={16} /> {mensaje}
          </div>
        )}

        {preview && (
          <div className="border border-slate-800 rounded-lg overflow-hidden">
            <div className="p-3 bg-slate-800/80 flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Previsualización ({preview.length} archivo(s))
              </span>
              <button
                type="button"
                onClick={confirmarCarga}
                disabled={procesando || !hayRegistrosValidos}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg cursor-pointer"
              >
                Confirmar y cargar cartera
              </button>
            </div>
            <div className="divide-y divide-slate-800 text-xs max-h-72 overflow-y-auto">
              {preview.map((item) => {
                const sumaDeuda = item.registros.reduce((acc, r) => acc + (r.valor_deuda || 0), 0);
                const sumaMora = item.registros.reduce((acc, r) => acc + (r.saldo_mora || 0), 0);
                return (
                  <div key={item.archivo_sha256} className="p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-white">{item.nombre_archivo}</p>
                      <p className="text-slate-400">
                        {item.total_paginas} págs. ({item.paginas_con_texto} con texto) • {item.registros.length} órdenes únicas • Deuda:{' '}
                        <strong className="text-slate-200">${sumaDeuda.toLocaleString('es-CO')}</strong> • Mora:{' '}
                        <strong className="text-amber-300">${sumaMora.toLocaleString('es-CO')}</strong>
                      </p>
                      {item.total_paginas > 0 && item.registros.length === 0 && (
                        <p className="text-rose-300 mt-1">
                          No se detectaron actas con texto legible en este PDF (revisar si es escaneado o formato distinto).
                        </p>
                      )}
                    </div>
                    {item.yaCargado ? (
                      <span className="inline-flex items-center gap-1 text-[11px] bg-amber-950/70 border border-amber-700 text-amber-300 px-2.5 py-1 rounded-full">
                        <AlertTriangle size={12} /> Ya cargado ({item.cargaPrevia?.ordenes_actualizadas || 0} act.)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-950/70 border border-emerald-700 text-emerald-300 px-2.5 py-1 rounded-full">
                        <CheckCircle2 size={12} /> Archivo nuevo
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h4 className="font-semibold text-sm">
            Historial de PDFs cargados ({totalHistorial}) — {zonaActiva?.zona_nombre}
          </h4>
          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-400 flex items-center gap-1.5">
              Filas:
              <select
                value={tamanoPagina}
                onChange={(e) => cambiarTamanoPagina(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-white"
              >
                <option value={10}>10</option>
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => cargarHistorial(paginaActual, tamanoPagina)}
              className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 rounded-lg cursor-pointer"
            >
              <RefreshCw size={13} className={cargandoHistorial ? 'animate-spin' : ''} /> Actualizar
            </button>
          </div>
        </div>

        <div className="overflow-x-auto overflow-y-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/95 text-slate-300 uppercase sticky top-0 z-10">
              <tr>
                <th className="p-3">Archivo</th>
                <th className="p-3">Págs.</th>
                <th className="p-3">Detectadas</th>
                <th className="p-3">Actualizadas</th>
                <th className="p-3">No encontradas</th>
                <th className="p-3">Usuario</th>
                <th className="p-3">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {historial.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-5 text-center text-slate-400">
                    Aún no se han cargado PDFs de cartera en esta zona.
                  </td>
                </tr>
              ) : (
                historial.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-medium text-white">{h.nombre_archivo}</td>
                    <td className="p-3 font-mono">{h.total_paginas}</td>
                    <td className="p-3 font-mono">{h.ordenes_detectadas}</td>
                    <td className="p-3 font-mono text-emerald-400 font-semibold">{h.ordenes_actualizadas}</td>
                    <td className="p-3 font-mono text-amber-300">{h.ordenes_no_encontradas}</td>
                    <td className="p-3 text-slate-300">{h.creado_por || '-'}</td>
                    <td className="p-3 whitespace-nowrap text-slate-400">
                      {h.creado_en ? new Date(h.creado_en).toLocaleString('es-CO') : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-3 border-t border-slate-800 bg-slate-900/90 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <span>
            Mostrando {inicioRango}–{finRango} de {totalHistorial} registro(s) • Página {paginaActual} de {totalPaginas}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => cambiarPagina(paginaActual - 1)}
              disabled={cargandoHistorial || paginaActual <= 1}
              className="inline-flex items-center gap-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white px-2.5 py-1.5 rounded-lg cursor-pointer"
            >
              <ChevronLeft size={14} /> Anterior
            </button>
            <button
              type="button"
              onClick={() => cambiarPagina(paginaActual + 1)}
              disabled={cargandoHistorial || paginaActual >= totalPaginas}
              className="inline-flex items-center gap-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white px-2.5 py-1.5 rounded-lg cursor-pointer"
            >
              Siguiente <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

