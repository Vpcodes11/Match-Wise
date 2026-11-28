import { billingEnabled, dodo, productFor } from './_lib/dodo.js';
import { appUrl, body, json } from './_lib/http.js';

/** Dodo hosted checkout for MatchWise Pro. No invoice data is ever sent. */
export async function POST(req: Request) {
  const b = await body<{ cycle?: 'monthly' | 'yearly' }>(req);
  const productId = productFor(b.cycle === 'yearly' ? 'yearly' : 'monthly');
  if (!billingEnabled() || !productId) return json({ error: 'Checkout is not available yet.' }, 503);
  try {
    const res = await dodo<{ checkout_url: string }>('/checkouts', {
      method: 'POST',
      body: JSON.stringify({ product_cart: [{ product_id: productId, quantity: 1 }], metadata: { app: 'matchwise' }, return_url: `${appUrl(req)}/?checkout=return` }),
    });
    return json({ url: res.checkout_url });
  } catch (e) {
    console.error('checkout failed', e);
    return json({ error: 'Could not start checkout. Please try again.' }, 502);
  }
}
