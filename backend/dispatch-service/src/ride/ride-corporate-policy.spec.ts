import { ForbiddenException } from '@nestjs/common';
import { RideService } from './ride.service';
import { CorporateController } from '../corporate/corporate.controller';
import { CorporateService } from '../corporate/corporate.service';

describe('Phase 1 Corporate Ride Guardrails & Tenant Isolation', () => {
  const createMockRideService = (overrides: Record<string, any> = {}) => {
    const settingsStore = new Map<string, string>(overrides.settingsEntries || []);
    const tx: any = {
      walletTransaction: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'wtx-1' }),
      },
      wallet: {
        upsert: jest.fn().mockResolvedValue({ id: 'wal-drv-1', balance: 0 }),
        update: jest.fn().mockResolvedValue({ id: 'wal-drv-1', balance: 820 }),
      },
      corporateEmployee: {
        findUnique: jest.fn().mockResolvedValue(overrides.settlementEmployee ?? null),
        findFirst: jest.fn().mockResolvedValue(overrides.settlementEmployee ?? null),
        update: jest.fn().mockResolvedValue({}),
      },
      corporateAccount: {
        update: jest.fn().mockResolvedValue({}),
      },
      corporateCostCenter: {
        update: jest.fn().mockResolvedValue({}),
      },
      setting: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const val = settingsStore.get(where.key);
          return val !== undefined ? { key: where.key, value: val } : null;
        }),
        upsert: jest.fn().mockImplementation(async ({ where, create, update }: any) => {
          settingsStore.set(where.key, update?.value ?? create?.value);
          return { key: where.key, value: settingsStore.get(where.key) };
        }),
      },
      ride: {
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const prisma: any = {
      ride: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'ride-corp-1', ...data })),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ isVerifiedPassenger: true, isIdentityVerified: true, passengerTripCount: 0, maxFreeTrips: 1 }),
      },
      driverProfile: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'drv-user-1' }),
      },
      corporateEmployee: {
        findFirst: jest.fn().mockResolvedValue(overrides.corporateEmployee ?? null),
      },
      setting: tx.setting,
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(tx)),
    };

    const matchingService: any = { findBestDriver: jest.fn().mockResolvedValue(null) };
    const badgeService: any = {};
    const commissionService: any = {};
    const settingsService: any = {
      getSystemSetting: jest.fn().mockResolvedValue(null),
      updateSystemSetting: jest.fn().mockResolvedValue(null),
    };
    const notificationService: any = { sendNotification: jest.fn() };
    const pricingService: any = {
      calculateFare: jest.fn().mockResolvedValue({ finalFare: overrides.fare ?? 1000 }),
    };

    const service = new RideService(
      prisma,
      matchingService,
      badgeService,
      commissionService,
      settingsService,
      notificationService,
      pricingService,
    );
    jest.spyOn(service as any, 'startMatching').mockResolvedValue(undefined);
    return { service, prisma, tx, settingsStore };
  };

  it('rejects CORPORATE ride booking when passenger is not an active corporate employee', async () => {
    const { service } = createMockRideService({ corporateEmployee: null });
    await expect(
      service.createRide(
        'user-unlinked-1',
        { address: 'Westlands', lat: -1.26, lng: 36.8 },
        { address: 'JKIA', lat: -1.31, lng: 36.92 },
        1000,
        'STANDARD',
        true,
        undefined,
        { id: 'user-unlinked-1', role: 'PASSENGER' },
        'CORPORATE',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('hard-blocks CORPORATE ride when wallet + Option B overdraft buffer is insufficient', async () => {
    const { service } = createMockRideService({
      fare: 1500,
      corporateEmployee: {
        id: 'emp-1',
        corporateAccountId: 'org-1',
        costCenterId: 'cc-1',
        userId: 'user-emp-1',
        fullName: 'Alice',
        monthlyAllowance: 50000,
        currentMonthSpent: 0,
        allowAfterHours: true,
        status: 'ACTIVE',
        account: { id: 'org-1', companyName: 'Acme KE', status: 'ACTIVE', creditLimit: 100000, creditUsed: 0, graceBufferPercent: 10 },
        costCenter: { id: 'cc-1', name: 'Ops', monthlyBudget: 50000, currentSpend: 0 },
      },
      settingsEntries: [
        ['corp:policy:org-1', JSON.stringify({ maxFarePerTrip: 5000, graceWithJustification: true, safetyOverdraftBuffer: 500 })],
        ['corp:wallet:org-1', JSON.stringify({ balance: 200, overdraftLimit: 500, overdraftUsed: 0 })],
      ],
    });

    await expect(
      service.createRide(
        'user-emp-1',
        { address: 'Westlands', lat: -1.26, lng: 36.8 },
        { address: 'JKIA', lat: -1.31, lng: 36.92 },
        1500,
        'STANDARD',
        true,
        undefined,
        { id: 'user-emp-1', role: 'PASSENGER' },
        'CORPORATE',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('hard-blocks out-of-policy ride when Option C graceWithJustification is false, and flags it when true', async () => {
    const baseEmp = {
      id: 'emp-2',
      corporateAccountId: 'org-2',
      costCenterId: 'cc-2',
      userId: 'user-emp-2',
      fullName: 'Bob',
      monthlyAllowance: 50000,
      currentMonthSpent: 0,
      allowAfterHours: true,
      status: 'ACTIVE',
      account: { id: 'org-2', companyName: 'Beta KE', status: 'ACTIVE', creditLimit: 100000, creditUsed: 0, graceBufferPercent: 10 },
      costCenter: { id: 'cc-2', name: 'Sales', monthlyBudget: 50000, currentSpend: 0 },
    };

    const strict = createMockRideService({
      fare: 4000,
      corporateEmployee: baseEmp,
      settingsEntries: [
        ['corp:policy:org-2', JSON.stringify({ maxFarePerTrip: 2000, graceWithJustification: false, safetyOverdraftBuffer: 50000 })],
        ['corp:wallet:org-2', JSON.stringify({ balance: 10000, overdraftLimit: 50000, overdraftUsed: 0 })],
      ],
    });
    await expect(
      strict.service.createRide(
        'user-emp-2',
        { address: 'Westlands', lat: -1.26, lng: 36.8 },
        { address: 'JKIA', lat: -1.31, lng: 36.92 },
        4000,
        'STANDARD',
        true,
        undefined,
        { id: 'user-emp-2', role: 'PASSENGER' },
        'CORPORATE',
      ),
    ).rejects.toThrow(ForbiddenException);

    const grace = createMockRideService({
      fare: 4000,
      corporateEmployee: baseEmp,
      settingsEntries: [
        ['corp:policy:org-2', JSON.stringify({ maxFarePerTrip: 2000, graceWithJustification: true, safetyOverdraftBuffer: 50000 })],
        ['corp:wallet:org-2', JSON.stringify({ balance: 10000, overdraftLimit: 50000, overdraftUsed: 0 })],
      ],
    });
    const created = await grace.service.createRide(
      'user-emp-2',
      { address: 'Westlands', lat: -1.26, lng: 36.8 },
      { address: 'JKIA', lat: -1.31, lng: 36.92 },
      4000,
      'STANDARD',
      true,
      undefined,
      { id: 'user-emp-2', role: 'PASSENGER' },
      'CORPORATE',
    );
    expect(created.pickupLocation.isOutOfPolicy).toBe(true);
    expect(created.pickupLocation.corporateAccountId).toBe('org-2');
    const flagged = JSON.parse(grace.settingsStore.get('corp:trip-reviews:org-2') || '{}');
    expect(flagged['ride-corp-1']?.status).toBe('FLAGGED');
  });

  it('settles CORPORATE ride atomically against corporate ledger and fails closed when unlinked', async () => {
    const unlinked = createMockRideService({ settlementEmployee: null });
    const unpaidStatus = await (unlinked.service as any).settleCompletedRideWallet(
      { id: 'r-unlinked', passengerId: 'u-x', driverId: 'drv-1', paymentMethod: 'CORPORATE', pickupLocation: {} },
      1000,
      { platformCommission: 180, driverNetTakeHome: 820 },
    );
    expect(unpaidStatus).toBe('UNPAID');
    expect(unlinked.tx.wallet.update).not.toHaveBeenCalled();

    const linked = createMockRideService({
      settlementEmployee: {
        id: 'emp-3',
        corporateAccountId: 'org-3',
        costCenterId: 'cc-3',
        fullName: 'Carol',
        account: { id: 'org-3', companyName: 'Gamma KE', status: 'ACTIVE' },
        costCenter: { id: 'cc-3', name: 'Exec' },
      },
      settingsEntries: [
        ['corp:wallet:org-3', JSON.stringify({ balance: 400, overdraftLimit: 50000, overdraftUsed: 0, status: 'ACTIVE' })],
      ],
    });
    const billedStatus = await (linked.service as any).settleCompletedRideWallet(
      { id: 'r-linked', tripCode: 'TRP-26C-10001', passengerId: 'u-3', driverId: 'drv-1', paymentMethod: 'CORPORATE', pickupLocation: { corporateEmployeeId: 'emp-3' } },
      1000,
      { platformCommission: 180, driverNetTakeHome: 820 },
    );
    expect(billedStatus).toBe('CORPORATE_BILLED');
    expect(linked.tx.corporateAccount.update).toHaveBeenCalledWith({
      where: { id: 'org-3' },
      data: { creditUsed: { increment: 1000 } },
    });
    const walletAfter = JSON.parse(linked.settingsStore.get('corp:wallet:org-3') || '{}');
    expect(walletAfter.balance).toBe(0);
    expect(walletAfter.overdraftUsed).toBe(600);
    expect(walletAfter.status).toBe('OVERDRAWN');
  });

  it('blocks CORPORATE_ADMIN from cross-tenant accounts/invoices and blocks demo Safaricom fallback', async () => {
    const mockRideSvc: any = { createRide: jest.fn() };
    const mockSmsSvc: any = { sendSms: jest.fn().mockResolvedValue(undefined) };
    const corpService = new CorporateService({} as any, mockRideSvc, mockSmsSvc);
    const controller = new CorporateController(corpService);

    const corpAdminReq = { user: { id: 'u-admin-1', role: 'CORPORATE_ADMIN', orgId: 'org-own' } };
    await expect(controller.listAccounts(corpAdminReq)).rejects.toThrow(ForbiddenException);
    await expect(controller.listInvoices('org-rival', corpAdminReq)).rejects.toThrow(ForbiddenException);
    await expect(controller.payInvoice('inv-1', { paymentReference: 'FAKE' }, corpAdminReq)).rejects.toThrow(ForbiddenException);

    await expect(
      corpService.requestTripAuthorization({
        userId: 'random-non-employee',
        pickup: { address: 'A', latitude: -1.2, longitude: 36.8 },
        dropoff: { address: 'B', latitude: -1.3, longitude: 36.9 },
        estimatedFare: 500,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
