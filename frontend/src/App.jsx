const COLUMNAS_ORDENES = [
  { key: 'order_id', label: 'Orden', tipo: 'number' },
  { key: 'contrato', label: 'Contrato', tipo: 'number' },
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
  { key: 'fecha_asignacion', label: 'Asignación', tipo: 'date' },
  { key: 'fecha_legalizacion', label: 'Legalización', tipo: 'date' }
];

function esOrdenSuspensionOVisita(o) {
  const est = normalizarTexto(o?.estado_orden);
  const cau = normalizarTexto(o?.estado_causal);
  if (est.includes('ANUL') || cau.includes('ANULAD')) return false;

  const folio = normalizarTexto(o?.actividad_folio);
  const desc = normalizarTexto(o?.actividad_desc);
  const combinado = `${folio} ${desc}`;

  if (combinado.includes('RECONEX')) return false;
  return (
    combinado.includes('SUSPEN') ||
    combinado.includes('SEGUIM') ||
    combinado.includes('VISITA') ||
    combinado.includes('RECUPE')
  );
}
