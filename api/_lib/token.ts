import crypto from 'node:crypto';

/**
 * Entitlement tokens: a signed note of what the buyer paid for. They are stored in the buyer's browser
 * (MatchWise keeps no accounts and never receives your files). Subscriptions get a short expiry and are
 * re-checked against Dodo by /api/entitlement.
 */
export type Entitlement = {
  tier: 'pro';
  /** Dodo subscription id. */
  ref: string;
  customer: string;
  /** Unix seconds; refreshed against Dodo by /api/entitlement. */
  exp: number;
};

const secret = () => {
  const s = process.env.ENTITLEMENT_SECRET;
  if (!s || s.length < 32) throw new Error('ENTITLEMENT_SECRET must be set (32+ chars)');
  return s;
};

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function sign(e: Entitlement): string {
  const body = b64(JSON.stringify(e));
  return `${body}.${b64(crypto.createHmac('sha256', secret()).update(body).digest())}`;
}

/** Returns the entitlement if the signature is valid (expiry is checked by the caller). */
export function verify(token: unknown): Entitlement | null {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = b64(crypto.createHmac('sha256', secret()).update(body).digest());
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export const SUBSCRIPTION_TOKEN_SECONDS = 3 * 24 * 3600;
