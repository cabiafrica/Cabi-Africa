/** @jest-environment node */

jest.mock('../../lib/prisma', () => ({
    prisma: {
        user: {
            findFirst: jest.fn(),
            findUnique: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            upsert: jest.fn(),
        },
        driverProfile: {
            create: jest.fn(),
            upsert: jest.fn(),
        },
        vehicle: {
            findUnique: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            upsert: jest.fn(),
        },
        setting: {
            upsert: jest.fn(),
        },
        organizations: {
            findFirst: jest.fn(),
            create: jest.fn(),
        },
    },
}));

import { prisma } from '../../lib/prisma';
const mockPrisma = prisma as any;

import { signUserToken, verifyUserToken } from '../../lib/serverAuth';
import { resetRateLimitsForTest } from '../../lib/registrationSecurity';
import { corporateService } from '../../lib/corporateService';
import authRegisterHandler from '../../pages/api/auth/register';
import sendOtpHandler from '../../pages/api/auth/send-otp';
import verifyOtpHandler from '../../pages/api/auth/verify-otp';
import driverRegisterHandler from '../../pages/api/driver-leads/register';
import completeAppHandler from '../../pages/api/driver-leads/complete-application';
import groupRegisterHandler from '../../pages/api/driver-leads/group-register';
import orgRegisterHandler from '../../pages/api/organizations/register';
import corporateRegisterHandler from '../../pages/api/corporate/register';
import corporateInviteHandler from '../../pages/api/corporate/invite/[token]';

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

function createMockReq(overrides: Partial<any> = {}) {
    return {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.42' },
        query: {},
        body: {},
        socket: { remoteAddress: '198.51.100.42' },
        ...overrides,
    };
}

beforeEach(() => {
    jest.clearAllMocks();
    resetRateLimitsForTest();
});

describe('1. Passenger & Mobile Registration Hardening (/api/auth/register)', () => {
    it('rejects weak passwords and disallowed ADMIN self-registration roles', async () => {
        const weakRes = createMockRes();
        await authRegisterHandler(
            createMockReq({
                body: { phone: '+254712345678', email: 'pax@example.com', password: '123', role: 'PASSENGER' },
            }),
            weakRes
        );
        expect(weakRes.statusCode).toBe(400);

        const adminRoleRes = createMockRes();
        await authRegisterHandler(
            createMockReq({
                body: { phone: '+254712345678', email: 'pax@example.com', password: 'Strong#Pass99', role: 'ADMIN' },
            }),
            adminRoleRes
        );
        expect(adminRoleRes.statusCode).toBe(400);
    });

    it('issues a cryptographically signed JWT and restricts CORS instead of wildcard *', async () => {
        mockPrisma.user.findFirst.mockResolvedValue(null);
        mockPrisma.user.create.mockResolvedValue({
            id: 'usr-pax-01',
            email: 'pax@example.com',
            phone: '+254712345678',
            fullName: 'Amina Wanjiku',
            role: 'PASSENGER',
            driverProfile: null,
        });

        const res = createMockRes();
        await authRegisterHandler(
            createMockReq({
                headers: { origin: 'https://evil.example', 'x-forwarded-for': '198.51.100.43' },
                body: {
                    firstName: 'Amina',
                    lastName: 'Wanjiku',
                    email: 'pax@example.com',
                    phone: '0712345678',
                    password: 'Strong#Pass99',
                    role: 'PASSENGER',
                },
            }),
            res
        );

        expect(res.statusCode).toBe(201);
        expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
        expect(res.body.token).not.toMatch(/^cabi-session-/);
        const verified = verifyUserToken(res.body.token);
        expect(verified).not.toBeNull();
        expect(verified?.sub).toBe('usr-pax-01');
        expect(verified?.role).toBe('PASSENGER');
    });
});

