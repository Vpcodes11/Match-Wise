import { getPayment, getSubscription, keepsAccess, tierForProduct } from './dodo.js';
import { sign, SUBSCRIPTION_TOKEN_SECONDS, type Entitlement } from './token.js';

/** Looks the subscription up at Dodo and returns a fresh signed entitlement, or why not. */
export async function issueFor(ids: { paymentId?: string; subscriptionId?: string }): Promise<{ token: string; entitlement: Entitlement } | { error: string }> {
  let subscriptionId = ids.subscriptionId;
  if (!subscriptionId && ids.paymentId) subscriptionId = (await getPayment(ids.paymentId)).subscription_id || undefined;
  if (!subscriptionId) return { error: 'No MatchWise Pro subscription found for that ID.' };
  const s = await getSubscription(subscriptionId);
  if (tierForProduct(s.product_id) !== 'pro') return { error: 'That subscription is not MatchWise Pro.' };
  if (!keepsAccess(s.status)) return { error: `Your subscription is ${s.status.replace('_', ' ')}.` };
  const entitlement: Entitlement = { tier: 'pro', ref: s.subscription_id, customer: s.customer.customer_id, exp: Math.floor(Date.now() / 1000) + SUBSCRIPTION_TOKEN_SECONDS };
  return { token: sign(entitlement), entitlement };
}
