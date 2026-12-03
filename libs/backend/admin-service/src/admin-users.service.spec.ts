import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService Registration & Provisioning Hardening', () => {
    let service: AdminUsersService;
    let prisma: any;
    let notificationService: any;

    beforeEach(() => {
        prisma = {
            user: {
                findUnique: jest.fn(),
                create: jest.fn(),
                update: jest.fn(),
            },
            userRole: {
                findMany: jest.fn().mockResolvedValue([]),
                deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
                createMany: jest.fn().mockResolvedValue({ count: 1 }),
            },
            role: {
                findMany: jest.fn().mockResolvedValue([{ id: 'role-ops', name: 'OPS_ADMIN' }]),
            },
            $transaction: jest.fn(async (cb: any) => cb(prisma)),
        };
        notificationService = {
            sendEmail: jest.fn().mockResolvedValue(undefined),
            sendSms: jest.fn().mockResolvedValue(undefined),
        };
        service = new AdminUsersService(prisma, notificationService);
    });

    it('blocks non-SuperAdmin callers from provisioning a SUPER_ADMIN account', async () => {
        await expect(
            service.create('new.super@cabi.africa', ['SUPER_ADMIN'], '+254712345678', {
                id: 'ops-1',
                email: 'ops@cabi.africa',
                role: 'ADMIN',
                userRoles: [{ role: { name: 'OPS_ADMIN' } }],
            })
        ).rejects.toThrow(ForbiddenException);

        expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('throws ConflictException instead of overwriting an existing user via create()', async () => {
        prisma.user.findUnique.mockResolvedValue({
            id: 'existing-admin-1',
            email: 'existing@cabi.africa',
            isIdentityVerified: true,
        });

        await expect(
            service.create('existing@cabi.africa', ['OPS_ADMIN'], '+254712345678', {
                id: 'super-1',
                role: 'SUPER_ADMIN',
            })
        ).rejects.toThrow(ConflictException);

        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('blocks resendActivation() for already-activated administrators', async () => {
        prisma.user.findUnique.mockResolvedValue({
            id: 'active-admin-1',
            email: 'active@cabi.africa',
            isIdentityVerified: true,
            privacySettings: { onboardingCompleted: true },
            userRoles: [],
        });

        await expect(
            service.resendActivation('active@cabi.africa', { id: 'super-1', role: 'SUPER_ADMIN' })
        ).rejects.toThrow(ConflictException);

        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('omits plaintext tempPassword and verificationPin from response in production mode', async () => {
        const prevEnv = process.env.NODE_ENV;
        (process.env as any).NODE_ENV = 'production';
        try {
            prisma.user.findUnique
                .mockResolvedValueOnce(null) // duplicate check
                .mockResolvedValueOnce({
                    id: 'adm-new-1',
                    email: 'fresh.admin@cabi.africa',
                    userRoles: [{ role: { name: 'OPS_ADMIN' } }],
                    userPermissions: [],
                }) // updateRoles -> findOne
                .mockResolvedValueOnce({
                    id: 'adm-new-1',
                    email: 'fresh.admin@cabi.africa',
                    userRoles: [{ role: { name: 'OPS_ADMIN' } }],
                    userPermissions: [],
                }); // final findOne

            prisma.user.create.mockResolvedValue({
                id: 'adm-new-1',
                email: 'fresh.admin@cabi.africa',
                phone: '+254712345678',
            });

            const result = await service.create('fresh.admin@cabi.africa', ['OPS_ADMIN'], '+254712345678', {
                id: 'super-1',
                role: 'SUPER_ADMIN',
            });

            expect(result.id).toBe('adm-new-1');
            expect(result.tempPassword).toBeUndefined();
            expect(result.verificationPin).toBeUndefined();
            expect(notificationService.sendEmail).toHaveBeenCalledTimes(2);
            expect(notificationService.sendSms).toHaveBeenCalledTimes(1);
        } finally {
            (process.env as any).NODE_ENV = prevEnv;
        }
    });
});