describe('2. Driver Registration & Application Hardening', () => {
    it('prevents account takeover by returning 409 when email already exists (never upserts)', async () => {
        mockPrisma.user.findFirst.mockResolvedValue({
            id: 'admin-01',
            email: 'ceo@cabi.africa',
            phone: '+254700000001',
        });

        const res = createMockRes();
        await driverRegisterHandler(
            createMockReq({
                body: {
                    firstName: 'Attacker',
                    lastName: 'User',
                    email: 'ceo@cabi.africa',
                    phone: '+254799999999',
                    password: 'Strong#Pass99',
                    agreeToTerms: true,
                },
            }),
            res
        );

        expect(res.statusCode).toBe(409);
        expect(mockPrisma.user.upsert).not.toHaveBeenCalled();
        expect(mockPrisma.user.create).not.toHaveBeenCalled();
    });

    it('requires authentication on /api/driver-leads/complete-application and blocks cross-user IDOR', async () => {
        const unauthRes = createMockRes();
        await completeAppHandler(
            createMockReq({ body: { userId: 'victim-driver-1', licensePlate: 'KDA123A' } }),
            unauthRes
        );
        expect(unauthRes.statusCode).toBe(401);

        const driverToken = signUserToken({ sub: 'driver-a', email: 'a@cabi.africa', role: 'DRIVER' });
        const idorRes = createMockRes();
        await completeAppHandler(
            createMockReq({
                headers: { authorization: `Bearer ${driverToken}`, 'x-forwarded-for': '198.51.100.44' },
                body: { userId: 'driver-b', licensePlate: 'KDA123A' },
            }),
            idorRes
        );
        expect(idorRes.statusCode).toBe(403);
    });

    it('blocks vehicle plate hijacking and unsafe document URLs on complete-application', async () => {
        const driverToken = signUserToken({ sub: 'driver-a', email: 'a@cabi.africa', role: 'DRIVER' });

        // Unsafe javascript: URL rejected
        const xssRes = createMockRes();
        await completeAppHandler(
            createMockReq({
                headers: { authorization: `Bearer ${driverToken}`, 'x-forwarded-for': '198.51.100.45' },
                body: { nationalIdUrl: 'javascript:alert(1)' },
            }),
            xssRes
        );
        expect(xssRes.statusCode).toBe(400);

        // Vehicle owned by another driverProfile rejected with 409
        mockPrisma.user.findUnique.mockResolvedValue({
            id: 'driver-a',
            email: 'a@cabi.africa',
            phone: '+254711111111',
            role: 'DRIVER',
            status: 'PENDING',
            driverProfile: { id: 'dp-a' },
        });
        mockPrisma.vehicle.findUnique.mockResolvedValue({
            id: 'veh-1',
            plateNumber: 'KDA123A',
            driverProfileId: 'dp-other-driver',
        });

        const hijackRes = createMockRes();
        await completeAppHandler(
            createMockReq({
                headers: { authorization: `Bearer ${driverToken}`, 'x-forwarded-for': '198.51.100.46' },
                body: {
                    licensePlate: 'KDA123A',
                    vehicleYear: 2021,
                    nationalIdUrl: 'https://cdn.cabi.africa/docs/id.png',
                },
            }),
            hijackRes
        );
        expect(hijackRes.statusCode).toBe(409);
        expect(mockPrisma.vehicle.upsert).not.toHaveBeenCalled();
    });
});

