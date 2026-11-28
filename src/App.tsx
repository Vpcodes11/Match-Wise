import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Upload, Download, Lock, FileSpreadsheet, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { runThreeWayReconciliation, DEFAULT_TOLERANCES } from './lib/engine';
import { parseFile, TEMPLATES, type DocKind } from './lib/parsers';
import { comparisonCsv, download, exceptionsCsv, exportWorkbook } from './lib/export';
import { handleCheckoutReturn, hasToken, isPro, openPortal, redeem, refreshPro, startCheckout } from './lib/entitlement';
import { Legal } from './Legal';
import type { PurchaseOrderLine, GoodsReceiptLine, SupplierInvoiceLine, ToleranceSettings } from './types/reconciliation';

/** Free plan: this many invoice lines per run. Pro: unlimited. */
export const FREE_INVOICE_LINES = 25;
const PRICE_MONTHLY = import.meta.env.VITE_PRO_PRICE_MONTHLY || '$19/month';
const PRICE_YEARLY = import.meta.env.VITE_PRO_PRICE_YEARLY || '$190/year';

const DOCS: Array<{ kind: DocKind; title: string; hint: string }> = [
  { kind: 'po', title: 'Purchase orders', hint: 'What you agreed to buy' },
  { kind: 'grn', title: 'Goods receipts', hint: 'What actually arrived' },
  { kind: 'invoice', title: 'Supplier invoices', hint: 'What you are being billed' },
];

const SEVERITY_STYLE: Record<string, string> = {
  CRITICAL: 'bg-red-100 text-red-800',
  HIGH: 'bg-orange-100 text-orange-800',
  MEDIUM: 'bg-amber-100 text-amber-800',
  LOW: 'bg-slate-100 text-slate-700',
};

const EXAMPLE = {
  po: [{ rowId: 'PO-1', poReference: 'PO-1001', itemCode: 'WID-A', description: 'Widget A', uom: 'EA', orderedQuantity: 100, unitPrice: 10, lineTotal: 1000, tax: 0 }],
  grn: [{ rowId: 'GRN-1', poReference: 'PO-1001', itemCode: 'WID-A', description: 'Widget A', uom: 'EA', grnReference: 'GRN-501', receivedQuantity: 92, receiptDate: '2026-11-18' }],
  invoice: [{ rowId: 'INVOICE-1', invoiceNumber: 'INV-9001', poReference: 'PO-1001', itemCode: 'WID-A', description: 'Widget A', uom: 'EA', invoicedQuantity: 100, unitPrice: 10, lineTotal: 1000, tax: 0 }],
};

function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

function ProModal({ onClose, onActivated }: { onClose: () => void; onActivated: () => void }) {
  const [error, setError] = useState('');
  const [restoreId, setRestoreId] = useState('');
  const go = (cycle: 'monthly' | 'yearly') => startCheckout(cycle).catch((e) => setError(e.message));
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl max-w-lg w-full p-6 relative space-y-4">
        <button onClick={onClose} className="absolute top-3 right-3 text-slate-400" aria-label="Close">
          <X size={18} />
        </button>
        <h2 className="text-xl font-bold">MatchWise Pro</h2>
        <ul className="text-sm text-slate-700 space-y-1">
          <li>✓ Unlimited invoice lines per run (Free: {FREE_INVOICE_LINES})</li>
          <li>✓ Excel workbook export: summary, exceptions, line-by-line match</li>
          <li>✓ Line-by-line CSV export</li>
          <li>✓ Priority email support</li>
        </ul>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => go('monthly')} className="bg-slate-900 text-white rounded-md py-2 text-sm font-semibold">{PRICE_MONTHLY}</button>
          <button onClick={() => go('yearly')} className="border rounded-md py-2 text-sm font-semibold">{PRICE_YEARLY}</button>
        </div>
        <p className="text-xs text-slate-500">Secure checkout by Dodo Payments. Cancel any time. Your files still never leave your browser.</p>
        <form
          className="flex gap-2 pt-2 border-t"
          onSubmit={(e) => {
            e.preventDefault();
            redeem(restoreId)
              .then(() => {
                onActivated();
                onClose();
              })
              .catch((err) => setError(err.message));
          }}
        >
          <input value={restoreId} onChange={(e) => setRestoreId(e.target.value)} placeholder="Subscription ID from your receipt" className="flex-1 border rounded-md px-2 py-1.5 text-xs" />
          <button className="text-xs border rounded-md px-3">Restore Pro</button>
        </form>
        {error && <p className="text-xs text-red-700">{error}</p>}
      </div>
    </div>
  );
}

