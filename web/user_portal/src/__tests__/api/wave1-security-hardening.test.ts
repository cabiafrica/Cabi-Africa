/** @jest-environment node */
jest.mock('../../lib/prisma', () => ({
  prisma: {
    setting: {
      findUnique: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    ride: {
      findFirst: jest.fn(),
    },
    driverProfile: {
      findFirst: jest.fn(),
    },
    $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
  },
}));

import { prisma } from '../../lib/prisma';
const mockPrisma = prisma as any;

import { signUserToken } from '../../lib/serverAuth';
import topupHandler from '../../pages/api/payments/topup';
import payoutHandler from '../../pages/api/payments/payout';
import rideStatusHandler from '../../pages/api/rides/status';
import saccoHandler from '../../pages/api/sacco/[...slug]';
import systemSettingsHandler from '../../pages/api/settings/system/[key]';

function createMockRes() {
  const headers: Record<string, string> = {};
  const res: any = {
    headers,
    statusCode: 200,
    body: undefined,
    setHeader: jest.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    status: jest.fn(function (this: any, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function (this: any, payload: any) {
      this.body = payload;
      return this;
    }),
    end: jest.fn().mockReturnThis(),
  };
  return res;
}

describe('Wave 1 Security Hardening Regression Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects unauthenticated wallet top-up and unsupported CARD top-up', async () => {
    const unauthRes = createMockRes();
    await topupHandler(
      { method: 'POST', headers: {}, body: { userId: 'u1', amount: 5000, provider: 'CARD' } } as any,
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const token = signUserToken({ sub: 'u1', role: 'PASSENGER' });
    const cardRes = createMockRes();
    await topupHandler(
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { userId: 'u1', amount: 5000, provider: 'CARD' },
      } as any,
      cardRes
    );
    expect(cardRes.statusCode).toBe(400);
    expect(mockPrisma.setting.upsert).not.toHaveBeenCalled();
  });

  it('blocks zero-balance payout when user has no existing wallet row', async () => {
    mockPrisma.setting.findUnique.mockResolvedValueOnce(null);
    const token = signUserToken({ sub: 'u-empty', role: 'DRIVER' });
    const res = createMockRes();

    await payoutHandler(
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { phone: '+254712345678', amount: 1000, provider: 'AIRTEL_MONEY' },
      } as any,
      res
    );

    expect(res.statusCode).toBe(400);
    expect(res.body?.message).toMatch(/Insufficient wallet balance/i);
  });

  it('blocks unauthenticated access to /api/rides/status and projects only safe driver fields', async () => {
    const unauthRes = createMockRes();
    await rideStatusHandler({ method: 'GET', headers: {}, query: { rideId: 'r1' } } as any, unauthRes);
    expect(unauthRes.statusCode).toBe(401);

    const token = signUserToken({ sub: 'pax-1', role: 'PASSENGER' });
    mockPrisma.ride.findFirst.mockResolvedValueOnce({
      id: 'r1',
      passengerId: 'pax-1',
      driver: { userId: 'drv-1', user: { id: 'drv-1', fullName: 'Driver One' }, vehicles: [] },
    });
    const authRes = createMockRes();
    await rideStatusHandler(
      { method: 'GET', headers: { authorization: `Bearer ${token}` }, query: { rideId: 'r1' } } as any,
      authRes
    );
    expect(authRes.statusCode).toBe(200);
    const includeArg = mockPrisma.ride.findFirst.mock.calls[0][0].include;
    expect(includeArg.driver.include.user).toEqual({
      select: expect.objectContaining({ id: true, fullName: true }),
    });
    expect(includeArg.driver.include.user).not.toBe(true);
  });

  it('blocks unauthenticated SACCO balance and transaction queries', async () => {
    const res = createMockRes();
    await saccoHandler({ method: 'GET', headers: {}, query: { slug: ['balance'], driverId: 'd1' } } as any, res);
    expect(res.statusCode).toBe(401);
  });

  it('blocks path traversal keys on /api/settings/system/[key]', async () => {
    const res = createMockRes();
    await systemSettingsHandler(
      { method: 'GET', headers: {}, query: { key: '../../internal/secrets' } } as any,
      res
    );
    expect(res.statusCode).toBe(400);
  });
});