describe('3. Driver Groups & Organizations Registration Hardening', () => {
    it('caps driver group size at 50 and rejects duplicate drivers in batch', async () => {
        const oversizedDrivers = Array.from({ length: 51 }, (_, i) => ({
            firstName: 'Driver',
            lastName: `Num${i}`,
            email: `d${i}@sacco.co.ke`,
            phone: `+25470000${String(i).padStart(4, '0')}`,
            vehicleType: 'car',
        }));

        const overRes = createMockRes();
        await groupRegisterHandler(
            createMockReq({
                body: {
                    organizationName: 'Nairobi Metro SACCO',
                    contactPerson: 'Jane Mwangi',
                    contactEmail: 'admin@nairobi-sacco.co.ke',
                    contactPhone: '+254712345678',
                    organizationType: 'sacco',
                    drivers: oversizedDrivers,
                    recaptchaToken: 'valid_test_token_1234567890',
                },
            }),
            overRes
        );
        expect(overRes.statusCode).toBe(400);

        const dupRes = createMockRes();
        await groupRegisterHandler(
            createMockReq({
                body: {
                    organizationName: 'Nairobi Metro SACCO',
                    contactPerson: 'Jane Mwangi',
                    contactEmail: 'admin@nairobi-sacco.co.ke',
                    contactPhone: '+254712345678',
                    organizationType: 'sacco',
                    drivers: [
                        { firstName: 'A', lastName: 'B', email: 'same@sacco.co.ke', phone: '+254711111111', vehicleType: 'car' },
                        { firstName: 'C', lastName: 'D', email: 'same@sacco.co.ke', phone: '+254722222222', vehicleType: 'car' },
                    ],
                    recaptchaToken: 'valid_test_token_1234567890',
                },
            }),
            dupRes
        );
        expect(dupRes.statusCode).toBe(400);
    });

    it('rejects javascript: URLs and creates organization subgroups as UNVERIFIED', async () => {
        const xssRes = createMockRes();
        await orgRegisterHandler(
            createMockReq({
                body: {
                    orgName: 'Safe Fleet Org',
                    email: 'ops@safefleet.co.ke',
                    regNumber: 'REG-2026-001',
                    website: 'javascript:alert(document.domain)',
                    members: [{ name: 'Founder', contact: '+254712345678', position: 'Director' }],
                },
            }),
            xssRes
        );
        expect(xssRes.statusCode).toBe(400);

        mockPrisma.organizations.findFirst.mockResolvedValue(null);
        mockPrisma.organizations.create.mockResolvedValue({ id: 'org-01', name: 'Safe Fleet Org' });

        const okRes = createMockRes();
        await orgRegisterHandler(
            createMockReq({
                body: {
                    orgName: 'Safe Fleet Org',
                    email: 'ops@safefleet.co.ke',
                    regNumber: 'REG-2026-001',
                    website: 'https://safefleet.co.ke',
                    primaryColor: '#F59E0B',
                    members: [{ name: 'Founder', contact: '+254712345678', position: 'Director' }],
                    subgroups: [{ name: 'Westlands Chapter', features: ['sos'] }],
                },
            }),
            okRes
        );
        expect(okRes.statusCode).toBe(201);
        const createArg = mockPrisma.organizations.create.mock.calls[0][0];
        expect(createArg.data.status).toBe('UNVERIFIED');
        expect(createArg.data.other_organizations.create[0].status).toBe('UNVERIFIED');
    });
});

describe('4. Corporate Registration & Invites Hardening', () => {
    it('enforces strong password, hashes it securely, and returns signed JWT on /api/corporate/register', async () => {
        const weakRes = createMockRes();
        await corporateRegisterHandler(
            createMockReq({
                body: {
                    companyName: 'Savannah Holdings Ltd',
                    businessEmail: 'hq@savannah-holdings.co.ke',
                    phone: '+254722112233',
                    regNumber: 'CPR/2026/1001',
                    adminName: 'Grace Njeri',
                    password: 'weak',
                },
            }),
            weakRes
        );
        expect(weakRes.statusCode).toBe(400);

        const okRes = createMockRes();
        await corporateRegisterHandler(
            createMockReq({
                body: {
                    companyName: 'Savannah Holdings Ltd',
                    businessEmail: 'hq@savannah-holdings.co.ke',
                    phone: '+254722112233',
                    regNumber: 'CPR/2026/1001',
                    kraPin: 'P051982341Z',
                    adminName: 'Grace Njeri',
                    password: 'Corp#Secure2026!',
                },
            }),
            okRes
        );

        expect(okRes.statusCode).toBe(201);
        expect(okRes.body.token).not.toMatch(/^cabi-corp-token-/);
        const decoded = verifyUserToken(okRes.body.token);
        expect(decoded).not.toBeNull();
        expect(decoded?.email).toBe('hq@savannah-holdings.co.ke');
        expect(corporateService.getAdminPasswordHash(okRes.body.account.id)).toMatch(/^\$2[aby]\$/);
    });

    it('masks phone on GET invite, blocks unauthenticated POST, and enforces email match', async () => {
        const { invite } = corporateService.inviteMember({
            corporateAccountId: 'corp-nexus-tech-01',
            fullName: 'Mercy Wambui',
            email: 'mercy.wambui@nexusafrica.io',
            phone: '+254722987654',
            role: 'EMPLOYEE',
            department: 'Finance',
            invitedBy: 'David Kiprono',
        });

        // GET masks phone number
        const getRes = createMockRes();
        await corporateInviteHandler(
            createMockReq({ method: 'GET', query: { token: invite.token } }),
            getRes
        );
        expect(getRes.statusCode).toBe(200);
        expect(getRes.body.data.phone).toBe('+2547****54');

        // Unauthenticated POST rejected with 401
        const unauthRes = createMockRes();
        await corporateInviteHandler(
            createMockReq({ method: 'POST', query: { token: invite.token }, body: { userId: 'attacker' } }),
            unauthRes
        );
        expect(unauthRes.statusCode).toBe(401);

        // Wrong user email rejected with 403
        const wrongUserToken = signUserToken({ sub: 'u-other', email: 'other@evil.com', role: 'PASSENGER' });
        const wrongEmailRes = createMockRes();
        await corporateInviteHandler(
            createMockReq({
                method: 'POST',
                headers: { authorization: `Bearer ${wrongUserToken}`, 'x-forwarded-for': '198.51.100.50' },
                query: { token: invite.token },
            }),
            wrongEmailRes
        );
        expect(wrongEmailRes.statusCode).toBe(403);

        // Matching authenticated user succeeds
        const validUserToken = signUserToken({ sub: 'u-mercy', email: 'mercy.wambui@nexusafrica.io', role: 'PASSENGER' });
        const acceptRes = createMockRes();
        await corporateInviteHandler(
            createMockReq({
                method: 'POST',
                headers: { authorization: `Bearer ${validUserToken}`, 'x-forwarded-for': '198.51.100.51' },
                query: { token: invite.token },
            }),
            acceptRes
        );
        expect(acceptRes.statusCode).toBe(200);
        expect(acceptRes.body.data.userId).toBe('u-mercy');
        expect(acceptRes.body.data.status).toBe('ACTIVE');
    });
});

