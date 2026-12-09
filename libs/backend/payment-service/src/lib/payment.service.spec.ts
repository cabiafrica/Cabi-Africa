import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { PaymentService } from './payment.service';
import { EarningsController, PayoutMethodsController, PayoutsController } from './payment.controller';

describe('Phase 2: Prisma-Backed PaymentService, Wallets, Payouts & Cash Settlement', () => {
  let service: PaymentService;
  let mockPrisma: any;
  let wallets: Map<string, any>;
  let walletTxs: any[];
  let payoutMethods: any[];
  let payoutRequests: any[];
  let driverProfiles: Map<string, { id: string; userId: string; totalRidesCompleted: number }>;

  beforeEach(() => {
    wallets = new Map();
    walletTxs = [];
    payoutMethods = [];
    payoutRequests = [];
    driverProfiles = new Map([
      ['drv-prof-1', { id: 'drv-prof-1', userId: 'user-drv-1', totalRidesCompleted: 12 }],
    ]);

    const txClient: any = {
      wallet: {
        upsert: jest.fn(async ({ where, create }: any) => {
          let w = wallets.get(where.userId);
          if (!w) {
            w = { id: `wal_${where.userId}`, userId: where.userId, balance: Number(create.balance ?? 0), currency: create.currency || 'KES' };
            wallets.set(where.userId, w);
          }
          return { ...w };
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          for (const w of wallets.values()) {
            if (w.id === where.id || w.userId === where.userId) return { ...w };
          }
          return null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          for (const w of wallets.values()) {
            if (w.id === where.id || w.userId === where.userId) {
              if (data.balance?.increment !== undefined) w.balance = Number((w.balance + Number(data.balance.increment)).toFixed(2));
              if (data.balance?.decrement !== undefined) w.balance = Number((w.balance - Number(data.balance.decrement)).toFixed(2));
              return { ...w };
            }
          }
          throw new Error('Wallet not found');
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          for (const w of wallets.values()) {
            if (w.id === where.id && (where.balance?.gte === undefined || w.balance >= Number(where.balance.gte))) {
              if (data.balance?.decrement !== undefined) w.balance = Number((w.balance - Number(data.balance.decrement)).toFixed(2));
              return { count: 1 };
            }
          }
          return { count: 0 };
        }),
      },
      walletTransaction: {
        findUnique: jest.fn(async ({ where }: any) => walletTxs.find((t) => t.referenceId === where.referenceId) || null),
        findMany: jest.fn(async ({ where }: any) =>
          walletTxs.filter((t) => (!where.walletId || t.walletId === where.walletId) && (!where.userId || t.userId === where.userId)),
        ),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `wtx_${walletTxs.length + 1}`, createdAt: new Date(), ...data };
          walletTxs.push(row);
          return row;
        }),
      },
      payoutMethod: {
        findMany: jest.fn(async ({ where }: any) => payoutMethods.filter((m) => m.userId === where.userId)),
        findFirst: jest.fn(async ({ where }: any) =>
          payoutMethods.find((m) => m.userId === where.userId && (!where.id || m.id === where.id)) || null,
        ),
        count: jest.fn(async ({ where }: any) => payoutMethods.filter((m) => m.userId === where.userId).length),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `pm_${payoutMethods.length + 1}`, createdAt: new Date(), ...data };
          payoutMethods.push(row);
          return row;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const m of payoutMethods) {
            if (m.userId === where.userId && (where.isDefault === undefined || m.isDefault === where.isDefault)) {
              Object.assign(m, data);
              count++;
            }
          }
          return { count };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const m = payoutMethods.find((x) => x.id === where.id);
          Object.assign(m, data);
          return m;
        }),
        deleteMany: jest.fn(async ({ where }: any) => {
          const before = payoutMethods.length;
          payoutMethods = payoutMethods.filter((m) => !(m.id === where.id && m.userId === where.userId));
          return { count: before - payoutMethods.length };
        }),
      },
      payoutRequest: {
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `pr_${payoutRequests.length + 1}`, createdAt: new Date(), ...data };
          payoutRequests.push(row);
          return row;
        }),
        findUnique: jest.fn(async ({ where }: any) => payoutRequests.find((r) => r.id === where.id) || null),
        findMany: jest.fn(async ({ where }: any) =>
          payoutRequests
            .filter((r) => {
              if (where?.userId && r.userId !== where.userId) return false;
              if (where?.status && r.status !== where.status) return false;
              if (where?.id?.in && !where.id.in.includes(r.id)) return false;
              return true;
            })
            .map((r) => ({
              ...r,
              user: { id: r.userId, fullName: 'Captain Test', phone: '+254700000001', driverProfile: { id: 'drv-prof-1', totalRidesCompleted: 12 } },
            })),
        ),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const r of payoutRequests) {
            if (r.id === where.id && (!where.status || r.status === where.status)) {
              Object.assign(r, data);
              count++;
            }
          }
          return { count };
        }),
        aggregate: jest.fn(async () => ({ _sum: { amount: 0 } })),
      },
      ride: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      driverProfile: {
        findUnique: jest.fn(async ({ where }: any) => {
          for (const dp of driverProfiles.values()) {
            if ((where.id && dp.id === where.id) || (where.userId && dp.userId === where.userId)) return dp;
          }
          return null;
        }),
      },
      transactionLedger: {
        aggregate: jest.fn(async () => ({ _sum: { driverNetTakeHome: 820, baseFare: 1000, platformCommission: 180 }, _count: { id: 1 } })),
        findMany: jest.fn(async () => []),
      },
    };

    mockPrisma = {
      ...txClient,
      $transaction: jest.fn(async (arg: any) => {
        if (typeof arg === 'function') return arg(txClient);
        return Promise.all(arg);
      }),
    };

    service = new PaymentService(mockPrisma);
  });

  it('persists KES wallets, resolves driverProfileId to userId, and blocks disabled M-Pesa/Card rails', async () => {
    const w = await service.getWallet('drv-prof-1');
    expect(w.userId).toBe('user-drv-1');
    expect(w.currency).toBe('KES');
    expect(w.balance).toBe(0);

    await expect(
      service.processPayment('ride-1', 500, 'MPESA', 'pax-1', 'drv-prof-1'),
    ).rejects.toThrow(ServiceUnavailableException);
    await expect(
      service.processPayment('ride-1', 500, 'CARD', 'pax-1', 'drv-prof-1'),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('settles WALLET payments atomically with 82% driver credit and idempotency', async () => {
    await service.topUpWallet('pax-1', 1000, 'topup-1');
    const res1 = await service.processPayment('ride-wal-1', 500, 'WALLET', 'pax-1', 'drv-prof-1', 'idem-wal-1');
    expect(res1.status).toBe('SUCCESS');
    expect(res1.duplicate).toBe(false);

    // Replaying identical idempotency key does NOT double-debit
    const res2 = await service.processPayment('ride-wal-1', 500, 'WALLET', 'pax-1', 'drv-prof-1', 'idem-wal-1');
    expect(res2.duplicate).toBe(true);

    const paxWal = await service.getWallet('pax-1');
    const drvWal = await service.getWallet('user-drv-1');
    expect(paxWal.balance).toBe(500);
    expect(drvWal.balance).toBe(410); // 82% of 500

    await expect(
      service.processPayment('ride-wal-2', 900, 'WALLET', 'pax-1', 'drv-prof-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('settles CASH trips by deducting 18% platform commission from driver wallet', async () => {
    await service.topUpWallet('user-drv-1', 1000, 'seed-drv');
    const res = await service.processPayment('ride-cash-1', 500, 'CASH', 'pax-1', 'drv-prof-1');
    expect(res.status).toBe('SUCCESS');

    const drvWal = await service.getWallet('drv-prof-1');
    expect(drvWal.balance).toBe(910); // 1000 - 90 (18% of 500)
  });

  it('enforces minimum amount, payout method, atomic wallet reserve, admin disburse & reject refund', async () => {
    await service.topUpWallet('user-drv-1', 1000, 'seed-payout');

    // Reject < KES 50 (blocks KES 0 withdrawals)
    await expect(service.requestPayout('user-drv-1', { amount: 0 })).rejects.toThrow(BadRequestException);
    // Reject missing payout method ("Not set")
    await expect(service.requestPayout('user-drv-1', { amount: 200 })).rejects.toThrow(BadRequestException);

    // Save default payout method
    const pm = await service.addPayoutMethod('user-drv-1', { type: 'BANK', bankName: 'KCB', accountNumber: '1100229944' });
    expect(pm.isDefault).toBe(true);
    expect(pm.accountNumber).toBe('****9944');

    // Request two payouts atomically
    const p1 = await service.requestPayout('user-drv-1', { amount: 400 });
    const p2 = await service.requestPayout('user-drv-1', { amount: 300 });
    expect(p1.status).toBe('PENDING');
    expect((await service.getWallet('user-drv-1')).balance).toBe(300);

    // Over-withdrawal blocked
    await expect(service.requestPayout('user-drv-1', { amount: 500 })).rejects.toThrow(BadRequestException);

    // Admin batch disburse p1
    const disbursed = await service.batchDisbursePayouts('admin-1', { payoutIds: [p1.id] });
    expect(disbursed.disbursedCount).toBe(1);
    expect(disbursed.totalAmount).toBe(400);

    // Admin reject p2 refunds KES 300 back to wallet
    await service.rejectPayout('admin-1', p2.id, 'Invalid bank details');
    expect((await service.getWallet('user-drv-1')).balance).toBe(600);
  });

  it('blocks non-admin access on admin payout endpoints and allows driverProfile.id on earnings', async () => {
    const payoutsCtrl = new PayoutsController(service);
    const earningsCtrl = new EarningsController(service);
    const methodsCtrl = new PayoutMethodsController(service);

    const paxReq = { user: { id: 'pax-1', role: 'PASSENGER' } };
    await expect(payoutsCtrl.getPendingPayouts(paxReq)).rejects.toThrow(ForbiddenException);
    await expect(payoutsCtrl.batchDisburse(paxReq, { payoutIds: ['pr_1'] })).rejects.toThrow(ForbiddenException);

    const drvReq = { user: { id: 'user-drv-1', role: 'DRIVER', driverProfile: { id: 'drv-prof-1' } } };
    const bal = await earningsCtrl.getEarningsBalance(drvReq, 'drv-prof-1');
    expect(bal).toEqual({ balance: 0, currency: 'KES' });

    const createdMethod = await methodsCtrl.addMyPayoutMethod(drvReq, { type: 'BANK', bankName: 'Equity', accountNumber: '0011223344' });
    expect(createdMethod.bankName).toBe('Equity');
  });
});
