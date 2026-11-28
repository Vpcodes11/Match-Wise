import { describe, it, expect, beforeEach } from 'vitest';
import { POST as checkout } from '../api/checkout';
import { POST as verifyRoute } from '../api/verify';
import { POST as entitlement } from '../api/entitlement';

const req = (body: unknown) => new Request('https://app.test/api/x', { method: 'POST', body: JSON.stringify(body) });

describe('api guards', () => {
  beforeEach(() => {
    delete process.env.DODO_PAYMENTS_API_KEY;
    process.env.ENTITLEMENT_SECRET = 'y'.repeat(40);
  });

  it('reports when billing is off', async () => {
    expect((await checkout(req({ cycle: 'monthly' }))).status).toBe(503);
  });

  it('verify needs billing and a well-formed id', async () => {
    expect((await verifyRoute(req({ paymentId: 'pay_123' }))).status).toBe(503);
    process.env.DODO_PAYMENTS_API_KEY = 'k';
    expect((await verifyRoute(req({ paymentId: '../../x' }))).status).toBe(400);
  });

  it('entitlement refuses a forged token', async () => {
    expect((await entitlement(req({ token: 'abc.def' }))).status).toBe(401);
  });
});
