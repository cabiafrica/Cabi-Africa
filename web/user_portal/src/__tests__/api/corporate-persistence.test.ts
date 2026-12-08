/** @jest-environment node */
import * as bcrypt from 'bcryptjs';

jest.setTimeout(15000);

jest.mock('../../lib/prisma', () => {
  const dbState = {
    users: new Map<string, any>(),
    corporateAccounts: new Map<string, any>(),
    costCenters: new Map<string, any>(),
    employees: new Map<string, any>(),
    settings: new Map<string, { key: string; value: string }>(),
    rides: [] as any[],
  };

  function matchesWhere(row: any, where: any): boolean {
    if (!where) return true;
    if (where.OR && Array.isArray(where.OR)) {
      return where.OR.some((clause: any) => matchesWhere(row, clause));
    }
    return Object.entries(where).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && 'equals' in v) {
        const a = String(row[k] ?? '');
        const b = String(v.equals ?? '');
        return v.mode === 'insensitive' ? a.toLowerCase() === b.toLowerCase() : a === b;
      }
      if (v && typeof v === 'object' && 'in' in v) {
        return Array.isArray(v.in) && v.in.includes(row[k]);
      }
      return row[k] === v;
    });
  }

  const prismaMock: any = {
    __dbState: dbState,
    user: {
      findFirst: jest.fn(async ({ where }: any) => {
        for (const u of dbState.users.values()) {
          if (matchesWhere(u, where)) return u;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const id = `usr-${dbState.users.size + 1}`;
        const row = { id, status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date(), ...data };
        dbState.users.set(id, row);
        return row;
      }),
    },
    corporateAccount: {
      findFirst: jest.fn(async ({ where }: any) => {
        for (const a of dbState.corporateAccounts.values()) {
          if (matchesWhere(a, where)) return a;
        }
        return null;
      }),
      findUnique: jest.fn(async ({ where, include }: any) => {
        const a = dbState.corporateAccounts.get(where.id);
        if (!a) return null;
        const out: any = { ...a };
        if (include?.employees) {
          out.employees = Array.from(dbState.employees.values())
            .filter((e) => e.corporateAccountId === a.id)
            .map((e) => ({
              ...e,
              costCenter: dbState.costCenters.get(e.costCenterId),
            }));
        }
        if (include?.costCenters) {
          out.costCenters = Array.from(dbState.costCenters.values()).filter(
            (c) => c.corporateAccountId === a.id
          );
        }
        return out;
      }),
      create: jest.fn(async ({ data }: any) => {
        const id = `corp-pg-${dbState.corporateAccounts.size + 1}`;
        const row = {
          id,
          creditLimit: 500000,
          creditUsed: 0,
          status: 'ACTIVE',
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        dbState.corporateAccounts.set(id, row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = dbState.corporateAccounts.get(where.id);
        if (!row) throw new Error('Not found');
        const next = { ...row, updatedAt: new Date() };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as any)) {
            next[k] = Number(next[k] || 0) + Number((v as any).increment);
          } else {
            next[k] = v;
          }
        }
        dbState.corporateAccounts.set(where.id, next);
        return next;
      }),
    },
    corporateCostCenter: {
      create: jest.fn(async ({ data }: any) => {
        const id = `cc-${dbState.costCenters.size + 1}`;
        const row = { id, currentSpend: 0, createdAt: new Date(), ...data };
        dbState.costCenters.set(id, row);
        return row;
      }),
    },
    corporateEmployee: {
      findFirst: jest.fn(async ({ where, include }: any) => {
        for (const e of dbState.employees.values()) {
          if (matchesWhere(e, where)) {
            return {
              ...e,
              ...(include?.account ? { account: dbState.corporateAccounts.get(e.corporateAccountId) } : {}),
              ...(include?.costCenter ? { costCenter: dbState.costCenters.get(e.costCenterId) } : {}),
            };
          }
        }
        return null;
      }),
      create: jest.fn(async ({ data, include }: any) => {
        const id = `emp-${dbState.employees.size + 1}`;
        const row = {
          id,
          currentMonthSpent: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        dbState.employees.set(id, row);
        return {
          ...row,
          ...(include?.costCenter ? { costCenter: dbState.costCenters.get(row.costCenterId) } : {}),
        };
      }),
      update: jest.fn(async ({ where, data, include }: any) => {
        const row = dbState.employees.get(where.id);
        if (!row) throw new Error('Employee not found');
        const next = { ...row, ...data, updatedAt: new Date() };
        dbState.employees.set(where.id, next);
        return {
          ...next,
          ...(include?.costCenter ? { costCenter: dbState.costCenters.get(next.costCenterId) } : {}),
        };
      }),
      delete: jest.fn(async ({ where }: any) => {
        dbState.employees.delete(where.id);
        return { id: where.id };
      }),
    },
    setting: {
      findUnique: jest.fn(async ({ where }: any) => dbState.settings.get(where.key) || null),
      upsert: jest.fn(async ({ where, update, create }: any) => {
        const existing = dbState.settings.get(where.key);
        const next = existing ? { key: where.key, value: update.value } : { key: create.key, value: create.value };
        dbState.settings.set(where.key, next);
        return next;
      }),
    },
    ride: {
      findMany: jest.fn(async ({ where }: any) =>
        dbState.rides.filter((r) => matchesWhere(r, where))
      ),
    },
  };

  return { prisma: prismaMock };
});

