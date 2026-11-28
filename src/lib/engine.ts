import type {
  PurchaseOrderLine,
  GoodsReceiptLine,
  SupplierInvoiceLine,
  ThreeWayComparisonLine,
  ReconciliationException,
  ToleranceSettings,
} from '../types/reconciliation';

export const DEFAULT_TOLERANCES: ToleranceSettings = {
  quantityVarianceUnits: 0,
  unitPriceVarianceAmount: 0,
  currencyRoundingThreshold: 0.02,
  fuzzySimilarityThreshold: 0.85,
};

export const roundCurrency = (val: number) => Math.round((val + Number.EPSILON) * 100) / 100;
export const normalize = (str: string) => (str || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

/** Key used to line documents up. PO number + item code when the document has a PO number, else item code. */
const key = (po: string, item: string) => `${normalize(po)}|${normalize(item)}`;

/** Effective unit price of invoice lines: total / qty, falling back to the stated unit price. */
function invoiceUnitPrice(lines: SupplierInvoiceLine[]) {
  const qty = lines.reduce((s, l) => s + l.invoicedQuantity, 0);
  const total = lines.reduce((s, l) => s + (l.lineTotal || l.unitPrice * l.invoicedQuantity), 0);
  return qty > 0 ? total / qty : 0;
}

export interface ReconciliationResult {
  comparisons: ThreeWayComparisonLine[];
  exceptions: ReconciliationException[];
  totals: {
    invoiced: number;
    expected: number;
    /** Amounts you would overpay if you paid the invoices as they stand. */
    atRisk: number;
    matchedValue: number;
  };
}

/**
 * Three-way match: purchase order (what was agreed) × goods receipt (what arrived) × invoice (what is billed).
 * Payable = min(ordered, received) × PO price. Everything above that is an exception.
 */
export function runThreeWayReconciliation(
  poLines: PurchaseOrderLine[],
  grnLines: GoodsReceiptLine[],
  invoiceLines: SupplierInvoiceLine[],
  tolerances: ToleranceSettings = DEFAULT_TOLERANCES
): ReconciliationResult {
  const comparisons: ThreeWayComparisonLine[] = [];
  const exceptions: ReconciliationException[] = [];
  const qtyTol = Math.max(0, tolerances.quantityVarianceUnits);
  const priceTol = Math.max(0, tolerances.unitPriceVarianceAmount);
  const round = Math.max(0, tolerances.currencyRoundingThreshold);
  let n = 0;
  const id = (prefix: string) => `${prefix}-${++n}`;

  // Duplicate invoice lines: same invoice number + item + quantity + amount appearing more than once.
  const seen = new Map<string, SupplierInvoiceLine>();
  const duplicateIds = new Set<string>();
  for (const inv of invoiceLines) {
    const k = [normalize(inv.invoiceNumber), normalize(inv.poReference), normalize(inv.itemCode), inv.invoicedQuantity, roundCurrency(inv.lineTotal)].join('|');
    const first = seen.get(k);
    if (first && normalize(inv.invoiceNumber)) {
      duplicateIds.add(inv.rowId);
      exceptions.push({
        exceptionId: id('EXC-DUP'),
        category: 'DUPLICATE_INVOICE',
        productReference: inv.itemCode,
        expectedValue: 'Billed once',
        actualValue: `Repeated on invoice ${inv.invoiceNumber}`,
        variance: roundCurrency(inv.lineTotal || inv.unitPrice * inv.invoicedQuantity),
        explanation: `Invoice ${inv.invoiceNumber} bills ${inv.itemCode} × ${inv.invoicedQuantity} more than once. Pay it once.`,
        severity: 'CRITICAL',
        reviewStatus: 'OPEN',
      });
    } else seen.set(k, inv);
  }
  const invoices = invoiceLines.filter((i) => !duplicateIds.has(i.rowId));

  // Group PO lines that share PO number + item (split lines), so each receipt/invoice is counted once.
  const poGroups = new Map<string, PurchaseOrderLine[]>();
  for (const po of poLines) {
    const k = key(po.poReference, po.itemCode);
    poGroups.set(k, [...(poGroups.get(k) || []), po]);
  }
  const poKeys = new Set(poGroups.keys());
  const itemOnly = (item: string) => Array.from(poKeys).filter((k) => k.endsWith(`|${normalize(item)}`));

  /** A document line belongs to a PO group by PO number + item; without a PO number, by item if unambiguous. */
  const groupFor = (po: string, item: string) => {
    const exact = key(po, item);
    if (poKeys.has(exact)) return exact;
    if (!normalize(po)) {
      const candidates = itemOnly(item);
      if (candidates.length === 1) return candidates[0];
    }
    return null;
  };

  const grnBy = new Map<string, GoodsReceiptLine[]>();
  for (const g of grnLines) {
    const k = groupFor(g.poReference, g.itemCode);
    if (k) grnBy.set(k, [...(grnBy.get(k) || []), g]);
  }
  const invBy = new Map<string, SupplierInvoiceLine[]>();
  const unmatchedInvoices: SupplierInvoiceLine[] = [];
  for (const inv of invoices) {
    const k = groupFor(inv.poReference, inv.itemCode);
    if (k) invBy.set(k, [...(invBy.get(k) || []), inv]);
    else unmatchedInvoices.push(inv);
  }

  let totalExpected = 0;
  let totalInvoiced = 0;
  let matchedValue = 0;

  for (const [k, pos] of poGroups) {
    const po = pos[0];
    const grns = grnBy.get(k) || [];
    const invs = invBy.get(k) || [];
    const orderedQuantity = pos.reduce((s, p) => s + p.orderedQuantity, 0);
    const poTotal = pos.reduce((s, p) => s + (p.lineTotal || p.unitPrice * p.orderedQuantity), 0);
    const orderedUnitPrice = orderedQuantity > 0 ? poTotal / orderedQuantity : po.unitPrice;
    const poTax = pos.reduce((s, p) => s + p.tax, 0);
    const receivedQuantity = grns.reduce((s, g) => s + g.receivedQuantity, 0);
    const invoicedQuantity = invs.reduce((s, i) => s + i.invoicedQuantity, 0);
    const actualInvoiceAmount = roundCurrency(invs.reduce((s, i) => s + (i.lineTotal || i.unitPrice * i.invoicedQuantity), 0));
    const invoicedUnitPrice = invoiceUnitPrice(invs);

    const payableQty = Math.min(orderedQuantity, receivedQuantity, invoicedQuantity || Infinity);
    const expectedAmount = roundCurrency((Number.isFinite(payableQty) ? payableQty : 0) * orderedUnitPrice);
    const quantityVarianceUnits = invoicedQuantity - receivedQuantity;
    const unitDiff = invoicedUnitPrice - orderedUnitPrice;
    const priceVariance = invoicedQuantity > 0 ? roundCurrency(unitDiff * invoicedQuantity) : 0;
    const taxRate = poTotal > 0 ? poTax / poTotal : 0;
    const expectedTax = roundCurrency(expectedAmount * taxRate);
    const actualTax = roundCurrency(invs.reduce((s, i) => s + i.tax, 0));
    const taxVariance = roundCurrency(actualTax - expectedTax);

    let status: ThreeWayComparisonLine['status'] = 'MATCHED';
    const flag = (s: ThreeWayComparisonLine['status']) => {
      if (s === 'DISCREPANCY' || status === 'MATCHED') status = s;
    };
    const ref = po.poReference ? `${po.poReference} / ${po.itemCode}` : po.itemCode;

    if (invoicedQuantity > 0 && receivedQuantity === 0) {
      flag('DISCREPANCY');
      exceptions.push({
        exceptionId: id('EXC-NO-GRN'),
        category: 'MISSING_GOODS_RECEIPT',
        productReference: ref,
        expectedValue: 'Goods receipt',
        actualValue: 'None recorded',
        variance: actualInvoiceAmount,
        explanation: `${invoicedQuantity} units invoiced but no goods receipt is recorded. Hold payment until receipt is confirmed.`,
        severity: 'CRITICAL',
        reviewStatus: 'OPEN',
      });
    } else if (invoicedQuantity - receivedQuantity > qtyTol) {
      flag('DISCREPANCY');
      exceptions.push({
        exceptionId: id('EXC-OVERBILL'),
        category: 'INVOICE_EXCEEDS_RECEIVED_QTY',
        productReference: ref,
        expectedValue: receivedQuantity,
        actualValue: invoicedQuantity,
        variance: roundCurrency((invoicedQuantity - receivedQuantity) * invoicedUnitPrice),
        explanation: `Invoiced ${invoicedQuantity - receivedQuantity} more units than were received.`,
        severity: 'CRITICAL',
        reviewStatus: 'OPEN',
      });
    }

    if (invoicedQuantity - orderedQuantity > qtyTol) {
      flag('DISCREPANCY');
      // Money only for units that were received but not ordered; units not received are in the exception above.
      const overOrderedButReceived = Math.max(0, Math.min(invoicedQuantity, receivedQuantity) - orderedQuantity);
      exceptions.push({
        exceptionId: id('EXC-OVERORDER'),
        category: 'INVOICE_EXCEEDS_ORDERED_QTY',
        productReference: ref,
        expectedValue: orderedQuantity,
        actualValue: invoicedQuantity,
        variance: roundCurrency(overOrderedButReceived * invoicedUnitPrice),
        explanation: `Invoiced ${invoicedQuantity} units against a PO for ${orderedQuantity}.`,
        severity: 'HIGH',
        reviewStatus: 'OPEN',
      });
    }

    if (invoicedQuantity > 0 && receivedQuantity > 0 && unitDiff > priceTol && Math.abs(priceVariance) > round) {
      flag('DISCREPANCY');
      // Price difference only on units that are otherwise payable (the rest is already counted in full).
      const billableQty = Math.min(invoicedQuantity, receivedQuantity, orderedQuantity);
      exceptions.push({
        exceptionId: id('EXC-PRICE'),
        category: 'INVOICE_PRICE_EXCEEDS_PO_PRICE',
        productReference: ref,
        expectedValue: roundCurrency(orderedUnitPrice),
        actualValue: roundCurrency(invoicedUnitPrice),
        variance: roundCurrency(unitDiff * billableQty),
        explanation: `Invoiced at ${invoicedUnitPrice.toFixed(2)} per unit against a PO price of ${orderedUnitPrice.toFixed(2)}.`,
        severity: 'HIGH',
        reviewStatus: 'OPEN',
      });
    }

    if (Math.abs(taxVariance) > round && invoicedQuantity > 0 && taxVariance > 0) {
      flag('WARNING');
      exceptions.push({
        exceptionId: id('EXC-TAX'),
        category: 'TAX_VARIANCE',
        productReference: ref,
        expectedValue: expectedTax,
        actualValue: actualTax,
        variance: taxVariance,
        explanation: `Tax billed is ${taxVariance.toFixed(2)} more than the PO tax rate implies for the payable amount. Check the tax code.`,
        severity: 'MEDIUM',
        reviewStatus: 'OPEN',
      });
    }

    if (orderedQuantity - receivedQuantity > qtyTol) {
      flag('WARNING');
      exceptions.push({
        exceptionId: id('EXC-SHORT'),
        category: 'SHORT_DELIVERY',
        productReference: ref,
        expectedValue: orderedQuantity,
        actualValue: receivedQuantity,
        variance: 0, // not an overpayment by itself; open quantity on the PO
        explanation: `Received ${receivedQuantity} of ${orderedQuantity} ordered. ${orderedQuantity - receivedQuantity} still open on the PO.`,
        severity: 'MEDIUM',
        reviewStatus: 'OPEN',
      });
    }

    totalExpected += expectedAmount;
    totalInvoiced += actualInvoiceAmount;
    if (status === 'MATCHED') matchedValue += actualInvoiceAmount;

    comparisons.push({
      comparisonId: `CMP-${comparisons.length + 1}`,
      poReference: po.poReference,
      productKey: po.itemCode,
      description: po.description,
      orderedQuantity,
      receivedQuantity,
      invoicedQuantity,
      orderedUnitPrice: roundCurrency(orderedUnitPrice),
      invoicedUnitPrice: roundCurrency(invoicedUnitPrice),
      expectedAmount,
      actualInvoiceAmount,
      priceVariance,
      quantityVarianceUnits,
      taxVariance,
      status,
    });
  }

  for (const inv of unmatchedInvoices) {
    const amount = roundCurrency(inv.lineTotal || inv.unitPrice * inv.invoicedQuantity);
    totalInvoiced += amount;
    exceptions.push({
      exceptionId: id('EXC-UNKNOWN'),
      category: 'UNKNOWN_INVOICE_PRODUCT',
      productReference: inv.poReference ? `${inv.poReference} / ${inv.itemCode}` : inv.itemCode,
      expectedValue: 'On a PO',
      actualValue: 'Not found',
      variance: amount,
      explanation: inv.poReference
        ? `Invoice ${inv.invoiceNumber || ''} bills ${inv.itemCode}, which is not on PO ${inv.poReference}.`
        : `Invoice ${inv.invoiceNumber || ''} bills ${inv.itemCode}, which matches no PO line (or several, with no PO number to tell them apart).`,
      severity: 'HIGH',
      reviewStatus: 'OPEN',
    });
  }

  const atRisk = roundCurrency(exceptions.reduce((s, e) => s + Math.max(0, e.variance), 0));
  return {
    comparisons,
    exceptions,
    totals: { invoiced: roundCurrency(totalInvoiced), expected: roundCurrency(totalExpected), atRisk, matchedValue: roundCurrency(matchedValue) },
  };
}
