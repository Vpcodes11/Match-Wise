import { dodo } from './_lib/dodo.js';
import { appUrl, body, json } from './_lib/http.js';
import { verify } from './_lib/token.js';

/** Dodo customer portal: invoices, card, cancel. */
export async function POST(req: Request) {
  const e = verify((await body<{ token?: string }>(req)).token);
  if (!e) return json({ error: 'No purchase found on this device.' }, 401);
  try {
    const r = await dodo<{ link: string }>(`/customers/${encodeURIComponent(e.customer)}/customer-portal/session?return_url=${encodeURIComponent(appUrl(req))}`, { method: 'POST' });
    return json({ url: r.link });
  } catch (err) {
    console.error('portal failed', err);
    return json({ error: 'Could not open billing. Please try again.' }, 502);
  }
}
