const NAME = import.meta.env.VITE_LEGAL_NAME || '[ADD: legal business name]';
const EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || '[ADD: support email]';

/** Owner: complete every [ADD: …] before launch. */
export function Legal({ page }: { page: 'terms' | 'privacy' | 'refunds' }) {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 text-sm text-slate-700 leading-relaxed space-y-4">
      <a href="/" className="text-xs underline text-slate-500">← MatchWise</a>
      {page === 'terms' && (
        <>
          <h1 className="text-2xl font-bold text-slate-900">Terms of Service</h1>
          <p className="text-xs text-slate-500">Last updated: [ADD: date] · {NAME}</p>
          <p>MatchWise compares purchase orders, goods receipts and invoices you load into your own browser and lists differences. It is a review aid: you remain responsible for checking source documents and for every payment decision. Results depend on the data you provide.</p>
          <p>MatchWise Pro is a subscription billed by Dodo Payments, our merchant of record. It renews until cancelled from Billing. See the <a className="underline" href="/refunds">refund policy</a>.</p>
          <p>To the extent permitted by law, the service is provided &quot;as is&quot; and our liability is limited to the fees you paid in the 12 months before a claim.</p>
          <p>Contact: {EMAIL} · Governing law: [ADD: jurisdiction]</p>
        </>
      )}
      {page === 'privacy' && (
        <>
          <h1 className="text-2xl font-bold text-slate-900">Privacy Policy</h1>
          <p className="text-xs text-slate-500">Last updated: [ADD: date] · {NAME}</p>
          <p>Your purchase orders, receipts and invoices are read and matched entirely in your browser. They are never uploaded to us or anyone else, and they are gone when you close the tab.</p>
          <p>If you buy Pro, Dodo Payments collects your name, email and payment details. We receive your subscription status and store a signed Pro token in your browser so the app knows you are subscribed. Our host (Vercel) keeps standard access logs.</p>
          <p>We use no advertising trackers. Questions or deletion requests: {EMAIL}</p>
        </>
      )}
      {page === 'refunds' && (
        <>
          <h1 className="text-2xl font-bold text-slate-900">Refund &amp; Cancellation Policy</h1>
          <p className="text-xs text-slate-500">Last updated: [ADD: date]</p>
          <p>Cancel any time from Billing; Pro stays active until the end of the paid period. [ADD: your refund rule, e.g. full refund within 14 days of the first payment.]</p>
          <p>To ask for a refund, email {EMAIL} with the subscription ID from your receipt.</p>
        </>
      )}
    </main>
  );
}
