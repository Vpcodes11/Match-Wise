/**
 * Dodo Payments (merchant of record). One product family: MatchWise Pro.
 *   DODO_PRODUCT_PRO_MONTHLY   subscription
 *   DODO_PRODUCT_PRO_YEARLY    subscription
 */
export type PaidTier = 'pro';

const base = () => (process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'https://live.dodopayments.com' : 'https://test.dodopayments.com');

export const billingEnabled = () => Boolean(process.env.DODO_PAYMENTS_API_KEY);

export const productFor = (cycle: 'monthly' | 'yearly') =>
  cycle === 'yearly' ? process.env.DODO_PRODUCT_PRO_YEARLY : process.env.DODO_PRODUCT_PRO_MONTHLY;

export const tierForProduct = (id: string | null | undefined): PaidTier | null =>
  id && (id === process.env.DODO_PRODUCT_PRO_MONTHLY || id === process.env.DODO_PRODUCT_PRO_YEARLY) ? 'pro' : null;

export async function dodo<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DODO_PAYMENTS_API_KEY}`, ...(init.headers || {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Dodo ${init.method || 'GET'} ${path}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export type DodoPayment = {
  payment_id: string;
  status?: string | null;
  subscription_id?: string | null;
  customer: { customer_id: string; email: string };
  metadata?: Record<string, string>;
  product_cart?: Array<{ product_id: string; quantity: number }> | null;
};
export type DodoSubscription = {
  subscription_id: string;
  product_id: string;
  status: string;
  next_billing_date?: string;
  customer: { customer_id: string; email: string };
};

export const getPayment = (id: string) => dodo<DodoPayment>(`/payments/${encodeURIComponent(id)}`);
export const getSubscription = (id: string) => dodo<DodoSubscription>(`/subscriptions/${encodeURIComponent(id)}`);
/** active, or past_due during Dodo's retry window, keeps access. */
export const keepsAccess = (status: string) => status === 'active' || status === 'past_due';
