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
            findFirst: jest.fn(),
            findMany: jest.fn(),
            findUnique: jest.fn(),
            update: jest.fn(),
            updateMany: jest.fn(),
        },
        driver_groups: {
            create: jest.fn(),
        },
        vehicle: {
            findFirst: jest.fn(),
            findUnique: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            upsert: jest.fn(),
        },
        setting: {
            upsert: jest.fn(),
            findUnique: jest.fn(),
            delete: jest.fn(),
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
import { resetDriverGroupMemoryForTest } from '../../lib/driverGroupInviteService';
import { corporateService } from '../../lib/corporateService';
import authRegisterHandler from '../../pages/api/auth/register';
import sendOtpHandler from '../../pages/api/auth/send-otp';
import verifyOtpHandler from '../../pages/api/auth/verify-otp';
import forgotPasswordHandler from '../../pages/api/auth/forgot-password';
import resetPasswordHandler from '../../pages/api/auth/reset-password';
import vehicleRegisterHandler from '../../pages/api/vehicles/register';
import vehicleCheckHandler from '../../pages/api/vehicles/check';
import vehicleDetailHandler from '../../pages/api/vehicles/[id]';
import vehicleClaimsHandler from '../../pages/api/vehicles/[id]/claims';
import documentDownloadHandler from '../../pages/api/documents/[category]/[filename]';
import uploadDocumentHandler from '../../pages/api/driver-leads/upload-document';
import { verifyMagicBytes, resolveStoredDocumentPath } from '../../lib/documentStorage';
import fs from 'fs';
import os from 'os';
import path from 'path';
import myMembershipHandler from '../../pages/api/driver-groups/my-membership';
import dispatchSlugHandler from '../../pages/api/dispatch/[...slug]';
import driverRegisterHandler from '../../pages/api/driver-leads/register';
import completeAppHandler from '../../pages/api/driver-leads/complete-application';
import groupRegisterHandler from '../../pages/api/driver-leads/group-register';
import searchDriversHandler from '../../pages/api/driver-leads/search-drivers';
import driverGroupInviteHandler from '../../pages/api/driver-groups/invitations/[token]';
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
    resetDriverGroupMemoryForTest();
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
    const groupAuthHeader = () => ({
        authorization: `Bearer ${signUserToken({ sub: 'usr-group-org-1', role: 'DRIVER' })}`,
    });

    it('rejects unauthenticated driver-group search & registration (401) and caps invite batch at 50', async () => {
        const unauthGroupRes = createMockRes();
        await groupRegisterHandler(createMockReq({ body: { organizationName: 'Unauth' } }), unauthGroupRes);
        expect(unauthGroupRes.statusCode).toBe(401);

        const unauthSearchRes = createMockRes();
        await searchDriversHandler(createMockReq({ method: 'GET', query: { q: 'Samuel' } }), unauthSearchRes);
        expect(unauthSearchRes.statusCode).toBe(401);

        const oversizedIds = Array.from({ length: 51 }, (_, i) => `drv-prof-${i}`);

        const overRes = createMockRes();
        await groupRegisterHandler(
            createMockReq({
                headers: groupAuthHeader(),
                body: {
                    organizationName: 'Nairobi Metro SACCO',
                    contactPerson: 'Jane Mwangi',
                    contactEmail: 'admin@nairobi-sacco.co.ke',
                    contactPhone: '+254712345678',
                    organizationType: 'sacco',
                    driverProfileIds: oversizedIds,
                },
            }),
            overRes
        );
        expect(overRes.statusCode).toBe(400);

        const dupRes = createMockRes();
        await groupRegisterHandler(
            createMockReq({
                headers: groupAuthHeader(),
                body: {
                    organizationName: 'Nairobi Metro SACCO',
                    contactPerson: 'Jane Mwangi',
                    contactEmail: 'admin@nairobi-sacco.co.ke',
                    contactPhone: '+254712345678',
                    organizationType: 'sacco',
                    driverProfileIds: ['drv-prof-101', 'drv-prof-101'],
                },
            }),
            dupRes
        );
        expect(dupRes.statusCode).toBe(400);
    });

    it('masks PII on driver search, blocks inviting drivers already in a group (409), and enforces driver acceptance + single-group exclusivity', async () => {
        // 1. Search rejects short queries (< 2 chars)
        const shortRes = createMockRes();
        await searchDriversHandler(createMockReq({ method: 'GET', headers: groupAuthHeader(), query: { q: 'a' } }), shortRes);
        expect(shortRes.statusCode).toBe(400);

        // 2. Search returns masked PII and alreadyInGroup flag
        mockPrisma.driverProfile.findMany.mockResolvedValueOnce([
            {
                id: 'drv-prof-101',
                userId: 'usr-drv-101',
                licenseNumber: 'DL-KE-884101',
                driverGroupId: null,
                driver_groups: null,
                user: { id: 'usr-drv-101', fullName: 'Samuel Kamau', email: 'samuel@cabi.africa', phone: '+254712111222' },
            },
            {
                id: 'drv-prof-103',
                userId: 'usr-drv-103',
                licenseNumber: 'DL-KE-884103',
                driverGroupId: 'grp-existing-1',
                driver_groups: { id: 'grp-existing-1', name: 'Westlands Fleet' },
                user: { id: 'usr-drv-103', fullName: 'Peter Otieno', email: 'peter@cabi.africa', phone: '+254733555666' },
            },
        ]);

        const searchRes = createMockRes();
        await searchDriversHandler(createMockReq({ method: 'GET', headers: groupAuthHeader(), query: { q: 'drv-prof' } }), searchRes);
        expect(searchRes.statusCode).toBe(200);
        expect(searchRes.body.drivers[0].maskedPhone).toBe('+2547****22');
        expect(searchRes.body.drivers[0].alreadyInGroup).toBe(false);
        expect(searchRes.body.drivers[1].alreadyInGroup).toBe(true);

        // 3. Inviting a driver already in a group is rejected with 409 Conflict
        mockPrisma.driverProfile.findUnique.mockResolvedValueOnce({
            id: 'drv-prof-103',
            userId: 'usr-drv-103',
            licenseNumber: 'DL-KE-884103',
            driverGroupId: 'grp-existing-1',
            driver_groups: { name: 'Westlands Fleet' },
            user: { id: 'usr-drv-103', fullName: 'Peter Otieno', email: 'peter@cabi.africa', phone: '+254733555666' },
        });
        const conflictInviteRes = createMockRes();
        await groupRegisterHandler(
            createMockReq({
                headers: { 'x-forwarded-for': '198.51.100.61', ...groupAuthHeader() },
                body: {
                    organizationName: 'Kilimani Wealth Group',
                    contactPerson: 'Mary Njeri',
                    contactEmail: 'mary@kilimani.co.ke',
                    contactPhone: '+254722111222',
                    organizationType: 'wealth_group',
                    driverProfileIds: ['drv-prof-103'],
                },
            }),
            conflictInviteRes
        );
        expect(conflictInviteRes.statusCode).toBe(409);

        // 4. Inviting an eligible driver creates PENDING invite (does NOT write driverGroupId yet)
        mockPrisma.driverProfile.findUnique.mockResolvedValueOnce({
            id: 'drv-prof-101',
            userId: 'usr-drv-101',
            licenseNumber: 'DL-KE-884101',
            driverGroupId: null,
            driver_groups: null,
            user: { id: 'usr-drv-101', fullName: 'Samuel Kamau', email: 'samuel@cabi.africa', phone: '+254712111222' },
        });
        mockPrisma.driver_groups.create.mockResolvedValueOnce({ id: 'grp-new-1', name: 'Kilimani Wealth Group' });
        let storedInviteJson = '';
        mockPrisma.setting.upsert.mockImplementation(async (args: any) => {
            storedInviteJson = args.create.value;
            return { key: args.where.key, value: storedInviteJson };
        });

        const inviteRes = createMockRes();
        await groupRegisterHandler(
            createMockReq({
                headers: { 'x-forwarded-for': '198.51.100.62', ...groupAuthHeader() },
                body: {
                    organizationName: 'Kilimani Wealth Group',
                    contactPerson: 'Mary Njeri',
                    contactEmail: 'mary@kilimani.co.ke',
                    contactPhone: '+254722111222',
                    organizationType: 'wealth_group',
                    driverProfileIds: ['drv-prof-101'],
                },
            }),
            inviteRes
        );
        expect(inviteRes.statusCode).toBe(201);
        expect(inviteRes.body.invitations[0].status).toBe('PENDING');
        expect(mockPrisma.driverProfile.updateMany).not.toHaveBeenCalled();

        const inviteToken = inviteRes.body.invitations[0].inviteUrl.split('/').pop();
        mockPrisma.setting.findUnique.mockImplementation(async () => ({ value: storedInviteJson }));

        // 5. Unauthenticated acceptance blocked (401)
        const unauthAcceptRes = createMockRes();
        await driverGroupInviteHandler(
            createMockReq({ method: 'POST', query: { token: inviteToken }, body: { action: 'accept' } }),
            unauthAcceptRes
        );
        expect(unauthAcceptRes.statusCode).toBe(401);

        // 6. Different driver cannot accept another driver's invite (403)
        const otherDriverJwt = signUserToken({ sub: 'usr-drv-999', email: 'other@cabi.africa', role: 'DRIVER' });
        const wrongDriverRes = createMockRes();
        await driverGroupInviteHandler(
            createMockReq({
                method: 'POST',
                headers: { authorization: `Bearer ${otherDriverJwt}`, 'x-forwarded-for': '198.51.100.63' },
                query: { token: inviteToken },
                body: { action: 'accept' },
            }),
            wrongDriverRes
        );
        expect(wrongDriverRes.statusCode).toBe(403);

        // 7. If driver already joined another group concurrently (updateMany count === 0), return 409
        const samuelJwt = signUserToken({ sub: 'usr-drv-101', email: 'samuel@cabi.africa', role: 'DRIVER' });
        mockPrisma.driverProfile.updateMany.mockResolvedValueOnce({ count: 0 });
        const raceConflictRes = createMockRes();
        await driverGroupInviteHandler(
            createMockReq({
                method: 'POST',
                headers: { authorization: `Bearer ${samuelJwt}`, 'x-forwarded-for': '198.51.100.64' },
                query: { token: inviteToken },
                body: { action: 'accept' },
            }),
            raceConflictRes
        );
        expect(raceConflictRes.statusCode).toBe(409);

        // 8. Eligible driver accepts successfully (200)
        mockPrisma.driverProfile.updateMany.mockResolvedValueOnce({ count: 1 });
        const acceptedRes = createMockRes();
        await driverGroupInviteHandler(
            createMockReq({
                method: 'POST',
                headers: { authorization: `Bearer ${samuelJwt}`, 'x-forwarded-for': '198.51.100.65' },
                query: { token: inviteToken },
                body: { action: 'accept' },
            }),
            acceptedRes
        );
        expect(acceptedRes.statusCode).toBe(200);
        expect(acceptedRes.body.data.status).toBe('ACCEPTED');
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

describe('6. Auth Reset, Vehicle Upload, Group Membership & Dispatch IDOR Hardening', () => {
    it('prevents Host/Origin poisoning and account enumeration on /api/auth/forgot-password', async () => {
        mockPrisma.user.findFirst.mockResolvedValueOnce(null);
        const missingRes = createMockRes();
        await forgotPasswordHandler(
            createMockReq({
                headers: { origin: 'https://evil-phishing.example', 'x-forwarded-for': '198.51.100.91' },
                body: { identifier: 'nobody@example.com' },
            }),
            missingRes
        );

        mockPrisma.user.findFirst.mockResolvedValueOnce({
            id: 'usr-01',
            email: 'real@example.com',
            phone: '+254712345678',
        });
        mockPrisma.setting.upsert.mockResolvedValueOnce({});
        const foundRes = createMockRes();
        await forgotPasswordHandler(
            createMockReq({
                headers: { origin: 'https://evil-phishing.example', 'x-forwarded-for': '198.51.100.92' },
                body: { identifier: 'real@example.com' },
            }),
            foundRes
        );

        expect(missingRes.statusCode).toBe(200);
        expect(foundRes.statusCode).toBe(200);
        // Identical generic message prevents account enumeration
        expect(foundRes.body.message).toBe(missingRes.body.message);
        // Reset link NEVER uses untrusted Origin header
        expect(foundRes.body.devResetUrl).not.toContain('evil-phishing.example');
    });

    it('enforces strong password policy on /api/auth/reset-password and blocks unauthenticated /api/vehicles/register', async () => {
        const weakReset = createMockRes();
        await resetPasswordHandler(
            createMockReq({ body: { token: 'fake', password: 'password123' } }),
            weakReset
        );
        expect(weakReset.statusCode).toBe(400);

        const unauthVehicle = createMockRes();
        await vehicleRegisterHandler(createMockReq({ method: 'POST' }), unauthVehicle);
        expect(unauthVehicle.statusCode).toBe(401);
    });

    it('requires auth on /api/driver-groups/my-membership and blocks cross-driver IDOR on /api/dispatch', async () => {
        const unauthMember = createMockRes();
        await myMembershipHandler(createMockReq({ method: 'GET' }), unauthMember);
        expect(unauthMember.statusCode).toBe(401);

        const unauthDispatch = createMockRes();
        await dispatchSlugHandler(
            createMockReq({ method: 'POST', query: { slug: ['drivers', 'drv-1', 'toggle-status'] }, body: { isOnline: false } }),
            unauthDispatch
        );
        expect(unauthDispatch.statusCode).toBe(401);

        const driverAToken = signUserToken({ sub: 'usr-a', role: 'DRIVER' });
        mockPrisma.driverProfile.findFirst.mockResolvedValueOnce({ id: 'drv-b', userId: 'usr-b' });
        const idorDispatch = createMockRes();
        await dispatchSlugHandler(
            createMockReq({
                method: 'POST',
                headers: { authorization: `Bearer ${driverAToken}`, 'x-forwarded-for': '198.51.100.95' },
                query: { slug: ['drivers', 'drv-b', 'toggle-status'] },
                body: { isOnline: false },
            }),
            idorDispatch
        );
        expect(idorDispatch.statusCode).toBe(403);
    });

    it('blocks unauthenticated /api/driver-leads/upload-document and avoids empty OR match in /api/vehicles/check', async () => {
        const unauthUpload = createMockRes();
        await uploadDocumentHandler(createMockReq({ method: 'POST' }), unauthUpload);
        expect(unauthUpload.statusCode).toBe(401);

        // /api/vehicles/check with plateNumber only must NOT pass empty {} into Prisma OR
        mockPrisma.vehicle.findFirst.mockResolvedValueOnce(null);
        const checkRes = createMockRes();
        await vehicleCheckHandler(
            createMockReq({
                method: 'GET',
                headers: { 'x-forwarded-for': '198.51.100.96' },
                query: { plateNumber: 'kzz 999z' },
            }),
            checkRes
        );
        expect(checkRes.statusCode).toBe(200);
        expect(checkRes.body.exists).toBe(false);
        const whereArg = mockPrisma.vehicle.findFirst.mock.calls[0][0].where;
        expect(whereArg.OR).toHaveLength(1);
        expect(whereArg.OR[0]).toEqual({ plateNumber: { equals: 'KZZ 999Z', mode: 'insensitive' } });

        // Ensure select projection never leaks logbookNumber
        const selectArg = mockPrisma.vehicle.findFirst.mock.calls[0][0].select;
        expect(selectArg.logbookNumber).toBeUndefined();
    });

    it('enforces magic-byte verification, path traversal safety, and authenticated access on documents, vehicle details, and claims', async () => {
        const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cabi-magic-'));
        const validPng = path.join(tmpDir, 'real.png');
        const spoofedPng = path.join(tmpDir, 'spoof.png');
        const validPdf = path.join(tmpDir, 'doc.pdf');

        try {
            await fs.promises.writeFile(
                validPng,
                Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
            );
            await fs.promises.writeFile(spoofedPng, Buffer.from('<script>alert("xss")</script>', 'utf8'));
            await fs.promises.writeFile(validPdf, Buffer.from('%PDF-1.4\n%fake-pdf', 'utf8'));

            expect((await verifyMagicBytes(validPng, 'image/png')).valid).toBe(true);
            expect((await verifyMagicBytes(validPdf, 'application/pdf')).valid).toBe(true);

            const spoofCheck = await verifyMagicBytes(spoofedPng, 'image/png');
            expect(spoofCheck.valid).toBe(false);
            expect(spoofCheck.reason).toBe('INVALID_FILE_SIGNATURE');

            const svgCheck = await verifyMagicBytes(spoofedPng, 'image/svg+xml');
            expect(svgCheck.valid).toBe(false);
            expect(svgCheck.reason).toBe('UNSUPPORTED_MIME');
        } finally {
            await fs.promises.rm(tmpDir, { recursive: true, force: true });
        }

        // Path traversal & invalid category blocked
        expect(resolveStoredDocumentPath('vehicles', '../etc/passwd')).toBeNull();
        expect(resolveStoredDocumentPath('public', 'usr1_logbook_123.png')).toBeNull();
        const resolved = resolveStoredDocumentPath('vehicles', 'usr1_logbook_123456.png');
        expect(resolved).not.toBeNull();
        expect(resolved?.ownerPrefix).toBe('usr1');

        // Unauthenticated document download blocked (401)
        const unauthDoc = createMockRes();
        await documentDownloadHandler(
            createMockReq({ method: 'GET', query: { category: 'vehicles', filename: 'usr1_logbook_123456.png' } }),
            unauthDoc
        );
        expect(unauthDoc.statusCode).toBe(401);

        // Cross-user document download blocked (403)
        const otherToken = signUserToken({ sub: 'usr2', role: 'DRIVER' });
        const crossUserDoc = createMockRes();
        await documentDownloadHandler(
            createMockReq({
                method: 'GET',
                headers: { authorization: `Bearer ${otherToken}`, 'x-forwarded-for': '198.51.100.97' },
                query: { category: 'vehicles', filename: 'usr1_logbook_123456.png' },
            }),
            crossUserDoc
        );
        expect(crossUserDoc.statusCode).toBe(403);

        // Unauthenticated /api/vehicles/[id] and /api/vehicles/[id]/claims blocked (401)
        const unauthVehDetail = createMockRes();
        await vehicleDetailHandler(createMockReq({ method: 'GET', query: { id: 'veh-1' } }), unauthVehDetail);
        expect(unauthVehDetail.statusCode).toBe(401);

        const unauthVehPatch = createMockRes();
        await vehicleDetailHandler(createMockReq({ method: 'PATCH', query: { id: 'veh-1' }, body: { isShared: true } }), unauthVehPatch);
        expect(unauthVehPatch.statusCode).toBe(401);

        const unauthClaimPost = createMockRes();
        await vehicleClaimsHandler(createMockReq({ method: 'POST', query: { id: 'veh-1' } }), unauthClaimPost);
        expect(unauthClaimPost.statusCode).toBe(401);

        // Non-owner PATCH /api/vehicles/[id] blocked (403)
        mockPrisma.vehicle.findUnique.mockResolvedValueOnce({
            id: 'veh-1',
            driver_profiles: { userId: 'usr-owner' },
            fleetManager: null,
        });
        const forbiddenPatch = createMockRes();
        await vehicleDetailHandler(
            createMockReq({
                method: 'PATCH',
                headers: { authorization: `Bearer ${otherToken}`, 'x-forwarded-for': '198.51.100.98' },
                query: { id: 'veh-1' },
                body: { isShared: true },
            }),
            forbiddenPatch
        );
        expect(forbiddenPatch.statusCode).toBe(403);
    });
});
