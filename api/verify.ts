import { billingEnabled } from './_lib/dodo.js';
import { body, json } from './_lib/http.js';
import { issueFor } from './_lib/issue.js';

const ID = /^[A-Za-z0-9_-]{4,80}$/;

/** After checkout (or "restore purchase"): exchanges a Dodo payment/subscription id for an entitlement token. */
export async function POST(req: Request) {
  if (!billingEnabled()) return json({ error: 'Billing is not configured.' }, 503);
  const b = await body<{ paymentId?: string; subscriptionId?: string }>(req);
  const paymentId = b.paymentId && ID.test(b.paymentId) ? b.paymentId : undefined;
  const subscriptionId = b.subscriptionId && ID.test(b.subscriptionId) ? b.subscriptionId : undefined;
  if (!paymentId && !subscriptionId) return json({ error: 'Enter the payment or subscription ID from your receipt.' }, 400);
  try {
    const r = await issueFor({ paymentId, subscriptionId });
    return 'error' in r ? json(r, 402) : json(r);
  } catch (e) {
    console.error('verify failed', e);
    return json({ error: 'We could not find that purchase. Check the ID on your receipt email.' }, 404);
  }
}