export default function App() {
  const legal = ['/terms', '/privacy', '/refunds'].includes(window.location.pathname) ? (window.location.pathname.slice(1) as 'terms' | 'privacy' | 'refunds') : null;
  const [route, setRoute] = useState<'LANDING' | 'APP'>('LANDING');
  const [poLines, setPoLines] = useState<PurchaseOrderLine[]>([]);
  const [grnLines, setGrnLines] = useState<GoodsReceiptLine[]>([]);
  const [invLines, setInvLines] = useState<SupplierInvoiceLine[]>([]);
  const [files, setFiles] = useState<Record<DocKind, { name: string; count: number; warnings: string[]; error?: string } | null>>({ po: null, grn: null, invoice: null });
  const [tol, setTol] = useState<ToleranceSettings>(DEFAULT_TOLERANCES);
  const [currency, setCurrency] = useState('USD');
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [pro, setPro] = useState(isPro());
  const [showPro, setShowPro] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const msg = await handleCheckoutReturn();
      if (msg) {
        setNotice(msg);
        setRoute('APP');
      }
      await refreshPro();
      setPro(isPro());
    })();
  }, []);

  const overLimit = !pro && invLines.length > FREE_INVOICE_LINES;
  const usedInvoices = useMemo(() => (overLimit ? invLines.slice(0, FREE_INVOICE_LINES) : invLines), [overLimit, invLines]);
  const result = useMemo(() => runThreeWayReconciliation(poLines, grnLines, usedInvoices, tol), [poLines, grnLines, usedInvoices, tol]);
  const ready = poLines.length > 0 && invLines.length > 0;

  const onFile = async (kind: DocKind, file?: File) => {
    if (!file) return;
    try {
      const r = await parseFile(kind, file);
      if (r.missing.length) {
        setFiles((f) => ({ ...f, [kind]: { name: file.name, count: 0, warnings: [], error: `Missing column(s): ${r.missing.join(', ')}. Download the template to see the expected headers.` } }));
        return;
      }
      if (kind === 'po') setPoLines(r.lines);
      if (kind === 'grn') setGrnLines(r.lines);
      if (kind === 'invoice') setInvLines(r.lines);
      setStatuses({});
      setFiles((f) => ({ ...f, [kind]: { name: file.name, count: r.lines.length, warnings: r.warnings } }));
    } catch (e) {
      setFiles((f) => ({ ...f, [kind]: { name: file.name, count: 0, warnings: [], error: `Could not read the file: ${(e as Error).message}` } }));
    }
  };

  const loadExample = () => {
    setPoLines(EXAMPLE.po);
    setGrnLines(EXAMPLE.grn);
    setInvLines(EXAMPLE.invoice);
    setFiles({ po: { name: 'example', count: 1, warnings: [] }, grn: { name: 'example', count: 1, warnings: [] }, invoice: { name: 'example', count: 1, warnings: [] } });
    setRoute('APP');
  };

  if (legal) return <Legal page={legal} />;

  if (route === 'LANDING') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900">
        <header className="border-b bg-white px-6 sm:px-8 py-4 flex justify-between items-center">
          <div className="flex items-center gap-2 text-xl font-bold">
            <ShieldCheck className="text-emerald-700" /> MatchWise
          </div>
          <button onClick={() => setRoute('APP')} className="bg-slate-900 text-white px-4 py-2 rounded-md font-medium text-sm">
            Open MatchWise
          </button>
        </header>
        <main className="flex-1 max-w-4xl mx-auto px-6 py-16 sm:py-20 text-center space-y-8">
          <div className="inline-flex items-center gap-2 bg-emerald-100 text-emerald-800 text-xs px-3 py-1 rounded-full font-medium">
            <Lock size={14} /> Files are processed in your browser and never uploaded
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">Stop paying suppliers for what you never received.</h1>
          <p className="text-lg text-slate-600">
            Drop in your purchase orders, goods receipts and supplier invoices (CSV or Excel). MatchWise lines them up by PO and item and lists every over-billed quantity, price increase, missing receipt, duplicate line and unknown item, with the amount at risk.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button onClick={() => setRoute('APP')} className="bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-md font-semibold">
              Match my files
            </button>
            <button onClick={loadExample} className="border bg-white px-8 py-3 rounded-md font-semibold">
              See an example
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-4 text-left pt-8">
            {[
              ['Free', `Up to ${FREE_INVOICE_LINES} invoice lines per run, exceptions CSV.`],
              ['Pro', `${PRICE_MONTHLY}: unlimited lines, Excel workbook and line-by-line export.`],
              ['Private', 'No account, no upload. Close the tab and the data is gone.'],
            ].map(([t, d]) => (
              <div key={t} className="bg-white border rounded-lg p-4">
                <div className="font-semibold">{t}</div>
                <div className="text-sm text-slate-600 mt-1">{d}</div>
              </div>
            ))}
          </div>
        </main>
        <footer className="text-xs text-slate-500 text-center py-6 space-x-4">
          <a className="underline" href="/terms">Terms</a>
          <a className="underline" href="/privacy">Privacy</a>
          <a className="underline" href="/refunds">Refunds</a>
        </footer>
      </div>
    );
  }

  const openCount = result.exceptions.filter((e) => (statuses[e.exceptionId] || 'OPEN') === 'OPEN').length;

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8 font-sans text-slate-900">
      {showPro && <ProModal onClose={() => setShowPro(false)} onActivated={() => setPro(isPro())} />}
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
          <button onClick={() => setRoute('LANDING')} className="flex items-center gap-2 text-xl font-bold">
            <ShieldCheck className="text-emerald-700" /> MatchWise
          </button>
          <div className="flex items-center gap-2 text-sm">
            {pro ? (
              <>
                <span className="text-emerald-700 font-semibold">Pro</span>
                <button className="underline text-xs" onClick={() => openPortal().catch((e) => setNotice(e.message))}>Billing</button>
              </>
            ) : (
              <>
                <button onClick={() => setShowPro(true)} className="bg-slate-900 text-white px-3 py-1.5 rounded-md text-xs font-semibold">Upgrade to Pro</button>
                {hasToken() && <span className="text-xs text-slate-500">Pro expired</span>}
              </>
            )}
          </div>
        </div>

        {notice && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-md p-3 flex justify-between">
            {notice}
            <button onClick={() => setNotice(null)}><X size={14} /></button>
          </div>
        )}

        <div className="grid md:grid-cols-3 gap-4">
          {DOCS.map((d) => {
            const f = files[d.kind];
            return (
              <div key={d.kind} className="bg-white border rounded-lg p-4 space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-semibold">{d.title}</div>
                    <div className="text-xs text-slate-500">{d.hint}{d.kind === 'grn' ? ' (optional, but without it every invoice is flagged)' : ''}</div>
                  </div>
                  <button className="text-xs underline text-slate-500" onClick={() => download(`template-${d.kind}.csv`, TEMPLATES[d.kind], 'text/csv')}>Template</button>
                </div>
                <label className="flex items-center justify-center gap-2 border-2 border-dashed rounded-md py-4 text-sm text-slate-600 cursor-pointer hover:bg-slate-50">
                  <Upload size={16} /> {f?.name && f.name !== 'example' ? f.name : 'Choose CSV or Excel file'}
                  <input type="file" accept=".csv,.xlsx,text/csv" className="hidden" onChange={(e) => onFile(d.kind, e.target.files?.[0])} />
                </label>
                {f?.error && <p className="text-xs text-red-700">{f.error}</p>}
                {f && !f.error && <p className="text-xs text-emerald-700 flex items-center gap-1"><CheckCircle2 size={12} /> {f.count} lines{f.name === 'example' ? ' (example)' : ''}</p>}
                {f?.warnings.map((w) => <p key={w} className="text-xs text-amber-700">{w}</p>)}
              </div>
            );
          })}
        </div>

        <details className="bg-white border rounded-lg p-4 text-sm">
          <summary className="cursor-pointer font-semibold">Tolerances and currency</summary>
          <div className="grid sm:grid-cols-4 gap-4 mt-3">
            <label className="text-xs">Quantity tolerance (units)
              <input type="number" min={0} step="1" value={tol.quantityVarianceUnits} onChange={(e) => setTol({ ...tol, quantityVarianceUnits: Number(e.target.value) || 0 })} className="mt-1 w-full border rounded px-2 py-1" />
            </label>
            <label className="text-xs">Unit price tolerance
              <input type="number" min={0} step="0.01" value={tol.unitPriceVarianceAmount} onChange={(e) => setTol({ ...tol, unitPriceVarianceAmount: Number(e.target.value) || 0 })} className="mt-1 w-full border rounded px-2 py-1" />
            </label>
            <label className="text-xs">Ignore differences below
              <input type="number" min={0} step="0.01" value={tol.currencyRoundingThreshold} onChange={(e) => setTol({ ...tol, currencyRoundingThreshold: Number(e.target.value) || 0 })} className="mt-1 w-full border rounded px-2 py-1" />
            </label>
            <label className="text-xs">Currency (ISO code)
              <input value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} className="mt-1 w-full border rounded px-2 py-1" />
            </label>
          </div>
        </details>

        {overLimit && (
          <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-sm text-amber-900 flex flex-col sm:flex-row justify-between gap-2">
            <span>Free runs check the first {FREE_INVOICE_LINES} of your {invLines.length} invoice lines. The rest are not checked.</span>
            <button onClick={() => setShowPro(true)} className="font-semibold underline">Check all with Pro</button>
          </div>
        )}

        {!ready ? (
          <div className="bg-white border rounded-lg p-10 text-center text-slate-500 text-sm">
            Add at least purchase orders and invoices to see the match. <button className="underline" onClick={loadExample}>Load the example</button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-lg border">
                <div className="text-xs text-slate-500 font-semibold uppercase">Invoiced</div>
                <div className="text-2xl font-bold mt-1">{money(result.totals.invoiced, currency)}</div>
              </div>
              <div className="bg-white p-4 rounded-lg border">
                <div className="text-xs text-slate-500 font-semibold uppercase">Payable per PO &amp; receipts</div>
                <div className="text-2xl font-bold mt-1 text-emerald-700">{money(result.totals.expected, currency)}</div>
              </div>
              <div className="bg-red-50 p-4 rounded-lg border border-red-200">
                <div className="text-xs text-red-700 font-semibold uppercase">At risk</div>
                <div className="text-2xl font-bold mt-1 text-red-700">{money(result.totals.atRisk, currency)}</div>
              </div>
              <div className="bg-white p-4 rounded-lg border">
                <div className="text-xs text-slate-500 font-semibold uppercase">Open exceptions</div>
                <div className="text-2xl font-bold mt-1">{openCount}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button onClick={() => download('matchwise-exceptions.csv', exceptionsCsv(result, statuses), 'text/csv')} className="flex items-center gap-2 bg-white border px-3 py-2 rounded text-sm">
                <Download size={16} /> Exceptions CSV
              </button>
              <button onClick={() => (pro ? download('matchwise-lines.csv', comparisonCsv(result), 'text/csv') : setShowPro(true))} className="flex items-center gap-2 bg-white border px-3 py-2 rounded text-sm">
                <Download size={16} /> Line-by-line CSV {!pro && <Lock size={12} />}
              </button>
              <button onClick={() => (pro ? exportWorkbook(result, statuses, currency) : setShowPro(true))} className="flex items-center gap-2 bg-white border px-3 py-2 rounded text-sm">
                <FileSpreadsheet size={16} /> Excel workbook {!pro && <Lock size={12} />}
              </button>
            </div>

            <div className="bg-white border rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b font-semibold flex items-center gap-2"><AlertTriangle size={16} className="text-amber-600" /> Exceptions</div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 text-left">
                  <tr>
                    <th className="px-3 py-2">Severity</th>
                    <th className="px-3 py-2">PO / Item</th>
                    <th className="px-3 py-2">What&apos;s wrong</th>
                    <th className="px-3 py-2 text-right">At risk</th>
                    <th className="px-3 py-2">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {result.exceptions.map((e) => (
                    <tr key={e.exceptionId}>
                      <td className="px-3 py-2"><span className={`text-xs px-2 py-0.5 rounded ${SEVERITY_STYLE[e.severity]}`}>{e.severity}</span></td>
                      <td className="px-3 py-2 font-mono text-xs">{e.productReference}</td>
                      <td className="px-3 py-2">{e.explanation}</td>
                      <td className="px-3 py-2 text-right">{e.variance > 0 ? money(e.variance, currency) : '—'}</td>
                      <td className="px-3 py-2">
                        <select value={statuses[e.exceptionId] || 'OPEN'} onChange={(ev) => setStatuses({ ...statuses, [e.exceptionId]: ev.target.value })} className="text-xs border rounded px-1 py-0.5">
                          <option value="OPEN">Open</option>
                          <option value="APPROVED">Approved anyway</option>
                          <option value="REJECTED">Disputed with supplier</option>
                          <option value="RESOLVED">Resolved</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                  {!result.exceptions.length && (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-emerald-700">Everything matches within your tolerances.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white border rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b font-semibold">Line-by-line match</div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 text-left">
                  <tr>
                    {['PO', 'Item', 'Ordered', 'Received', 'Invoiced', 'PO price', 'Invoice price', 'Payable', 'Invoiced', 'Status'].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {result.comparisons.map((c) => (
                    <tr key={c.comparisonId}>
                      <td className="px-3 py-2 font-mono">{c.poReference}</td>
                      <td className="px-3 py-2 font-mono">{c.productKey}</td>
                      <td className="px-3 py-2">{c.orderedQuantity}</td>
                      <td className="px-3 py-2">{c.receivedQuantity}</td>
                      <td className="px-3 py-2">{c.invoicedQuantity}</td>
                      <td className="px-3 py-2">{c.orderedUnitPrice.toFixed(2)}</td>
                      <td className="px-3 py-2">{c.invoicedUnitPrice.toFixed(2)}</td>
                      <td className="px-3 py-2">{money(c.expectedAmount, currency)}</td>
                      <td className="px-3 py-2">{money(c.actualInvoiceAmount, currency)}</td>
                      <td className={`px-3 py-2 font-semibold ${c.status === 'MATCHED' ? 'text-emerald-700' : c.status === 'WARNING' ? 'text-amber-700' : 'text-red-700'}`}>{c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="text-xs text-slate-400">MatchWise flags differences for you to review; it does not approve or reject payments. Check exceptions against the source documents before acting.</p>
      </div>
    </div>
  );
}
