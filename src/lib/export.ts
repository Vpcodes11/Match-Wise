import type { ReconciliationResult } from './engine';

/** Stops spreadsheet apps from running cell content as a formula (CSV/formula injection). */
export const safeCell = (v: unknown) => {
  const s = String(v ?? '');
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
};

const csvCell = (v: unknown) => {
  const s = safeCell(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exceptionsCsv(r: ReconciliationResult, statuses: Record<string, string> = {}) {
  const head = ['Severity', 'Category', 'PO / Item', 'Expected', 'Actual', 'Amount at risk', 'Explanation', 'Review status'];
  const rows = r.exceptions.map((e) => [e.severity, e.category, e.productReference, e.expectedValue, e.actualValue, e.variance.toFixed(2), e.explanation, statuses[e.exceptionId] || e.reviewStatus]);
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

export function comparisonCsv(r: ReconciliationResult) {
  const head = ['PO', 'Item', 'Description', 'Ordered', 'Received', 'Invoiced', 'PO unit price', 'Invoice unit price', 'Payable', 'Invoiced amount', 'Price variance', 'Tax variance', 'Status'];
  const rows = r.comparisons.map((c) => [c.poReference, c.productKey, c.description, c.orderedQuantity, c.receivedQuantity, c.invoicedQuantity, c.orderedUnitPrice, c.invoicedUnitPrice, c.expectedAmount, c.actualInvoiceAmount, c.priceVariance, c.taxVariance, c.status]);
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Pro: one workbook with a summary, the exceptions and the line-by-line comparison. */
export async function exportWorkbook(r: ReconciliationResult, statuses: Record<string, string>, currency: string) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MatchWise';
  const sum = wb.addWorksheet('Summary');
  sum.addRows([
    ['MatchWise three-way match', new Date().toISOString().slice(0, 10)],
    [],
    [`Invoiced (${currency})`, r.totals.invoiced],
    [`Payable per PO and receipts (${currency})`, r.totals.expected],
    [`At risk (${currency})`, r.totals.atRisk],
    ['Open exceptions', r.exceptions.filter((e) => (statuses[e.exceptionId] || 'OPEN') === 'OPEN').length],
  ]);
  sum.getColumn(1).width = 40;
  const ex = wb.addWorksheet('Exceptions');
  ex.addRow(['Severity', 'Category', 'PO / Item', 'Expected', 'Actual', `At risk (${currency})`, 'Explanation', 'Review status']).font = { bold: true };
  r.exceptions.forEach((e) => ex.addRow([e.severity, e.category, safeCell(e.productReference), safeCell(e.expectedValue), safeCell(e.actualValue), e.variance, safeCell(e.explanation), statuses[e.exceptionId] || e.reviewStatus]));
  ex.columns.forEach((c) => (c.width = 22));
  ex.getColumn(7).width = 70;
  const cmp = wb.addWorksheet('Lines');
  cmp.addRow(['PO', 'Item', 'Description', 'Ordered', 'Received', 'Invoiced', 'PO price', 'Invoice price', 'Payable', 'Invoiced', 'Price var.', 'Tax var.', 'Status']).font = { bold: true };
  r.comparisons.forEach((c) => cmp.addRow([safeCell(c.poReference), safeCell(c.productKey), safeCell(c.description), c.orderedQuantity, c.receivedQuantity, c.invoicedQuantity, c.orderedUnitPrice, c.invoicedUnitPrice, c.expectedAmount, c.actualInvoiceAmount, c.priceVariance, c.taxVariance, c.status]));
  cmp.columns.forEach((c) => (c.width = 16));
  const buf = await wb.xlsx.writeBuffer();
  download(`matchwise-${new Date().toISOString().slice(0, 10)}.xlsx`, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
