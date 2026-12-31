import ExcelJS from 'exceljs';

function toNum(v, fallback = 0) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeSheetName(name, fallback = 'HOJA') {
  const clean = String(name || fallback)
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 31);
  return clean || fallback;
}

function normalizarTexto(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function esReconexion(o) {
  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  return (
    folio.includes('RECO') ||
    desc.includes('RECO') ||
    folio.includes('RECONEX') ||
    desc.includes('RECONEX')
  );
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

function styleHeaderRow(row, bgColor = '1E293B', fgColor = 'FFFFFF') {
  row.font = { bold: true, color: { argb: `FF${fgColor}` }, size: 10 };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${bgColor}` }
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF475569' } },
      bottom: { style: 'thin', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } }
    };
  });
}

function styleTotalRow(row, bgColor = 'E2E8F0') {
  row.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${bgColor}` }
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } }
    };
  });
}

function applyBorders(row) {
  row.eachCell((cell) => {
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
    };
  });
}

function setAutoWidths(ws, minWidth = 12, maxWidth = 36) {
  ws.columns.forEach((col) => {
    let maxLen = minWidth;
    col.eachCell({ includeEmpty: false }, (cell) => {
      const val = cell.value;
      const text =
        val && typeof val === 'object' && val.formula
          ? '000,000,000'
          : String(val ?? '');
      if (text.length > maxLen) maxLen = text.length;
    });
    col.width = Math.min(maxWidth, Math.max(minWidth, maxLen + 3));
  });
}

/**
 * Genera y descarga un Excel (.xlsx) editable con:
 * - ACTA_9_RESUMEN (cuadrillas normales, especiales, efectividad, caja, financiación y recaudo)
 * - INFORME_ACTIVIDADES (urbano/rural, pagos, sin reconexión y anuladas con fórmulas)
 * - BASE_FILTRADA (órdenes del período/contrato seleccionado con periodo_factura y fecha_pago)
 */
