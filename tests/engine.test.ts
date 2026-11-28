import { describe, it, expect } from 'vitest';
import { runThreeWayReconciliation } from '../src/lib/engine';
import { rowsToLines, toNumber } from '../src/lib/parsers';
import { safeCell } from '../src/lib/export';

const po = (o: Partial<any> = {}) => ({ rowId: 'p' + Math.random(), poReference: 'PO-1', itemCode: 'A', description: '', uom: 'EA', orderedQuantity: 100, unitPrice: 10, lineTotal: 1000, tax: 0, ...o });
const grn = (o: Partial<any> = {}) => ({ rowId: 'g' + Math.random(), poReference: 'PO-1', itemCode: 'A', description: '', uom: 'EA', grnReference: 'G', receivedQuantity: 100, receiptDate: '', ...o });
const inv = (o: Partial<any> = {}) => ({ rowId: 'i' + Math.random(), invoiceNumber: 'INV-1', poReference: 'PO-1', itemCode: 'A', description: '', uom: 'EA', invoicedQuantity: 100, unitPrice: 10, lineTotal: 1000, tax: 0, ...o });

describe('three-way match', () => {
  it('clean match has no exceptions', () => {
    const r = runThreeWayReconciliation([po()], [grn()], [inv()]);
    expect(r.exceptions).toHaveLength(0);
    expect(r.comparisons[0].status).toBe('MATCHED');
    expect(r.totals.atRisk).toBe(0);
  });

  it('flags over-billing against receipts (the README example: $80)', () => {
    const r = runThreeWayReconciliation([po()], [grn({ receivedQuantity: 92 })], [inv()]);
    const over = r.exceptions.find((e) => e.category === 'INVOICE_EXCEEDS_RECEIVED_QTY')!;
    expect(over.variance).toBe(80);
    expect(r.exceptions.some((e) => e.category === 'SHORT_DELIVERY')).toBe(true);
    expect(r.totals.atRisk).toBe(80); // short delivery is not double counted
  });

  it('at-risk equals invoiced minus payable when quantity AND price are both wrong', () => {
    const r = runThreeWayReconciliation([po()], [grn({ receivedQuantity: 90 })], [inv({ invoicedQuantity: 100, unitPrice: 11, lineTotal: 1100 })]);
    // invoiced 1100, payable 90 × 10 = 900
    expect(r.totals.atRisk).toBe(200);
    expect(r.totals.expected).toBe(900);
  });

  it('respects quantity and price tolerances', () => {
    const r = runThreeWayReconciliation([po()], [grn({ receivedQuantity: 99 })], [inv({ unitPrice: 10.04, lineTotal: 1004 })], { quantityVarianceUnits: 1, unitPriceVarianceAmount: 0.05, currencyRoundingThreshold: 0.02, fuzzySimilarityThreshold: 0.85 });
    expect(r.exceptions).toHaveLength(0);
  });

  it('matches by PO number, so the same SKU on two POs is not mixed up', () => {
    const r = runThreeWayReconciliation(
      [po({ poReference: 'PO-1' }), po({ poReference: 'PO-2', orderedQuantity: 50, lineTotal: 500 })],
      [grn({ poReference: 'PO-1' }), grn({ poReference: 'PO-2', receivedQuantity: 50 })],
      [inv({ poReference: 'PO-2', invoiceNumber: 'INV-2', invoicedQuantity: 50, lineTotal: 500 }), inv({ poReference: 'PO-1' })]
    );
    expect(r.exceptions).toHaveLength(0);
    expect(r.comparisons.map((c) => c.invoicedQuantity).sort()).toEqual([100, 50].sort());
  });

  it('flags missing receipts, duplicates and unknown items', () => {
    const line = inv();
    const r = runThreeWayReconciliation([po()], [], [line, { ...line, rowId: 'dup' }, inv({ itemCode: 'ZZZ', rowId: 'x' })]);
    const cats = r.exceptions.map((e) => e.category);
    expect(cats).toContain('MISSING_GOODS_RECEIPT');
    expect(cats).toContain('DUPLICATE_INVOICE');
    expect(cats).toContain('UNKNOWN_INVOICE_PRODUCT');
  });
});

describe('parsing', () => {
  it('reads common number formats', () => {
    expect(toNumber('1,234.50')).toBe(1234.5);
    expect(toNumber('$1,234.50')).toBe(1234.5);
    expect(toNumber('1.234,50')).toBe(1234.5);
    expect(toNumber('12,5')).toBe(12.5);
    expect(toNumber('(12.00)')).toBe(-12);
    expect(toNumber('')).toBe(0);
  });

  it('maps header aliases and keeps codes intact', () => {
    const r = rowsToLines('invoice', [{ 'Invoice No': 'INV-1', 'PO #': 'PO-1', 'Item Code': '-A1', Qty: '3', Amount: '30.00' }], ['Invoice No', 'PO #', 'Item Code', 'Qty', 'Amount']);
    expect(r.missing).toEqual([]);
    expect(r.lines[0].itemCode).toBe('-A1');
    expect(r.lines[0].unitPrice).toBe(10);
  });

  it('reports missing required columns', () => {
    expect(rowsToLines('po', [], ['SKU']).missing).toContain('Quantity');
  });

  it('escapes spreadsheet formulas on export only', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(safeCell('-12.5')).toBe('-12.5');
  });
});
