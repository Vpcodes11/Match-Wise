/**
 * MatchWise Pro on this browser. A signed token from /api is stored locally; there are no accounts and
 * no invoice data ever leaves the device. Subscriptions are re-checked with Dodo Payments on load.
 */
type Payload = { tier: 'pro'; ref: string; customer: string; exp: number };

const KEY = 'matchwise_pro_token';

const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const write = (t: string | null) => {
  try {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
};

export function decode(token: string | null): Payload | null {
  if (!token) return null;
  try {
    const b = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4)));
  } catch {
    return null;
  }
}

export const isPro = () => {
  const p = decode(read());
  return Boolean(p && p.tier === 'pro' && p.exp * 1000 > Date.now());
};

async function post<T>(path: string, data: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  return (await res.json().catch(() => ({}))) as T;
}

export async function startCheckout(cycle: 'monthly' | 'yearly') {
  const r = await post<{ url?: string; error?: string }>('/api/checkout', { cycle });
  if (r.url) window.location.href = r.url;
  else throw new Error(r.error || 'Could not start checkout.');
}

export async function redeem(id: string) {
  const ref = id.trim();
  const r = await post<{ token?: string; error?: string }>('/api/verify', ref.startsWith('sub') ? { subscriptionId: ref } : { paymentId: ref });
  if (!r.token) throw new Error(r.error || 'Subscription not found.');
  write(r.token);
}

export async function handleCheckoutReturn(): Promise<string | null> {
  const url = new URL(window.location.href);
  if (url.searchParams.get('checkout') !== 'return') return null;
  const subscriptionId = url.searchParams.get('subscription_id');
  const paymentId = url.searchParams.get('payment_id');
  const status = url.searchParams.get('status');
  window.history.replaceState({}, '', url.pathname);
  if (status && !['succeeded', 'active'].includes(status)) return 'Payment was not completed. You have not been charged.';
  const r = await post<{ token?: string; error?: string }>('/api/verify', { subscriptionId, paymentId });
  if (!r.token) return r.error || 'We could not confirm the payment yet. Use "Restore Pro" with the ID on your receipt.';
  write(r.token);
  return 'MatchWise Pro is active on this browser. Thank you!';
}

export async function refreshPro() {
  const t = read();
  if (!t) return;
  try {
    const r = await post<{ token?: string; expired?: boolean }>('/api/entitlement', { token: t });
    if (r.token) write(r.token);
    else if (r.expired) write(null);
  } catch {
    /* offline: keep until expiry */
  }
}

export async function openPortal() {
  const r = await post<{ url?: string; error?: string }>('/api/portal', { token: read() });
  if (r.url) window.location.href = r.url;
  else throw new Error(r.error || 'Could not open billing.');
}

export const hasToken = () => Boolean(read());