export async function exportarInformeEditable({
  zonaActiva,
  fechaDesde = '',
  fechaHasta = '',
  periodo = 'TODOS',
  contrato = 'TODOS',
  filasCuadrilla = [],
  ordenesFiltradas = [],
  parametros = {}
}) {
  const diasHabiles = toNum(parametros.diasHabiles, 21.5);
  const factorNormal = toNum(parametros.factorNormal, 36);
  const factorEspecial = toNum(parametros.factorEspecial, 12);
  const factorRural = toNum(parametros.factorRural, 2.13762759591693);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'CORYSUS / SION INGENIERÍA DE SOFTWARE S.A.S.';
  wb.created = new Date();

  const zonaNombre = zonaActiva?.zona_nombre || 'ZONA';
  const empresaNombre = zonaActiva?.empresa_nombre || 'CEDENAR / CONTRATISTA';
  const rangoLabel =
    fechaDesde && fechaHasta ? `${fechaDesde} al ${fechaHasta}` : 'Periodo filtrado';
  const periodoLabel = periodo || 'TODOS';
  const contratoLabel = contrato || 'TODOS';

  // =========================================================================
  // 1. HOJA ACTA_9_RESUMEN (editable + fórmulas)
  // =========================================================================
  const wsActa = wb.addWorksheet(sanitizeSheetName('ACTA_9_RESUMEN'));
  wsActa.mergeCells('A1:K1');
  wsActa.getCell('A1').value = `${empresaNombre} — INFORME DE ACTIVIDADES EJECUTADAS (${zonaNombre})`;
  wsActa.getCell('A1').font = { bold: true, size: 13 };

  wsActa.mergeCells('A2:K2');
  wsActa.getCell('A2').value = `Período: ${periodoLabel}  |  Contrato: ${contratoLabel}  |  Rango: ${rangoLabel}  |  Nota: celdas numéricas editables, totales y % calculados por fórmula`;
  wsActa.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF475569' } };

  // Parámetros de cumplimiento editables
  wsActa.getCell('I4').value = 'Días hábiles';
  wsActa.getCell('J4').value = 'Meta Normal';
  wsActa.getCell('K4').value = 'Meta Especial';
  styleHeaderRow(wsActa.getRow(4), '0F172A');

  wsActa.getCell('I5').value = diasHabiles;
  wsActa.getCell('J5').value = { formula: `=${factorNormal}*I5` };
  wsActa.getCell('K5').value = { formula: `=${factorEspecial}*I5` };
  wsActa.getCell('I5').numFmt = '0.0';
  wsActa.getCell('J5').numFmt = '#,##0.0';
  wsActa.getCell('K5').numFmt = '#,##0.0';
  applyBorders(wsActa.getRow(5));

  const headersActa = [
    'Item',
    'Unidad Operativa',
    'Urb. Efectivas',
    'Rural Efectivas',
    'Total Efectivas',
    'Aporte Ejecución',
    'Total Ejec. Mes',
    'Cartera Entregada',
    'Caja (Pagos)',
    'Financiación',
    'Valor Recaudado'
  ];
  wsActa.addRow(headersActa);
  styleHeaderRow(wsActa.getRow(7), '1D4ED8');

  const normales = filasCuadrilla.filter((f) => !f.esEspecial);
  const especiales = filasCuadrilla.filter((f) => f.esEspecial);
  const listaActa = normales.length > 0 ? normales : filasCuadrilla;

  const startActa = 8;
  let totalActaRowIdx = startActa;

  if (listaActa.length > 0) {
    totalActaRowIdx = startActa + listaActa.length;
    listaActa.forEach((f, idx) => {
      const r = startActa + idx;
      const row = wsActa.addRow([
        idx + 1,
        f.unidad || 'SIN UNIDAD',
        toNum(f.urbEfectivas),
        toNum(f.ruralEfectivas),
        { formula: `=C${r}+D${r}` },
        { formula: `=IFERROR(E${r}/$E$${totalActaRowIdx},0)` },
        { formula: `=C${r}+(D${r}*${factorRural})` },
        toNum(f.carteraEntregada),
        toNum(f.valorPagos),
        toNum(f.valorFinanciado),
        { formula: `=I${r}+J${r}` }
      ]);
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(3).numFmt = '#,##0';
      row.getCell(4).numFmt = '#,##0';
      row.getCell(5).numFmt = '#,##0';
      row.getCell(6).numFmt = '0.0%';
      row.getCell(7).numFmt = '#,##0.0';
      [8, 9, 10, 11].forEach((c) => {
        row.getCell(c).numFmt = '$#,##0';
      });
      applyBorders(row);
    });

    const endActa = totalActaRowIdx - 1;
    const totalActaRow = wsActa.addRow([
      '',
      'TOTAL GENERAL',
      { formula: `=SUM(C${startActa}:C${endActa})` },
      { formula: `=SUM(D${startActa}:D${endActa})` },
      { formula: `=SUM(E${startActa}:E${endActa})` },
      { formula: `=SUM(F${startActa}:F${endActa})` },
      { formula: `=SUM(G${startActa}:G${endActa})` },
      { formula: `=SUM(H${startActa}:H${endActa})` },
      { formula: `=SUM(I${startActa}:I${endActa})` },
      { formula: `=SUM(J${startActa}:J${endActa})` },
      { formula: `=SUM(K${startActa}:K${endActa})` }
    ]);
    totalActaRow.getCell(3).numFmt = '#,##0';
    totalActaRow.getCell(4).numFmt = '#,##0';
    totalActaRow.getCell(5).numFmt = '#,##0';
    totalActaRow.getCell(6).numFmt = '0.0%';
    totalActaRow.getCell(7).numFmt = '#,##0.0';
    [8, 9, 10, 11].forEach((c) => {
      totalActaRow.getCell(c).numFmt = '$#,##0';
    });
    styleTotalRow(totalActaRow);

    // Bloque de % Recaudo y Efectividad (fórmulas ligadas al bloque anterior)
    const recHeaderRowIdx = totalActaRowIdx + 2;
    wsActa.getCell(`A${recHeaderRowIdx}`).value = 'Resumen de Efectividad y Recaudo por Unidad';
    wsActa.getCell(`A${recHeaderRowIdx}`).font = { bold: true, size: 11 };

    const recColsRowIdx = recHeaderRowIdx + 1;
    wsActa.getRow(recColsRowIdx).values = [
      'Item',
      'Unidad Operativa',
      'Susp. Efectivas',
      'Recon. x Pago',
      '% Efectividad',
      'Cartera Entregada',
      'Caja (Pagos)',
      'Financiación',
      'Valor Recaudado',
      '% Recaudo',
      '% Cumpl. Meta'
    ];
    styleHeaderRow(wsActa.getRow(recColsRowIdx), '0F766E');

    const recStart = recColsRowIdx + 1;
    listaActa.forEach((f, idx) => {
      const r = recStart + idx;
      const src = startActa + idx;
      const row = wsActa.addRow([
        idx + 1,
        f.unidad || 'SIN UNIDAD',
        toNum(f.suspEfectivas),
        toNum(f.reconPago),
        { formula: `=IFERROR(D${r}/C${r},0)` },
        { formula: `=H${src}` },
        { formula: `=I${src}` },
        { formula: `=J${src}` },
        { formula: `=K${src}` },
        { formula: `=IFERROR(I${r}/F${r},0)` },
        { formula: `=IFERROR(E${src}/$J$5,0)` }
      ]);
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(3).numFmt = '#,##0';
      row.getCell(4).numFmt = '#,##0';
      row.getCell(5).numFmt = '0.0%';
      [6, 7, 8, 9].forEach((c) => {
        row.getCell(c).numFmt = '$#,##0';
      });
      row.getCell(10).numFmt = '0.0%';
      row.getCell(11).numFmt = '0.0%';
      applyBorders(row);
    });

    const recEnd = recStart + listaActa.length - 1;
    const recTotalRowIdx = recEnd + 1;
    const recTotalRow = wsActa.addRow([
      '',
      'TOTAL GENERAL',
      { formula: `=SUM(C${recStart}:C${recEnd})` },
      { formula: `=SUM(D${recStart}:D${recEnd})` },
      { formula: `=IFERROR(D${recTotalRowIdx}/C${recTotalRowIdx},0)` },
      { formula: `=SUM(F${recStart}:F${recEnd})` },
      { formula: `=SUM(G${recStart}:G${recEnd})` },
      { formula: `=SUM(H${recStart}:H${recEnd})` },
      { formula: `=SUM(I${recStart}:I${recEnd})` },
      { formula: `=IFERROR(I${recTotalRowIdx}/F${recTotalRowIdx},0)` },
      { formula: `=IFERROR(E${totalActaRowIdx}/($J$5*${Math.max(1, listaActa.length)}),0)` }
    ]);
    recTotalRow.getCell(3).numFmt = '#,##0';
    recTotalRow.getCell(4).numFmt = '#,##0';
    recTotalRow.getCell(5).numFmt = '0.0%';
    [6, 7, 8, 9].forEach((c) => {
      recTotalRow.getCell(c).numFmt = '$#,##0';
    });
    recTotalRow.getCell(10).numFmt = '0.0%';
    recTotalRow.getCell(11).numFmt = '0.0%';
    styleTotalRow(recTotalRow);

    if (especiales.length > 0) {
      const espTitleRow = recTotalRowIdx + 2;
      wsActa.getCell(`A${espTitleRow}`).value = 'Cuadrillas Especiales';
      wsActa.getCell(`A${espTitleRow}`).font = { bold: true, size: 11 };
      const espHeadRow = espTitleRow + 1;
      wsActa.getRow(espHeadRow).values = [
        'Item',
        'Unidad Operativa',
        'Urb. Efectivas',
        'Rural Efectivas',
        'Total Efectivas',
        'Aporte Ejecución',
        '% Cumpl. Meta',
        'Cartera Entregada',
        'Caja (Pagos)',
        'Financiación',
        'Valor Recaudado'
      ];
      styleHeaderRow(wsActa.getRow(espHeadRow), '334155');
      const espStart = espHeadRow + 1;
      const espTotalRowIdx = espStart + especiales.length;
      especiales.forEach((f, idx) => {
        const r = espStart + idx;
        const row = wsActa.addRow([
          idx + 1,
          f.unidad || 'SIN UNIDAD',
          toNum(f.urbEfectivas),
          toNum(f.ruralEfectivas),
          { formula: `=C${r}+D${r}` },
          { formula: `=IFERROR(E${r}/$E$${espTotalRowIdx},0)` },
          { formula: `=IFERROR(E${r}/$K$5,0)` },
          toNum(f.carteraEntregada),
          toNum(f.valorPagos),
          toNum(f.valorFinanciado),
          { formula: `=I${r}+J${r}` }
        ]);
        row.getCell(3).numFmt = '#,##0';
        row.getCell(4).numFmt = '#,##0';
        row.getCell(5).numFmt = '#,##0';
        row.getCell(6).numFmt = '0.0%';
        row.getCell(7).numFmt = '0.0%';
        [8, 9, 10, 11].forEach((c) => {
          row.getCell(c).numFmt = '$#,##0';
        });
        applyBorders(row);
      });
      const espEnd = espTotalRowIdx - 1;
      const espTotal = wsActa.addRow([
        '',
        'TOTAL ESPECIALES',
        { formula: `=SUM(C${espStart}:C${espEnd})` },
        { formula: `=SUM(D${espStart}:D${espEnd})` },
        { formula: `=SUM(E${espStart}:E${espEnd})` },
        { formula: `=SUM(F${espStart}:F${espEnd})` },
        { formula: `=IFERROR(E${espTotalRowIdx}/($K$5*${Math.max(1, especiales.length)}),0)` },
        { formula: `=SUM(H${espStart}:H${espEnd})` },
        { formula: `=SUM(I${espStart}:I${espEnd})` },
        { formula: `=SUM(J${espStart}:J${espEnd})` },
        { formula: `=SUM(K${espStart}:K${espEnd})` }
      ]);
      espTotal.getCell(3).numFmt = '#,##0';
      espTotal.getCell(4).numFmt = '#,##0';
      espTotal.getCell(5).numFmt = '#,##0';
      espTotal.getCell(6).numFmt = '0.0%';
      espTotal.getCell(7).numFmt = '0.0%';
      [8, 9, 10, 11].forEach((c) => {
        espTotal.getCell(c).numFmt = '$#,##0';
      });
      styleTotalRow(espTotal);
    }
  } else {
    wsActa.addRow(['', 'Sin datos para el período/contrato seleccionado']);
  }

  wsActa.views = [{ state: 'frozen', ySplit: 7 }];
  setAutoWidths(wsActa, 13, 38);

  // =========================================================================
  // 2. HOJA INFORME_ACTIVIDADES (Urbano/Rural, Pagos, Sin Pago y Anuladas)
  // =========================================================================
  const wsInf = wb.addWorksheet(sanitizeSheetName('INFORME_ACTIVIDADES'));
  wsInf.mergeCells('A1:M1');
  wsInf.getCell('A1').value = `INFORME DE ACTIVIDADES ENTREGADAS Y EJECUTADAS (${zonaNombre})`;
  wsInf.getCell('A1').font = { bold: true, size: 13 };
  wsInf.getCell('A2').value = `Período: ${periodoLabel}  |  Contrato: ${contratoLabel}  |  Rango: ${rangoLabel}`;

  wsInf.addRow([
    'Unidad de Trabajo',
    'Total Susp. Ejec.',
    'Susp. Urbanas',
    '% Urb.',
    'Susp. Rurales',
    '% Rur.',
    'Susp. Efectivas',
    'Recon. x Pago',
    'Sin Pago',
    'Act. Anuladas',
    'Cartera Anuladas',
    'Caja (Pagos)',
    'Financiación'
  ]);
  styleHeaderRow(wsInf.getRow(4), '0F172A');

  const infStart = 5;
  if (filasCuadrilla.length > 0) {
    filasCuadrilla.forEach((f, idx) => {
      const r = infStart + idx;
      const row = wsInf.addRow([
        f.unidad || 'SIN UNIDAD',
        toNum(f.totalSuspEjec),
        toNum(f.urbEfectivas),
        { formula: `=IFERROR(C${r}/B${r},0)` },
        toNum(f.ruralEfectivas),
        { formula: `=IFERROR(E${r}/B${r},0)` },
        toNum(f.suspEfectivas),
        toNum(f.reconPago),
        { formula: `=MAX(0,G${r}-H${r})` },
        toNum(f.anuladas),
        toNum(f.carteraAnuladas),
        toNum(f.valorPagos),
        toNum(f.valorFinanciado)
      ]);
      [2, 3, 5, 7, 8, 9, 10].forEach((c) => {
        row.getCell(c).numFmt = '#,##0';
      });
      row.getCell(4).numFmt = '0.0%';
      row.getCell(6).numFmt = '0.0%';
      [11, 12, 13].forEach((c) => {
        row.getCell(c).numFmt = '$#,##0';
      });
      applyBorders(row);
    });

    const infEnd = infStart + filasCuadrilla.length - 1;
    const infTotalIdx = infEnd + 1;
    const infTotal = wsInf.addRow([
      'TOTAL GENERAL',
      { formula: `=SUM(B${infStart}:B${infEnd})` },
      { formula: `=SUM(C${infStart}:C${infEnd})` },
      { formula: `=IFERROR(C${infTotalIdx}/B${infTotalIdx},0)` },
      { formula: `=SUM(E${infStart}:E${infEnd})` },
      { formula: `=IFERROR(E${infTotalIdx}/B${infTotalIdx},0)` },
      { formula: `=SUM(G${infStart}:G${infEnd})` },
      { formula: `=SUM(H${infStart}:H${infEnd})` },
      { formula: `=SUM(I${infStart}:I${infEnd})` },
      { formula: `=SUM(J${infStart}:J${infEnd})` },
      { formula: `=SUM(K${infStart}:K${infEnd})` },
      { formula: `=SUM(L${infStart}:L${infEnd})` },
      { formula: `=SUM(M${infStart}:M${infEnd})` }
    ]);
    [2, 3, 5, 7, 8, 9, 10].forEach((c) => {
      infTotal.getCell(c).numFmt = '#,##0';
    });
    infTotal.getCell(4).numFmt = '0.0%';
    infTotal.getCell(6).numFmt = '0.0%';
    [11, 12, 13].forEach((c) => {
      infTotal.getCell(c).numFmt = '$#,##0';
    });
    styleTotalRow(infTotal);
  } else {
    wsInf.addRow(['Sin datos para el período/contrato seleccionado']);
  }

  wsInf.views = [{ state: 'frozen', ySplit: 4 }];
  setAutoWidths(wsInf, 13, 36);

  // =========================================================================
  // 3. HOJA BASE_FILTRADA (respaldo de órdenes del rango, editable)
  // =========================================================================
  const wsBase = wb.addWorksheet(sanitizeSheetName('BASE_FILTRADA'));
  const baseHeaders = [
    'NRO_ORDEN2',
    'CONTRATO',
    'PRODUCTO',
    'PERIODO_FACTURA',
    'DESUNIDAD',
    'ACTIVIDAD',
    'ESTADO',
    'AREA',
    'CICLO',
    'FECHA_ASIGNACION',
    'FECHA_LEGALIZACION',
    'FECHA_PAGO',
    'VALOR_DEUDA',
    'SALDO_MORA',
    'VALOR_PAGO',
    'VALOR_FINANCIADO'
  ];
  wsBase.addRow(baseHeaders);
  styleHeaderRow(wsBase.getRow(1), '1E293B');

  ordenesFiltradas.forEach((o) => {
    const esRec = esReconexion(o);
    const fechaPagoRef = o.fecha_pago || o.fecha_aplicacion;
    const row = wsBase.addRow([
      toNum(o.order_id, o.order_id ?? ''),
      toNum(o.contrato, o.contrato ?? ''),
      toNum(o.producto, o.producto ?? ''),
      normalizarPeriodoMmYyyy(o.periodo_factura),
      o.desunidad || '',
      o.actividad_folio || o.actividad_desc || '',
      o.estado_orden || '',
      o.zona_geografica || '',
      o.ciclo ?? '',
      o.fecha_asignacion ? String(o.fecha_asignacion).slice(0, 10) : '',
      o.fecha_legalizacion ? String(o.fecha_legalizacion).slice(0, 10) : '',
      fechaPagoRef ? String(fechaPagoRef).slice(0, 10) : '',
      esRec ? 0 : toNum(o.valor_deuda),
      esRec ? 0 : toNum(o.saldo_mora),
      esRec ? 0 : toNum(o.valor_pago),
      esRec ? 0 : toNum(o.valor_financiado)
    ]);
    [13, 14, 15, 16].forEach((c) => {
      row.getCell(c).numFmt = '$#,##0';
    });
  });

  wsBase.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, ordenesFiltradas.length + 1), column: baseHeaders.length }
  };
  wsBase.views = [{ state: 'frozen', ySplit: 1 }];
  setAutoWidths(wsBase, 12, 32);

  // Descarga en navegador
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const zonaSlug = String(zonaNombre).replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
  const perSlug = String(periodoLabel).replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
  const stamp = fechaHasta || new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `INFORME_ACTA_EDITABLE_${zonaSlug}_${perSlug}_${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

