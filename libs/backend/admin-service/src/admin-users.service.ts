import {
    Injectable,
    NotFoundException,
    ForbiddenException,
    BadRequestException,
    ConflictException,
    Inject,
    forwardRef,
} from '@nestjs/common';
import { PrismaService } from '@cabi/backend/database';
import { NotificationService } from '@cabi/backend/notification-service';
import { DualApprovalService } from './dual-approval.service';
import { globalAuditTelemetry } from '@cabi/backend/common';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { AdminUser, Permission } from './admin.types'; // We'll define these types
import { Permission as PrismaPermission } from '@prisma/client';

@Injectable()
export class AdminUsersService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly notificationService: NotificationService,
        @Inject(forwardRef(() => DualApprovalService))
        private readonly dualApprovalService?: DualApprovalService,
    ) { }

    async findAll(): Promise<AdminUser[]> {
        const users = await this.prisma.user.findMany({
            where: {
                OR: [
                    { role: 'ADMIN' },
                    { userRoles: { some: {} } }
                ]
            },
            include: {
                userRoles: {
                    include: {
                        role: true
                    }
                },
                userPermissions: true
            }
        });

        return users.map(user => ({
            id: user.id,
            email: user.email,
            roles: user.userRoles.map(ur => ur.role.name), // Returning role NAMES as IDs for frontend
            directGrants: user.userPermissions.filter(p => p.isGranted).map(p => p.permission),
            directRevokes: user.userPermissions.filter(p => !p.isGranted).map(p => p.permission),
            suspensionReason: null, // Placeholder or implement if exists
            suspensionDate: null
        }));
    }

    async findOne(id: string): Promise<AdminUser> {
        const user = await this.prisma.user.findUnique({
            where: { id },
            include: {
                userRoles: { include: { role: true } },
                userPermissions: true
            }
        });

        if (!user) throw new NotFoundException(`User with ID ${id} not found`);

        return {
            id: user.id,
            email: user.email,
            roles: user.userRoles.map(ur => ur.role.name),
            directGrants: user.userPermissions.filter(p => p.isGranted).map(p => p.permission),
            directRevokes: user.userPermissions.filter(p => !p.isGranted).map(p => p.permission),
        };
    }

    private escapeHtml(input: string): string {
        return input
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    private isSuperAdminCaller(callerUser?: any): boolean {
        if (!callerUser) return false;
        return (
            callerUser.role?.toUpperCase() === 'SUPER_ADMIN' ||
            (Array.isArray(callerUser.userRoles) &&
                callerUser.userRoles.some((ur: any) => ur.role?.name?.toUpperCase() === 'SUPER_ADMIN'))
        );
    }

    private async dispatchActivationCredentials(
        email: string,
        phone: string | null | undefined,
        tempPassword: string,
        verificationPin: string
    ): Promise<void> {
        const adminPanelUrl =
            process.env.ADMIN_PANEL_URL ||
            (process.env.NODE_ENV === 'production' ? 'https://admin.cabi.africa' : 'http://localhost:3001');
        const safeEmail = this.escapeHtml(email);

        // 1. Send Email 1: Username & Temporary Password
        const email1Html = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 600px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Institutional Administrative Access</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Administrative Credentials (Email 1 of 2)</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">You have been provisioned administrative access on the Cabi Africa Platform. Use these initial credentials for your first sign-in:</p>
    <div style="background: #09090b; padding: 16px; border-radius: 6px; margin: 16px 0; border-left: 4px solid #F59E0B;">
      <p style="margin: 4px 0; color: #94a3b8; font-size: 12px;">USERNAME / EMAIL:</p>
      <p style="margin: 0 0 12px 0; color: #ffffff; font-size: 15px; font-weight: bold;">${safeEmail}</p>
      <p style="margin: 4px 0; color: #94a3b8; font-size: 12px;">TEMPORARY PASSWORD:</p>
      <p style="margin: 0; color: #F59E0B; font-size: 18px; font-weight: bold; font-family: monospace;">${tempPassword}</p>
    </div>
    <p style="color: #ef4444; font-size: 12px; font-weight: 600; margin-bottom: 0;">⚠️ Security Notice: This temporary password expires in 2 hours. Rotation and security setup are mandatory upon sign-in.</p>
  </div>
  <p style="color: #64748b; font-size: 12px; text-align: center;">For security verification, your activation PIN has been sent separately in Email 2.</p>
</div>
`;
        await this.notificationService.sendEmail(
            email,
            'Your Cabi Africa Administrator Credentials',
            email1Html
        );

        // 2. Send Email 2: Security Verification PIN & Activation Link
        const activationLink = `${adminPanelUrl}/login?verify=${verificationPin}&email=${encodeURIComponent(email)}`;
        const email2Html = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 600px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Identity & Security Verification</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Security Verification PIN (Email 2 of 2)</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">To finalize identity verification and configure your security safeguards, use the 6-digit PIN below:</p>
    <div style="text-align: center; background: #09090b; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px dashed #F59E0B;">
      <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #F59E0B; font-family: monospace;">${verificationPin}</span>
    </div>
    <div style="text-align: center; margin: 24px 0;">
      <a href="${activationLink}" style="background: #F59E0B; color: #000000; padding: 12px 28px; border-radius: 6px; font-weight: bold; text-decoration: none; display: inline-block;">Activate Administrator Account</a>
    </div>
    <p style="color: #94a3b8; font-size: 12px; margin-bottom: 0;">This PIN unlocks the mandatory Security Questions, Authenticator MFA (TOTP), and Biometrics enrollment wizard.</p>
  </div>
</div>
`;
        await this.notificationService.sendEmail(
            email,
            'Security Verification PIN & Account Activation',
            email2Html
        );

        // 3. Send SMS: Security Verification PIN & Temp Password
        if (phone) {
            const smsText = `Cabi Africa Admin Account Provisioned. Security PIN: ${verificationPin}. Temp Password: ${tempPassword} (valid 2h). Sign in at: ${adminPanelUrl}/login`;
            await this.notificationService.sendSms(phone, smsText);
        }

        console.log(`[AdminUsersService] 🔐 Dual-channel credentials dispatched to ${email} (SMS to ${phone ? '[MASKED]' : 'N/A'}): TempPass="[REDACTED]", VerificationPIN="[REDACTED]"`);
    }

    // Create Admin User with Dual-Channel (Email + SMS) Dispatch & Temporary Credentials
    async create(
        email: string,
        roleNames: string[],
        phone?: string,
        callerUser?: any
    ): Promise<AdminUser & { tempPassword?: string; verificationPin?: string }> {
        const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            throw new BadRequestException('A valid administrator email address is required.');
        }

        const sanitizedRoles = Array.isArray(roleNames)
            ? roleNames.map((r) => String(r).trim()).filter(Boolean)
            : [];
        if (sanitizedRoles.length === 0) {
            throw new BadRequestException('At least one administrative role must be specified.');
        }

        // Fail-closed privilege escalation check BEFORE creating user
        const isGrantingSuperAdmin = sanitizedRoles.some((r) => r.toUpperCase() === 'SUPER_ADMIN');
        if (isGrantingSuperAdmin && !this.isSuperAdminCaller(callerUser)) {
            throw new ForbiddenException(
                'CRITICAL SECURITY ALERT: Only a verified Super Administrator can provision a SUPER_ADMIN account.'
            );
        }

        // Never overwrite an existing account via create() (prevents admin takeover / verification wipe)
        const existingUser = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existingUser) {
            throw new ConflictException(
                `An account with email ${normalizedEmail} already exists. Use role management or resend-activation for unactivated accounts.`
            );
        }

        const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
        const randomDigits = crypto.randomInt(10, 99);
        const tempPassword = `Cabi#${randomHex}!${randomDigits}`;
        const verificationPin = `${crypto.randomInt(100000, 1000000)}`;
        const hashedPassword = await bcrypt.hash(tempPassword, 12);
        // High-security 2-hour activation window for temporary administrative credentials
        const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
        const suppliedPhone = phone?.trim() || undefined;
        // Store a non-routable unique placeholder if phone is omitted; NEVER SMS random phone numbers
        const resolvedPhone = suppliedPhone || `UNSET-${crypto.randomBytes(6).toString('hex')}`;

        const user = await this.prisma.user.create({
            data: {
                email: normalizedEmail,
                password: hashedPassword,
                fullName: normalizedEmail.split('@')[0],
                phone: resolvedPhone,
                role: 'ADMIN',
                isIdentityVerified: false,
                isEmailVerified: false,
                isPhoneVerified: false,
                forgotEmailOtp: verificationPin,
                forgotEmailOtpExpires: expiresAt,
                phoneOtpCode: suppliedPhone ? verificationPin : null,
                phoneOtpExpires: suppliedPhone ? expiresAt : null,
                privacySettings: {
                    isTemporaryPassword: true,
                    tempPasswordExpiresAt: expiresAt.toISOString(),
                    onboardingCompleted: false,
                    securityQuestions: [],
                },
            },
        });

        // Assign specified roles (passing callerUser so RBAC + audit telemetry are enforced)
        await this.updateRoles(user.id, sanitizedRoles, callerUser);

        await this.dispatchActivationCredentials(normalizedEmail, suppliedPhone, tempPassword, verificationPin);

        const createdUser = await this.findOne(user.id);
        // Never leak plaintext credentials in production HTTP responses
        if (process.env.NODE_ENV === 'production') {
            return createdUser;
        }
        return {
            ...createdUser,
            tempPassword,
            verificationPin,
        };
    }

    // Re-issue activation credentials ONLY for an unactivated or expired administrator
    async resendActivation(email: string, callerUser?: any): Promise<{ success: boolean; message: string }> {
        const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!normalizedEmail) {
            throw new BadRequestException('Administrator email is required.');
        }

        const user = await this.prisma.user.findUnique({
            where: { email: normalizedEmail },
            include: { userRoles: { include: { role: true } } },
        });
        if (!user) throw new NotFoundException(`Admin user with email ${normalizedEmail} not found`);

        const privacy = (user.privacySettings as any) || {};
        if (user.isIdentityVerified || privacy.onboardingCompleted === true) {
            throw new ConflictException(
                'This administrator account is already activated. Use the standard password reset flow instead.'
            );
        }

        const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
        const randomDigits = crypto.randomInt(10, 99);
        const tempPassword = `Cabi#${randomHex}!${randomDigits}`;
        const verificationPin = `${crypto.randomInt(100000, 1000000)}`;
        const hashedPassword = await bcrypt.hash(tempPassword, 12);
        const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);

        await this.prisma.user.update({
            where: { id: user.id },
            data: {
                password: hashedPassword,
                forgotEmailOtp: verificationPin,
                forgotEmailOtpExpires: expiresAt,
                phoneOtpCode: verificationPin,
                phoneOtpExpires: expiresAt,
                privacySettings: {
                    ...privacy,
                    isTemporaryPassword: true,
                    tempPasswordExpiresAt: expiresAt.toISOString(),
                    onboardingCompleted: false,
                    lastResentBy: callerUser?.email || callerUser?.id || 'system',
                },
            },
        });

        await this.dispatchActivationCredentials(normalizedEmail, user.phone, tempPassword, verificationPin);

        return { success: true, message: `Activation credentials re-dispatched to ${normalizedEmail}` };
    }

    async updateRoles(userId: string, roleNames: string[], callerUser?: any) {
        // Prevent Privilege Escalation: Fail-closed if callerUser missing; non-SuperAdmins routed to Dual-Approval Queue
        const isGrantingSuperAdmin = roleNames.some((r) => r.toUpperCase() === 'SUPER_ADMIN');
        if (isGrantingSuperAdmin) {
            if (!callerUser) {
                throw new ForbiddenException(
                    'CRITICAL SECURITY ALERT: Authenticated Super Administrator context is required to assign SUPER_ADMIN.'
                );
            }
            const isCallerSuperAdmin = this.isSuperAdminCaller(callerUser);
            if (!isCallerSuperAdmin) {
                if (this.dualApprovalService) {
                    const approvalReq = await this.dualApprovalService.createRequest(
                        callerUser,
                        'ASSIGN_SUPER_ADMIN',
                        userId,
                        { roleNames },
                        `Assign SUPER_ADMIN role to user ${userId}`
                    );
                    const user = await this.findOne(userId);
                    return {
                        ...user,
                        pendingApproval: true,
                        approvalId: approvalReq.id,
                        message: 'SUPER_ADMIN assignment requires dual-authorization. Submitted to approval queue.',
                    } as any;
                }
                throw new ForbiddenException(
                    'CRITICAL SECURITY ALERT: Only a verified Super Administrator can assign the SUPER_ADMIN role.'
                );
            }
        }

        // 1. Capture existing roles for audit telemetry & resolve new role IDs
        const existingUserRoles = await this.prisma.userRole.findMany({
            where: { userId },
            include: { role: true },
        });
        const roles = await this.prisma.role.findMany({
            where: { name: { in: roleNames } }
        });

        // 2. Sync UserRoles
        // Transactional replace
        await this.prisma.$transaction(async (tx) => {
            // Remove existing
            await tx.userRole.deleteMany({ where: { userId } });

            // Add new
            if (roles.length > 0) {
                await tx.userRole.createMany({
                    data: roles.map(role => ({
                        userId,
                        roleId: role.id,
                        assignedById: null // Changed from 'SYSTEM' to null to avoid FK violation
                    }))
                });
            }
        });

        const updated = await this.findOne(userId);
        globalAuditTelemetry.logRoleChange(
            { userId: callerUser?.id, email: callerUser?.email, role: callerUser?.role },
            userId,
            (updated as any)?.email || userId,
            existingUserRoles.map(ur => ur.role.name),
            roleNames
        ).catch(() => undefined);

        return updated;
    }

    async updatePermissions(userId: string, grants: string[], revokes: string[], assignedById: string, callerUser?: any) {
        // Prevent privilege escalation: non-SuperAdmins cannot grant permissions they do not possess or edit themselves
        if (callerUser && !this.isSuperAdminCaller(callerUser)) {
            if (userId === assignedById) {
                throw new ForbiddenException('Administrators cannot self-modify direct permissions.');
            }
            const callerPerms = new Set<string>(Array.isArray(callerUser.permissions) ? callerUser.permissions : []);
            const unauthorizedGrant = grants.find((p) => !callerPerms.has(p));
            if (unauthorizedGrant) {
                throw new ForbiddenException(`Cannot grant permission '${unauthorizedGrant}' which you do not possess.`);
            }
        }

        // Transactional replace
        await this.prisma.$transaction(async (tx) => {
            // Remove existing
            await tx.userPermission.deleteMany({ where: { userId } });

            const permissionsToCreate = [
                ...grants.map(p => ({ permission: p as PrismaPermission, isGranted: true })),
                ...revokes.map(p => ({ permission: p as PrismaPermission, isGranted: false }))
            ];

            if (permissionsToCreate.length > 0) {
                await tx.userPermission.createMany({
                    data: permissionsToCreate.map(p => ({
                        userId,
                        permission: p.permission,
                        isGranted: p.isGranted,
                        assignedById: assignedById // This comes from controller
                    }))
                });
            }
        });

        const updated = await this.findOne(userId);
        globalAuditTelemetry.logRoleChange(
            { userId: assignedById },
            userId,
            (updated as any)?.email || userId,
            revokes.map(r => `REVOKE:${r}`),
            grants.map(g => `GRANT:${g}`)
        ).catch(() => undefined);

        return updated;
    }
}