jest.mock('../../lib/otpService', () => ({
  sendEmailMessage: jest.fn().mockResolvedValue({ sent: true }),
}));

import { prisma } from '../../lib/prisma';
const mockPrisma: any = prisma;
const dbState: {
  users: Map<string, any>;
  corporateAccounts: Map<string, any>;
  costCenters: Map<string, any>;
  employees: Map<string, any>;
  settings: Map<string, { key: string; value: string }>;
  rides: any[];
} = mockPrisma.__dbState;

import registerHandler from '../../pages/api/corporate/register';
import loginHandler from '../../pages/api/corporate/login';
import overviewHandler from '../../pages/api/corporate/overview';
import accountHandler from '../../pages/api/corporate/account';
import membersHandler from '../../pages/api/corporate/members';
import inviteHandler from '../../pages/api/corporate/invite/[token]';
import walletHandler from '../../pages/api/corporate/wallet';
import policyHandler from '../../pages/api/corporate/policy';
import ridesHandler from '../../pages/api/corporate/rides';
import { signUserToken, verifyUserToken } from '../../lib/serverAuth';

function createMockReq(overrides: Partial<any> = {}) {
  return {
    method: 'POST',
    headers: { 'x-forwarded-for': `10.0.0.${Math.floor(Math.random() * 200) + 1}` },
    query: {},
    body: {},
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  } as any;
}

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: undefined,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) {
      this.headers[k] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

describe('Corporate Portal PostgreSQL Persistence & Tenant Isolation', () => {
  beforeEach(() => {
    dbState.users.clear();
    dbState.corporateAccounts.clear();
    dbState.costCenters.clear();
    dbState.employees.clear();
    dbState.settings.clear();
    dbState.rides = [];
    jest.clearAllMocks();
  });

  it('persists registration to PostgreSQL tables and issues orgId-scoped CORPORATE_ADMIN JWT', async () => {
    const res = createMockRes();
    await registerHandler(
      createMockReq({
        body: {
          companyName: 'Rift Logistics Ltd',
          businessEmail: 'fleet@riftlogistics.co.ke',
          phone: '+254712345678',
          regNumber: 'PVT-2026-991',
          kraPin: 'P051234567Z',
          industry: 'Logistics',
          city: 'Nairobi',
          country: 'Kenya',
          adminName: 'Amina Hassan',
          password: 'Corp#Strong2026!',
        },
      }),
      res
    );

    expect(res.statusCode).toBe(201);
    expect(res.body.success).toBe(true);
    expect(mockPrisma.corporateAccount.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.corporateCostCenter.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.corporateEmployee.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.user.create).toHaveBeenCalledTimes(1);

    const decoded = verifyUserToken(res.body.token);
    expect(decoded?.role).toBe('CORPORATE_ADMIN');
    expect(decoded?.orgId).toBe(res.body.account.id);

    // Duplicate email returns 409
    const dupRes = createMockRes();
    await registerHandler(
      createMockReq({
        body: {
          companyName: 'Rift Logistics Clone',
          businessEmail: 'fleet@riftlogistics.co.ke',
          phone: '+254712345699',
          regNumber: 'PVT-2026-992',
          adminName: 'Amina Clone',
          password: 'Corp#Strong2026!',
        },
      }),
      dupRes
    );
    expect(dupRes.statusCode).toBe(409);
  });

  it('authenticates persisted PostgreSQL corporate admin via /api/corporate/login and rejects bad password', async () => {
    const regRes = createMockRes();
    await registerHandler(
      createMockReq({
        body: {
          companyName: 'Kilimani Capital',
          businessEmail: 'admin@kilimanicapital.co.ke',
          phone: '+254722334455',
          regNumber: 'PVT-2026-777',
          adminName: 'Peter Otieno',
          password: 'Kilimani#2026Pass!',
        },
      }),
      regRes
    );
    expect(regRes.statusCode).toBe(201);

    // Wrong password -> 401
    const badRes = createMockRes();
    await loginHandler(
      createMockReq({
        body: { email: 'admin@kilimanicapital.co.ke', password: 'WrongPassword123!' },
      }),
      badRes
    );
    expect(badRes.statusCode).toBe(401);

    // Correct password -> 200 with orgId-scoped JWT
    const okRes = createMockRes();
    await loginHandler(
      createMockReq({
        body: { email: 'admin@kilimanicapital.co.ke', password: 'Kilimani#2026Pass!' },
      }),
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.account.id).toBe(regRes.body.account.id);
    const decoded = verifyUserToken(okRes.body.token);
    expect(decoded?.orgId).toBe(regRes.body.account.id);
    expect(decoded?.role).toBe('CORPORATE_ADMIN');
  });

  it('blocks cross-tenant IDOR across all corporate endpoints and allows own org + platform ADMIN', async () => {
    const regA = createMockRes();
    await registerHandler(
      createMockReq({
        body: {
          companyName: 'Company Alpha',
          businessEmail: 'admin@alpha.co.ke',
          phone: '+254701111111',
          regNumber: 'REG-ALPHA-1',
          adminName: 'Alice Alpha',
          password: 'Alpha#Secure2026!',
        },
      }),
      regA
    );
    const regB = createMockRes();
    await registerHandler(
      createMockReq({
        body: {
          companyName: 'Company Beta',
          businessEmail: 'admin@beta.co.ke',
          phone: '+254702222222',
          regNumber: 'REG-BETA-2',
          adminName: 'Bob Beta',
          password: 'Beta#Secure2026!',
        },
      }),
      regB
    );

    const tokenA = regA.body.token;
    const orgA = regA.body.account.id;
    const orgB = regB.body.account.id;

    // Cross-tenant attempts from Alpha -> Beta must all return 403
    for (const handler of [overviewHandler, accountHandler, membersHandler, walletHandler, policyHandler, ridesHandler]) {
      const idorRes = createMockRes();
      await handler(
        createMockReq({
          method: 'GET',
          headers: { authorization: `Bearer ${tokenA}` },
          query: { orgId: orgB },
        }),
        idorRes
      );
      expect(idorRes.statusCode).toBe(403);
    }

    // Own-tenant access succeeds with expected dashboard metrics shape
    const ownOverviewRes = createMockRes();
    await overviewHandler(
      createMockReq({
        method: 'GET',
        headers: { authorization: `Bearer ${tokenA}` },
        query: { orgId: orgA },
      }),
      ownOverviewRes
    );
    expect(ownOverviewRes.statusCode).toBe(200);
    expect(ownOverviewRes.body.data.account.companyName).toBe('Company Alpha');
    expect(ownOverviewRes.body.data.metrics.totalMembersCount).toBe(1);
    expect(ownOverviewRes.body.data.metrics.activeMembersCount).toBe(1);

    // Platform ADMIN can inspect Beta
    const adminToken = signUserToken({ sub: 'super-admin-1', role: 'ADMIN' });
    const adminRes = createMockRes();
    await accountHandler(
      createMockReq({
        method: 'GET',
        headers: { authorization: `Bearer ${adminToken}` },
        query: { orgId: orgB },
      }),
      adminRes
    );
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.body.data.companyName).toBe('Company Beta');
  });

  it('persists employee invite and acceptance in PostgreSQL settings and corporateEmployee', async () => {
    const reg = createMockRes();
    await registerHandler(
      createMockReq({
        body: {
          companyName: 'Nairobi Tech Hub',
          businessEmail: 'ops@nairobitech.co.ke',
          phone: '+254711223344',
          regNumber: 'REG-NTH-1',
          adminName: 'Wanjiku Mwangi',
          password: 'Nairobi#Tech2026!',
        },
      }),
      reg
    );
    const token = reg.body.token;
    const orgId = reg.body.account.id;

    // Invite employee
    const inviteRes = createMockRes();
    await membersHandler(
      createMockReq({
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, host: 'cabi.africa' },
        query: { orgId },
        body: {
          fullName: 'James Kariuki',
          email: 'james@nairobitech.co.ke',
          phone: '+254799887766',
          role: 'EMPLOYEE',
          department: 'Engineering',
        },
      }),
      inviteRes
    );
    expect(inviteRes.statusCode).toBe(201);
    expect(inviteRes.body.data.inviteUrl).toMatch(/^https:\/\/cabi\.africa\/corporate\/join\?token=/);
    expect(inviteRes.body.data.member.department).toBe('Engineering');
    expect(inviteRes.body.data.invite.department).toBe('Engineering');
    const inviteToken = inviteRes.body.data.invite.token;

    // GET invite masks phone
    const getInviteRes = createMockRes();
    await inviteHandler(createMockReq({ method: 'GET', query: { token: inviteToken } }), getInviteRes);
    expect(getInviteRes.statusCode).toBe(200);
    expect(getInviteRes.body.data.companyName).toBe('Nairobi Tech Hub');
    expect(getInviteRes.body.data.phone).toBe('+2547****66');

    // Accept invite as the invited employee
    const empToken = signUserToken({
      sub: 'usr-james-1',
      email: 'james@nairobitech.co.ke',
      role: 'PASSENGER',
    });
    const acceptRes = createMockRes();
    await inviteHandler(
      createMockReq({
        method: 'POST',
        headers: { authorization: `Bearer ${empToken}` },
        query: { token: inviteToken },
      }),
      acceptRes
    );
    expect(acceptRes.statusCode).toBe(200);
    expect(acceptRes.body.data.status).toBe('ACTIVE');
    expect(acceptRes.body.data.userId).toBe('usr-james-1');

    // Reusing accepted invite fails with 400
    const replayRes = createMockRes();
    await inviteHandler(
      createMockReq({
        method: 'POST',
        headers: { authorization: `Bearer ${empToken}` },
        query: { token: inviteToken },
      }),
      replayRes
    );
    expect(replayRes.statusCode).toBe(400);
  });

  it('rejects suspended corporate account on login with 403', async () => {
    const hash = await bcrypt.hash('Valid#Pass2026!', 10);
    dbState.users.set('usr-sus', {
      id: 'usr-sus',
      email: 'ceo@suspended.co.ke',
      phone: '+254700000111',
      password: hash,
      fullName: 'Suspended CEO',
      status: 'ACTIVE',
    });
    dbState.corporateAccounts.set('corp-sus', {
      id: 'corp-sus',
      companyName: 'Suspended Co',
      kraPin: 'P059999999Z',
      billingEmail: 'ceo@suspended.co.ke',
      contactPhone: '+254700000111',
      status: 'SUSPENDED',
    });

    const res = createMockRes();
    await loginHandler(
      createMockReq({
        body: { email: 'ceo@suspended.co.ke', password: 'Valid#Pass2026!' },
      }),
      res
    );
    expect(res.statusCode).toBe(403);
  });
});