describe('5. OTP & Social Handle Validation Hardening', () => {
    it('rejects malformed email/phone on /api/auth/send-otp and never leaks Prisma internals on DB outage', async () => {
        const badRes = createMockRes();
        await sendOtpHandler(
            createMockReq({ body: { email: 'not-an-email', phone: 'badphone' } }),
            badRes
        );
        expect(badRes.statusCode).toBe(400);

        const prevEnv = process.env.NODE_ENV;
        (process.env as any).NODE_ENV = 'production';
        mockPrisma.setting.upsert.mockRejectedValueOnce(new Error('FATAL: tenant postgres.secret-host not found'));
        try {
            const dbFailRes = createMockRes();
            await sendOtpHandler(
                createMockReq({
                    headers: { 'x-forwarded-for': '198.51.100.77' },
                    body: { email: 'valid@example.com', phone: '+254712345678' },
                }),
                dbFailRes
            );
            expect(dbFailRes.statusCode).toBe(503);
            expect(JSON.stringify(dbFailRes.body)).not.toContain('postgres');
            expect(JSON.stringify(dbFailRes.body)).not.toContain('prisma');
        } finally {
            (process.env as any).NODE_ENV = prevEnv;
        }
    });

    it('enforces 6-digit numeric format on /api/auth/verify-otp', async () => {
        const res = createMockRes();
        await verifyOtpHandler(
            createMockReq({ body: { identifier: '+254712345678', code: 'abc' } }),
            res
        );
        expect(res.statusCode).toBe(400);
    });

    it('normalizes safe @handles on /api/organizations/register while still blocking javascript: URLs', async () => {
        mockPrisma.organizations.findFirst.mockResolvedValue(null);
        mockPrisma.organizations.create.mockResolvedValue({ id: 'org-02', name: 'Handle Org' });

        const okRes = createMockRes();
        await orgRegisterHandler(
            createMockReq({
                headers: { 'x-forwarded-for': '198.51.100.88' },
                body: {
                    orgName: 'Handle Org',
                    email: 'ops@handleorg.co.ke',
                    regNumber: 'REG-2026-002',
                    website: 'https://handleorg.co.ke',
                    twitter: '@handleorg',
                    instagram: '@handleorg_ke',
                    members: [{ name: 'Founder', contact: '+254712345678', position: 'Chair' }],
                },
            }),
            okRes
        );
        expect(okRes.statusCode).toBe(201);
        const createArg = mockPrisma.organizations.create.mock.calls[0][0];
        expect(createArg.data.twitter).toBe('https://x.com/handleorg');
        expect(createArg.data.instagram).toBe('https://instagram.com/handleorg_ke');
    });
});
