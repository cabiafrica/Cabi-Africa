import { Injectable, InternalServerErrorException, ConflictException, Inject } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { SmsProvider, PaymentProvider, StorageProvider, EmailProvider } from '@cabi/backend/common';
import { RegisterUserDto, UserRole } from './dto/register-user.dto';
import { PrismaService } from '@cabi/backend/database';
import * as bcrypt from 'bcryptjs';
import { LegacyRole, UserRole as PrismaUserRole, UserPermission as PrismaUserPermission, Role as PrismaRole, Prisma } from '@prisma/client';
import { NotFoundException, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import * as crypto from 'crypto';
import * as speakeasy from 'speakeasy';
import * as QRCode from 'qrcode';

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    @Inject('SmsProvider') private readonly smsProvider: SmsProvider,
    @Inject('PaymentProvider') private readonly paymentProvider: PaymentProvider,
    @Inject('StorageProvider') private readonly storageProvider: StorageProvider,
    @Inject('EmailProvider') private readonly emailProvider: EmailProvider,
  ) { }

  private readonly failedAttempts = new Map<string, { attempts: number; lockedUntil?: number; lastAttempt: number }>();

  private checkRateLimit(key: string, maxAttempts = 5, lockDurationMs = 15 * 60 * 1000): void {
    const record = this.failedAttempts.get(key);
    if (!record) return;
    const now = Date.now();
    if (record.lockedUntil && now < record.lockedUntil) {
      const minutesRemaining = Math.max(1, Math.ceil((record.lockedUntil - now) / 60000));
      throw new UnauthorizedException(
        `Too many failed attempts. Account temporarily locked. Please try again in ${minutesRemaining} minute(s).`
      );
    }
    if (!record.lockedUntil && now - record.lastAttempt > lockDurationMs) {
      this.failedAttempts.delete(key);
    }
  }

  private recordFailedAttempt(key: string, maxAttempts = 5, lockDurationMs = 15 * 60 * 1000): void {
    const now = Date.now();
    const record = this.failedAttempts.get(key) || { attempts: 0, lastAttempt: now };
    record.attempts += 1;
    record.lastAttempt = now;
    if (record.attempts >= maxAttempts) {
      record.lockedUntil = now + lockDurationMs;
    }
    this.failedAttempts.set(key, record);
  }

  private resetFailedAttempts(key: string): void {
    this.failedAttempts.delete(key);
  }

  async generateToken(user: any, options?: { identityVerified?: boolean }) {
    const driverProfileId = user.driverProfile?.id || user.driverProfileId || undefined;
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      ...(driverProfileId ? { driverProfileId } : {}),
      permissions: user.permissions || [],
      identityVerified: options?.identityVerified ?? false,
    };
    return this.jwtService.sign(payload);
  }

  async registerPassenger(registerUserDto: RegisterUserDto) {
    const { firstName, lastName, email, phone, password, referrerId, referralCode, profilePhotoUrl, role, licenseNumber, orgName } = registerUserDto;
    const normalizedEmail = (email || '').trim().toLowerCase();
    const rawPhone = (phone || '').trim();
    const normalizedPhone = this.normalizeResetPhone(rawPhone);
    const phoneCandidates = Array.from(new Set([rawPhone, normalizedPhone].filter(Boolean)));

    // Check if user already exists (case-insensitive email + raw/E.164 phone)
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalizedEmail, mode: 'insensitive' } },
          ...phoneCandidates.map((p) => ({ phone: p })),
        ]
      }
    });

    if (existingUser) {
      throw new ConflictException('A user with this email or phone number already exists.');
    }

    // Hash password with cost 12
    const hashedPassword = await bcrypt.hash(password, 12);

    // Map frontend roles to Prisma roles safely (never allow privilege escalation to ADMIN via registration)
    const prismaRole = role === UserRole.DRIVER ? LegacyRole.DRIVER : LegacyRole.PASSENGER;

    // Generate cryptographically secure OTP
    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpExpires = new Date();
    otpExpires.setMinutes(otpExpires.getMinutes() + 10); // 10 minutes expiry

    try {
      const user = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        // Create the base user
        const newUser = await tx.user.create({
          data: {
            email: normalizedEmail,
            phone: normalizedPhone,
            password: hashedPassword,
            fullName: `${firstName} ${lastName}`.trim(),
            role: prismaRole,
            passportPhotoUrl: profilePhotoUrl,
            referralCode: referralCode || `CABI-${Math.random().toString(36).substring(7).toUpperCase()}`,
            referredById: referrerId,
            phoneOtpCode: otpCode,
            phoneOtpExpires: otpExpires,
            forgotEmailOtp: otpCode,
            forgotEmailOtpExpires: otpExpires,
          }
        });

        // Handle role-specific profiles
        if (role === UserRole.DRIVER) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (tx as any).driverProfile.create({
            data: {
              userId: newUser.id,
              licenseNumber: licenseNumber || `DL-${newUser.id.substring(0, 8)}`,
            }
          });
        } else if (role === UserRole.ORGANIZATION) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const org = await (tx as any).organizations.create({
            data: {
              id: crypto.randomUUID(),
              name: orgName || `${firstName}'s Organization`,
              email: email,
              registrationNumber: `REG-${newUser.id.substring(0, 8)}`,
              updatedAt: new Date(),
            }
          });
          await (tx as any).organization_members.create({
            data: {
              id: crypto.randomUUID(),
              organizationId: org.id,
              userId: newUser.id,
              name: `${firstName} ${lastName}`,
              contact: phone,
              position: 'FOUNDER',
            }
          });
        }

        return newUser;
      });

      // Dual-Channel Verification Dispatch (SMS + Email)
      const emailContent = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 540px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Account Verification</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Welcome, ${firstName}!</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">Your 6-digit Cabi Africa verification code is:</p>
    <div style="text-align: center; background: #09090b; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px dashed #F59E0B;">
      <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #F59E0B; font-family: monospace;">${otpCode}</span>
    </div>
    <p style="color: #ef4444; font-size: 12px; font-weight: 600; margin-bottom: 0;">⚠️ This code expires in 10 minutes. Never share this code with anyone.</p>
  </div>
  <p style="color: #64748b; font-size: 12px; text-align: center;">Cabi Africa • Ethical Mobility & Community Wealth Building</p>
</div>
`;

      const smsMessage = `Welcome to Cabi Africa! Your verification code is: ${otpCode}. It expires in 10 minutes.`;

      // Resilient multi-cast dispatch with bounded wait so slow/unreachable SMS or SMTP gateways never hang registration
      const notificationDispatch = Promise.allSettled([
        this.smsProvider.sendSms(user.phone, smsMessage),
        this.emailProvider.sendEmail(user.email, 'Your Cabi Africa Verification Code', emailContent),
      ]).catch((dispatchErr) => {
        console.warn('Registration notification dispatch error:', dispatchErr?.message || dispatchErr);
      });
      await Promise.race([
        notificationDispatch,
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);

      return {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        message: 'Verification code sent to your phone and email.',
      };
    } catch (error) {
      console.error('Error during registration:', error);
      throw new InternalServerErrorException('Failed to register user.');
    }
  }

  private constantTimeEquals(a?: string | null, b?: string | null): boolean {
    if (!a || !b) return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  async verifyOtp(identifier: string, otpCode: string) {
    const cleanIdentifier = (identifier || '').trim();
    const normalizedPhone = this.normalizeResetPhone(cleanIdentifier);
    const phoneCandidates = Array.from(new Set([cleanIdentifier, normalizedPhone].filter((v) => v && v.length >= 9)));
    const rateKey = `verify-otp:${cleanIdentifier.toLowerCase()}`;
    this.checkRateLimit(rateKey);

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: cleanIdentifier.toLowerCase(), mode: 'insensitive' } },
          ...phoneCandidates.map((p) => ({ phone: p })),
        ],
      },
      include: {
        driverProfile: { select: { id: true } },
        userRoles: { include: { role: true } },
        userPermissions: true,
      },
    });

    if (!user) {
      this.recordFailedAttempt(rateKey);
      throw new UnauthorizedException('Invalid verification credentials.');
    }

    // Prevent staff/admin OTP column confusion & onboarding-gate bypass
    const isStaffAccount =
      user.role === LegacyRole.ADMIN ||
      user.role === LegacyRole.DISPATCHER ||
      (user.userRoles || []).some((ur) => ur.isActive && ur.role?.isActive);
    if (isStaffAccount) {
      throw new UnauthorizedException('Staff and administrator accounts must verify via the Admin or Dispatch Portal.');
    }

    const privacy = (user.privacySettings as Record<string, any>) || {};
    if (user.status === 'SUSPENDED' || user.status === 'REJECTED' || privacy.isSuspended === true || privacy.deleted === true) {
      throw new UnauthorizedException('Account is suspended or deactivated.');
    }

    const trimmedCode = (otpCode || '').trim();
    const matchesPhoneOtp = this.constantTimeEquals(user.phoneOtpCode, trimmedCode);
    const matchesEmailOtp = this.constantTimeEquals(user.forgotEmailOtp, trimmedCode);

    if (!matchesPhoneOtp && !matchesEmailOtp) {
      this.recordFailedAttempt(rateKey);
      throw new BadRequestException('Invalid OTP code.');
    }

    const now = new Date();
    const isPhoneExpired = user.phoneOtpExpires ? now > user.phoneOtpExpires : true;
    const isEmailExpired = user.forgotEmailOtpExpires ? now > user.forgotEmailOtpExpires : true;

    if ((matchesPhoneOtp && isPhoneExpired) || (matchesEmailOtp && isEmailExpired && !matchesPhoneOtp)) {
      this.recordFailedAttempt(rateKey);
      throw new BadRequestException('OTP has expired.');
    }

    this.resetFailedAttempts(rateKey);

    // Clear OTP and mark verified without bypassing driver/admin approval or unsuspending accounts
    const nextStatus =
      user.role === LegacyRole.PASSENGER && (user.status === 'PENDING' || user.status === 'PROSPECT')
        ? 'ACTIVE'
        : user.status;
    const nextPhoneVerified = matchesPhoneOtp ? true : user.isPhoneVerified;
    const nextEmailVerified = matchesEmailOtp ? true : user.isEmailVerified;

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        phoneOtpCode: null,
        phoneOtpExpires: null,
        forgotEmailOtp: null,
        forgotEmailOtpExpires: null,
        isPhoneVerified: nextPhoneVerified,
        isEmailVerified: nextEmailVerified,
        status: nextStatus,
      },
    });

    // Generate JWT token
    const driverProfileId = (user as any).driverProfile?.id || undefined;
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      ...(driverProfileId ? { driverProfileId } : {}),
    };
    const token = await this.jwtService.signAsync(payload);

    return {
      isSignedIn: true,
      token,
      accessToken: token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        isEmailVerified: nextEmailVerified,
        isPhoneVerified: nextPhoneVerified,
      },
    };
  }

  async resendRegistrationOtp(rawIdentifier: string) {
    const genericMessage = 'If an unverified account matches those details, a new 6-digit verification code has been sent.';
    const user = await this.findUserByResetIdentifier(rawIdentifier);
    if (!user) {
      return { sent: true, message: genericMessage };
    }

    const privacy = (user.privacySettings as Record<string, any>) || {};
    if (
      user.role === LegacyRole.ADMIN ||
      user.role === LegacyRole.DISPATCHER ||
      user.status === 'SUSPENDED' ||
      user.status === 'REJECTED' ||
      privacy.isSuspended === true ||
      privacy.deleted === true
    ) {
      return { sent: true, message: genericMessage };
    }

    const throttleKey = `resend_reg_otp:${user.id}`;
    const rec = this.failedAttempts.get(throttleKey);
    const now = Date.now();
    if (rec && now - rec.lastAttempt < 15 * 60 * 1000 && rec.attempts >= 3) {
      return { sent: true, message: genericMessage };
    }
    this.failedAttempts.set(throttleKey, {
      attempts: rec && now - rec.lastAttempt < 15 * 60 * 1000 ? rec.attempts + 1 : 1,
      lastAttempt: now,
    });

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpExpires = new Date(now + 10 * 60 * 1000);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        phoneOtpCode: otpCode,
        phoneOtpExpires: otpExpires,
        forgotEmailOtp: otpCode,
        forgotEmailOtpExpires: otpExpires,
      },
    });

    const deliveries: Promise<any>[] = [];
    if (user.email) {
      deliveries.push(
        this.emailProvider.sendEmail(
          user.email,
          'Your New CABI Africa Verification Code',
          `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#131313;color:#f4f2ec;border-radius:10px;border:1px solid rgba(212,175,55,0.35);"><h2 style="color:#D4AF37;margin:0 0 12px;">CABI Africa Verification Code</h2><p style="color:#d0c5af;font-size:14px;">Use the 6-digit code below to verify your account. It expires in 10 minutes.</p><div style="background:#1c1b1b;border:1px solid rgba(212,175,55,0.45);border-radius:8px;padding:16px;text-align:center;margin:18px 0;"><span style="font-size:28px;font-weight:800;letter-spacing:6px;color:#F3D27A;">${otpCode}</span></div></div>`,
        ),
      );
    }
    if (user.phone && !user.phone.startsWith('UNSET-')) {
      deliveries.push(
        this.smsProvider.sendSms(
          user.phone,
          `Your CABI Africa verification code is: ${otpCode}. It expires in 10 minutes.`,
        ),
      );
    }
    await Promise.race([
      Promise.allSettled(deliveries),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);

    return { sent: true, message: genericMessage };
  }

  async registerDriver(data: any, files?: any) {
    const { firstName, lastName, middleName, email, phone, password, licenseNumber } = data || {};
    const cleanFirst = typeof firstName === 'string' ? firstName.trim() : '';
    const cleanLast = typeof lastName === 'string' ? lastName.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPhone = typeof phone === 'string' ? phone.trim() : '';
    const normalizedPhone = this.normalizeResetPhone(rawPhone);
    const phoneCandidates = Array.from(new Set([rawPhone, normalizedPhone].filter(Boolean)));

    if (!cleanFirst || !cleanLast || !normalizedEmail || !normalizedPhone) {
      throw new BadRequestException('First name, last name, email, and phone number are required.');
    }

    // 1. Check if user exists (case-insensitive email + normalized phone)
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalizedEmail, mode: 'insensitive' } },
          ...phoneCandidates.map((p) => ({ phone: p })),
        ],
      },
    });
    if (existingUser) throw new ConflictException('A user with this email or phone number already exists.');

    // 2. Validate & Hash password
    if (!password || typeof password !== 'string' || password.length < 8) {
      throw new BadRequestException('A valid password (minimum 8 characters) is required.');
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    const fullName = `${cleanFirst} ${middleName ? String(middleName).trim() + ' ' : ''}${cleanLast}`;

    // 3. Handle Documents via StorageProvider (unwrap Multer file arrays & map valid DocumentType enums)
    const documentTypeMap: Record<string, string> = {
      license_front: 'LICENSE_FRONT',
      license_back: 'LICENSE_BACK',
      police_clearance: 'POLICE_CLEARANCE',
      national_id: 'ID_FRONT',
      psv_badge: 'PSV_BADGE',
      profile_photo: 'PROFILE_PHOTO',
      driverPhoto: 'PROFILE_PHOTO',
    };
    const safeStorageFolder = crypto.createHash('sha256').update(String(normalizedEmail || normalizedPhone)).digest('hex').slice(0, 16);
    const documentsData = [];
    let uploadedProfilePhotoUrl: string | undefined;
    if (files) {
      for (const [key, rawFile] of Object.entries(files)) {
        const file = Array.isArray(rawFile) ? rawFile[0] : rawFile;
        if (!file) continue;
        const { url } = await this.storageProvider.uploadFile(file, `drivers/${safeStorageFolder}/${key}`);
        const mappedType = documentTypeMap[key] || key.toUpperCase();
        if (mappedType === 'PROFILE_PHOTO') {
          uploadedProfilePhotoUrl = url;
        }
        documentsData.push({
          type: mappedType,
          url,
          status: 'PENDING'
        });
      }
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

    // 4. Create User and Profile in transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          phone: normalizedPhone,
          password: hashedPassword,
          fullName,
          role: LegacyRole.DRIVER,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          status: 'PENDING' as any,
          referralCode: `CABI-D-${Math.random().toString(36).substring(7).toUpperCase()}`,
          ...(uploadedProfilePhotoUrl ? { passportPhotoUrl: uploadedProfilePhotoUrl } : {}),
          phoneOtpCode: otpCode,
          phoneOtpExpires: otpExpires,
          forgotEmailOtp: otpCode,
          forgotEmailOtpExpires: otpExpires,
        }
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (tx as any).driverProfile.create({
        data: {
          userId: user.id,
          licenseNumber: typeof licenseNumber === 'string' && licenseNumber.trim()
            ? licenseNumber.trim()
            : `DL-${user.id.substring(0, 8)}`,
          documents: {
            createMany: {
              data: documentsData
            }
          }
        }
      });

      const { password: _pwd, phoneOtpCode: _otp, forgotEmailOtp: _eotp, resetPasswordToken: _rst, resetPasswordOtpHash: _rh, ...safeUser } = user as any;
      return safeUser;
    });

    // Notify driver via Dual-Channel (SMS + Email)
    const driverEmailHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 540px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Driver Application Received</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Hello ${cleanFirst},</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">Your driver registration documents for Cabi Africa have been received and are now pending verification by our safety and compliance team.</p>
    <p style="color: #94a3b8; font-size: 13px;">We will notify you via SMS and Email once your application is reviewed.</p>
  </div>
  <p style="color: #64748b; font-size: 12px; text-align: center;">Cabi Africa Driver Operations</p>
</div>
`;
    await Promise.allSettled([
      this.smsProvider.sendSms(normalizedPhone, `Hello ${cleanFirst}, your driver registration documents for Cabi Africa have been received and are now pending verification.`),
      this.emailProvider.sendEmail(normalizedEmail, 'Cabi Africa Driver Registration Received', driverEmailHtml),
    ]);

    return result;
  }

  async registerOrganization(data: any, certificateFile?: any) {
    const { firstName, lastName, email, phone, password, orgName, founderName } = data || {};
    const cleanFirst = typeof firstName === 'string' ? firstName.trim() : '';
    const cleanLast = typeof lastName === 'string' ? lastName.trim() : '';
    const cleanOrgName = typeof orgName === 'string' ? orgName.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPhone = typeof phone === 'string' ? phone.trim() : '';
    const normalizedPhone = this.normalizeResetPhone(rawPhone);
    const phoneCandidates = Array.from(new Set([rawPhone, normalizedPhone].filter(Boolean)));

    if (!cleanFirst || !cleanLast || !cleanOrgName || !normalizedEmail || !normalizedPhone) {
      throw new BadRequestException('First name, last name, organization name, email, and phone number are required.');
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      throw new BadRequestException('A valid password (minimum 8 characters) is required.');
    }

    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalizedEmail, mode: 'insensitive' } },
          ...phoneCandidates.map((p) => ({ phone: p })),
        ],
      },
    });
    if (existingUser) {
      throw new ConflictException('A user with this email or phone number already exists.');
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const safeOrgFolder = crypto.createHash('sha256').update(String(normalizedEmail || cleanOrgName)).digest('hex').slice(0, 16);
    let certUrl = '';
    if (certificateFile) {
      const file = Array.isArray(certificateFile) ? certificateFile[0] : certificateFile;
      if (file) {
        const { url } = await this.storageProvider.uploadFile(file, `orgs/${safeOrgFolder}/cert`);
        certUrl = url;
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          phone: normalizedPhone,
          password: hashedPassword,
          fullName: `${cleanFirst} ${cleanLast}`,
          role: LegacyRole.PASSENGER,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          status: 'PENDING' as any,
        }
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const org = await (tx as any).organizations.create({
        data: {
          id: crypto.randomUUID(),
          name: cleanOrgName,
          founderName: founderName || `${cleanFirst} ${cleanLast}`,
          email: normalizedEmail,
          registrationNumber: `ORG-${Date.now()}`,
          registrationCertificateUrl: certUrl,
          status: 'PENDING',
          updatedAt: new Date(),
        }
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (tx as any).organization_members.create({
        data: {
          id: crypto.randomUUID(),
          organizationId: org.id,
          userId: user.id,
          name: user.fullName,
          contact: user.phone,
          position: 'Founder',
        }
      });

      const { password: _pwd, phoneOtpCode: _otp, resetPasswordToken: _rst, resetPasswordOtpHash: _rh, ...safeUser } = user as any;
      return { user: safeUser, org };
    });

    // Notify founder via Dual-Channel (SMS + Email)
    const orgEmailHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 540px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Organization Registration</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Congratulations!</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">The organization <strong>${cleanOrgName}</strong> has been registered on Cabi Africa. Our enterprise compliance team will review your registration certificate shortly.</p>
  </div>
  <p style="color: #64748b; font-size: 12px; text-align: center;">Cabi Africa Corporate & Institutional Network</p>
</div>
`;
    await Promise.allSettled([
      this.smsProvider.sendSms(normalizedPhone, `Congratulations! The organization ${cleanOrgName} has been registered on Cabi Africa. Our team will review your certificate shortly.`),
      this.emailProvider.sendEmail(normalizedEmail, `Cabi Africa Organization Registration: ${cleanOrgName}`, orgEmailHtml),
    ]);

    return result;
  }

  async login(identifier: string, password: string) {
    const cleanIdentifier = (identifier || '').trim();
    const loginRateKey = `login:${cleanIdentifier.toLowerCase()}`;
    this.checkRateLimit(loginRateKey);

    const normalizedPhone = this.normalizeResetPhone(cleanIdentifier);
    const phoneCandidates = Array.from(
      new Set([cleanIdentifier, normalizedPhone].filter((v) => v && v.length >= 9)),
    );

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: cleanIdentifier.toLowerCase(), mode: 'insensitive' } },
          ...phoneCandidates.map((p) => ({ phone: p })),
        ]
      },
      include: {
        userRoles: {
          include: {
            role: true
          }
        },
        userPermissions: true,
        driverProfile: {
          include: {
            vehicles: true
          }
        }
      }
    });

    if (!user) {
      this.recordFailedAttempt(loginRateKey);
      throw new Error('Credentials mismatch');
    }

    const privacy = (user.privacySettings as Record<string, any>) || {};
    if (user.status === 'SUSPENDED' || user.status === 'REJECTED' || privacy.isSuspended === true || privacy.deleted === true) {
      throw new UnauthorizedException('Account is suspended or deactivated.');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      this.recordFailedAttempt(loginRateKey);
      throw new Error('Credentials mismatch');
    }

    // Block newly registered passengers who skipped OTP verification (preserves legacy accounts with no pending OTP)
    const hasPendingSignupOtp = Boolean(user.phoneOtpCode || user.forgotEmailOtp);
    if (
      user.role === LegacyRole.PASSENGER &&
      user.status === 'PROSPECT' &&
      !user.isEmailVerified &&
      !user.isPhoneVerified &&
      hasPendingSignupOtp
    ) {
      throw new UnauthorizedException(
        'Please verify your account using the 6-digit code sent to your email or phone before signing in.',
      );
    }

    this.resetFailedAttempts(loginRateKey);

    // Aggregate Permissions
    const permissions = new Set<string>();
    const now = new Date();

    // 1. Add permissions from active, non-expired assigned roles
    user.userRoles.forEach((ur: PrismaUserRole & { role: PrismaRole }) => {
      if (ur.isActive && ur.role.isActive && (!ur.expiresAt || ur.expiresAt > now)) {
        ur.role.permissions.forEach((p: string) => permissions.add(p));
      }
    });

    // 2. Apply direct overrides
    user.userPermissions.forEach((up: PrismaUserPermission) => {
      if (up.isGranted) {
        permissions.add(up.permission);
      } else {
        permissions.delete(up.permission);
      }
    });

    // 3. Fallback for Legacy Role (if no RBAC roles assigned)
    if (permissions.size === 0 && user.role === LegacyRole.ADMIN) {
      // Give basic admin permissions if legacy ADMIN but no sophisticated roles
      permissions.add('DISPATCH_DASHBOARD_VIEW');
      permissions.add('DISPATCH_RIDE_MONITOR');
    }

    const nameParts = (user.fullName || '').trim().split(/\s+/).filter(Boolean);
    return {
      id: user.id,
      email: user.email,
      phone: user.phone && !user.phone.startsWith('UNSET-') ? user.phone : undefined,
      fullName: user.fullName,
      firstName: nameParts[0] || undefined,
      lastName: nameParts.slice(1).join(' ') || undefined,
      role: user.role,
      permissions: Array.from(permissions),
      driverProfile: user.driverProfile,
      isEmailVerified: user.isEmailVerified,
      isPhoneVerified: user.isPhoneVerified,
      isIdentityVerified: user.isIdentityVerified,
      passportPhotoUrl: user.passportPhotoUrl,
      profilePicture: user.passportPhotoUrl,
    };
  }

  private maskEmailAddress(email: string): string {
    const [local, domain] = (email || '').split('@');
    if (!local || !domain) return '***';
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }

  private maskPhoneNumber(phone: string): string {
    const clean = phone.trim();
    if (clean.length < 7) return '***';
    const prefix = clean.slice(0, 4);
    const suffix = clean.slice(-3);
    return `${prefix} *** ${suffix}`;
  }

  private async issueAdminOtpChallenge(userId: string, email: string, phone?: string | null) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { forgotEmailOtp: true, forgotEmailOtpExpires: true, privacySettings: true },
    });
    const privacy = (user?.privacySettings as any) || {};
    const isTemporaryPassword = !!privacy.isTemporaryPassword;
    const requiresOnboarding = isTemporaryPassword || privacy.onboardingCompleted === false;

    let otpCode = user?.forgotEmailOtp;
    if (!otpCode || !user?.forgotEmailOtpExpires || new Date() > user.forgotEmailOtpExpires) {
      otpCode = crypto.randomInt(100000, 1000000).toString();
      const otpExpires = new Date(Date.now() + 10 * 60 * 1000);
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          forgotEmailOtp: otpCode,
          forgotEmailOtpExpires: otpExpires,
          phoneOtpCode: otpCode,
          phoneOtpExpires: otpExpires,
        },
      });

      const adminEmailHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 540px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Institutional Admin Verification</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Security Verification PIN</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">Use the 6-digit PIN below to unlock your administrative session:</p>
    <div style="text-align: center; background: #09090b; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px dashed #F59E0B;">
      <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #F59E0B; font-family: monospace;">${otpCode}</span>
    </div>
    <p style="color: #ef4444; font-size: 12px; font-weight: 600; margin-bottom: 0;">⚠️ This PIN expires in 10 minutes. Never share this code with anyone.</p>
  </div>
  <p style="color: #64748b; font-size: 12px; text-align: center;">Cabi Africa Institutional Admin Security Gateway</p>
</div>
`;

      const smsMessage = `Cabi Africa Admin Security Verification PIN: ${otpCode}. Valid for 10 minutes. Do not share.`;

      const dispatchPromises: Promise<any>[] = [
        this.emailProvider.sendEmail(
          email,
          'Cabi Africa Admin Panel — Identity Verification Code',
          adminEmailHtml
        ),
      ];

      if (phone) {
        dispatchPromises.push(this.smsProvider.sendSms(phone, smsMessage));
      }

      await Promise.allSettled(dispatchPromises);
    }

    const challengeToken = this.jwtService.sign(
      { sub: userId, email, purpose: 'ADMIN_IDENTITY_VERIFICATION', requiresOnboarding },
      { expiresIn: '20m' }
    );

    return {
      requiresVerification: true,
      requiresOnboarding,
      isTemporaryPassword,
      challengeToken,
      maskedEmail: this.maskEmailAddress(email),
      maskedPhone: phone ? this.maskPhoneNumber(phone) : undefined,
      channels: phone ? ['email', 'sms'] : ['email'],
      expiresInSeconds: 1200,
      ...(process.env.NODE_ENV !== 'production' ? { devOtpPreview: otpCode } : {}),
    };
  }

  async issueAdminChallengeForUserId(userId: string) {
    const dbUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true },
    });
    if (!dbUser) {
      throw new UnauthorizedException('User account not found.');
    }
    return this.issueAdminOtpChallenge(dbUser.id, dbUser.email, dbUser.phone);
  }

  async initiateAdminLogin(identifier: string, password: string) {
    const rateKey = `admin-login:${identifier.toLowerCase().trim()}`;
    this.checkRateLimit(rateKey);

    let authUser: any;
    try {
      authUser = await this.login(identifier, password);
    } catch {
      this.recordFailedAttempt(rateKey);
      throw new UnauthorizedException('Credentials mismatch');
    }
    this.resetFailedAttempts(rateKey);

    const hasStaffAccess =
      authUser.role === LegacyRole.ADMIN ||
      authUser.role === LegacyRole.DISPATCHER ||
      (Array.isArray(authUser.permissions) && authUser.permissions.length > 0) ||
      (Array.isArray(authUser.userRoles) && authUser.userRoles.length > 0);

    if (!hasStaffAccess) {
      throw new UnauthorizedException('Access requires an authorized staff, administrator, or dispatch account.');
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: authUser.id },
      select: { id: true, email: true, phone: true },
    });
    if (!dbUser) {
      throw new UnauthorizedException('User account not found.');
    }

    return this.issueAdminOtpChallenge(dbUser.id, dbUser.email, dbUser.phone);
  }

  async verifyAdminIdentity(challengeToken: string, otpCode: string) {
    let decoded: any;
    try {
      decoded = this.jwtService.verify(challengeToken);
    } catch {
      throw new UnauthorizedException('Verification session expired. Please sign in again.');
    }

    if (decoded?.purpose !== 'ADMIN_IDENTITY_VERIFICATION' || !decoded?.sub) {
      throw new UnauthorizedException('Invalid verification challenge.');
    }

    const otpRateKey = `admin-otp:${decoded.sub}`;
    this.checkRateLimit(otpRateKey);

    const user = await this.prisma.user.findUnique({
      where: { id: decoded.sub },
      include: {
        userRoles: { include: { role: true } },
        userPermissions: true,
        driverProfile: { include: { vehicles: true } },
      },
    });

    if (!user || !user.forgotEmailOtp || !user.forgotEmailOtpExpires) {
      throw new UnauthorizedException('No active verification code found. Please resend.');
    }

    if (new Date() > user.forgotEmailOtpExpires) {
      throw new UnauthorizedException('Verification code expired. Please request a new code.');
    }

    const trimmedPin = (otpCode || '').trim();
    const codeMatch =
      this.constantTimeEquals(user.forgotEmailOtp, trimmedPin) ||
      this.constantTimeEquals(user.phoneOtpCode, trimmedPin);
    if (!codeMatch) {
      this.recordFailedAttempt(otpRateKey);
      throw new UnauthorizedException('Invalid 6-digit verification code.');
    }

    this.resetFailedAttempts(otpRateKey);

    const privacy = (user.privacySettings as any) || {};
    const requiresOnboarding = privacy.isTemporaryPassword || privacy.onboardingCompleted === false;

    if (requiresOnboarding) {
      // Consume OTP immediately so it cannot be replayed
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          forgotEmailOtp: null,
          forgotEmailOtpExpires: null,
          phoneOtpCode: null,
          phoneOtpExpires: null,
        },
      });
      const onboardingToken = this.jwtService.sign(
        { sub: user.id, email: user.email, purpose: 'ADMIN_ONBOARDING_GATE' },
        { expiresIn: '30m' }
      );
      return {
        requiresOnboarding: true,
        message: 'Identity verified. Complete mandatory security setup (Password Change, Security Questions, MFA).',
        onboardingToken,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        },
      };
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        forgotEmailOtp: null,
        forgotEmailOtpExpires: null,
        phoneOtpCode: null,
        phoneOtpExpires: null,
        isIdentityVerified: true,
        isEmailVerified: true,
        isPhoneVerified: true,
        lastVerificationAt: new Date(),
        lastActiveAt: new Date(),
      },
    });

    const permissions = new Set<string>();
    user.userRoles.forEach((ur: PrismaUserRole & { role: PrismaRole }) => {
      if (ur.isActive && ur.role.isActive) {
        ur.role.permissions.forEach((p: string) => permissions.add(p));
      }
    });
    user.userPermissions.forEach((up: PrismaUserPermission) => {
      if (up.isGranted) permissions.add(up.permission);
      else permissions.delete(up.permission);
    });
    if (permissions.size === 0 && user.role === LegacyRole.ADMIN) {
      permissions.add('DISPATCH_DASHBOARD_VIEW');
      permissions.add('DISPATCH_RIDE_MONITOR');
    }

    const safeUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      permissions: Array.from(permissions),
      driverProfile: user.driverProfile,
      isEmailVerified: user.isEmailVerified,
      isPhoneVerified: user.isPhoneVerified,
      isIdentityVerified: true,
      identityVerified: true,
      passportPhotoUrl: user.passportPhotoUrl,
      profilePicture: user.passportPhotoUrl,
    };

    const token = await this.generateToken(safeUser, { identityVerified: true });

    return {
      message: 'Identity verified successfully.',
      accessToken: token,
      token,
      user: safeUser,
    };
  }

  getPredefinedSecurityQuestions() {
    return [
      { id: 'first_car', text: 'What was the make and model of your first car or vehicle?' },
      { id: 'parents_city', text: 'In what city or town did your parents meet?' },
      { id: 'primary_school', text: 'What was the name of your first elementary or primary school?' },
      { id: 'childhood_street', text: 'What was the name of the street you lived on when you were ten years old?' },
      { id: 'first_job', text: 'What was the title of your first paid job?' },
    ];
  }

  async generateOnboardingTotp(tokenString: string) {
    let decoded: any;
    try {
      decoded = this.jwtService.verify(tokenString, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }
    if (decoded?.purpose !== 'ADMIN_ONBOARDING_GATE') {
      throw new UnauthorizedException('Invalid onboarding session token.');
    }
    const user = await this.prisma.user.findUnique({ where: { id: decoded.sub } });
    if (!user) throw new UnauthorizedException('User not found.');

    const currentPrivacy = (user.privacySettings as Record<string, any>) || {};
    if (currentPrivacy.onboardingCompleted === true && currentPrivacy.isTemporaryPassword !== true) {
      throw new BadRequestException('Administrative onboarding is already completed.');
    }

    const secret = speakeasy.generateSecret({
      name: `Cabi Admin (${user.email})`,
      issuer: 'Cabi Africa',
    });
    const qrCodeDataUrl = await QRCode.toDataURL(secret.otpauth_url || '');

    // Persist pending TOTP secret server-side so completion never trusts client-forged secrets
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        privacySettings: {
          ...currentPrivacy,
          pendingTotpSecret: secret.base32,
          pendingTotpGeneratedAt: new Date().toISOString(),
        },
      },
    });

    return {
      secretBase32: secret.base32,
      otpauthUrl: secret.otpauth_url,
      qrCodeDataUrl,
    };
  }

  async completeAdminOnboarding(body: {
    onboardingToken?: string;
    newPassword: string;
    securityQuestions: Array<{ questionId: string; question: string; answer: string }>;
    totpSecret?: string;
    totpCode: string;
    biometricCredential?: any;
  }) {
    const tokenToVerify = body.onboardingToken;
    if (!tokenToVerify) {
      throw new UnauthorizedException('Onboarding verification token is required.');
    }

    let decoded: any;
    try {
      decoded = this.jwtService.verify(tokenToVerify, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('Onboarding session expired. Please sign in again.');
    }
    if (decoded?.purpose !== 'ADMIN_ONBOARDING_GATE') {
      throw new UnauthorizedException('Invalid onboarding session token.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: decoded.sub },
      include: {
        userRoles: { include: { role: true } },
        userPermissions: true,
      },
    });
    if (!user) throw new UnauthorizedException('User not found.');

    const currentPrivacy = (user.privacySettings as Record<string, any>) || {};
    if (currentPrivacy.onboardingCompleted === true && currentPrivacy.isTemporaryPassword !== true) {
      throw new BadRequestException('Administrative onboarding is already completed.');
    }

    // 1. Validate permanent password complexity
    const passwordPolicy = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#^()_\-+={}[\]:;"'<>,.?/~`|\\])[A-Za-z\d@$!%*?&#^()_\-+={}[\]:;"'<>,.?/~`|\\]{8,}$/;
    if (!body.newPassword || body.newPassword.length < 8 || !passwordPolicy.test(body.newPassword)) {
      throw new BadRequestException('Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, one number, and one special symbol.');
    }

    // 2. Validate TOTP Code strictly against server-generated pending secret
    const authoritativeTotpSecret: string | undefined = currentPrivacy.pendingTotpSecret;
    if (!authoritativeTotpSecret) {
      throw new BadRequestException('Authenticator setup must be initialized before completing onboarding.');
    }
    if (body.totpSecret && body.totpSecret !== authoritativeTotpSecret) {
      throw new BadRequestException('TOTP secret mismatch. Please restart authenticator setup.');
    }
    const isTotpValid = speakeasy.totp.verify({
      secret: authoritativeTotpSecret,
      encoding: 'base32',
      token: (body.totpCode || '').trim(),
      window: 1,
    });
    if (!isTotpValid) {
      throw new BadRequestException('Invalid 6-digit Authenticator verification code. Please check your app.');
    }

    // 3. Validate and hash Security Questions (minimum 2 unique questions)
    if (!Array.isArray(body.securityQuestions) || body.securityQuestions.length < 2) {
      throw new BadRequestException('At least two unique security questions must be configured.');
    }
    const seenQIds = new Set<string>();
    const hashedQuestions = [];
    for (const sq of body.securityQuestions) {
      if (!sq.questionId || seenQIds.has(sq.questionId) || !sq.answer || sq.answer.trim().length < 2) {
        throw new BadRequestException('Each unique security question requires a valid answer.');
      }
      seenQIds.add(sq.questionId);
      const answerHash = await bcrypt.hash(sq.answer.trim().toLowerCase(), 10);
      hashedQuestions.push({
        questionId: sq.questionId,
        question: sq.question,
        answerHash,
      });
    }

    const newHashedPassword = await bcrypt.hash(body.newPassword, 12);
    const { pendingTotpSecret: _pendingSecret, pendingTotpGeneratedAt: _pendingAt, ...restPrivacy } = currentPrivacy;

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        password: newHashedPassword,
        isTwoFactorEnabled: true,
        twoFactorSecret: authoritativeTotpSecret,
        isIdentityVerified: true,
        isEmailVerified: true,
        isPhoneVerified: true,
        forgotEmailOtp: null,
        forgotEmailOtpExpires: null,
        phoneOtpCode: null,
        phoneOtpExpires: null,
        lastVerificationAt: new Date(),
        lastActiveAt: new Date(),
        privacySettings: {
          ...restPrivacy,
          isTemporaryPassword: false,
          onboardingCompleted: true,
          onboardedAt: new Date().toISOString(),
          securityQuestions: hashedQuestions,
          biometricsEnabled: !!body.biometricCredential,
        },
      },
    });

    const permissions = new Set<string>();
    const now = new Date();
    user.userRoles.forEach((ur: PrismaUserRole & { role: PrismaRole }) => {
      if (ur.isActive && ur.role.isActive && (!ur.expiresAt || ur.expiresAt > now)) {
        ur.role.permissions.forEach((p: string) => permissions.add(p));
      }
    });
    user.userPermissions.forEach((up: PrismaUserPermission) => {
      if (up.isGranted) permissions.add(up.permission);
      else permissions.delete(up.permission);
    });
    if (permissions.size === 0 && user.role === LegacyRole.ADMIN) {
      permissions.add('DISPATCH_DASHBOARD_VIEW');
      permissions.add('DISPATCH_RIDE_MONITOR');
    }

    const safeUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      permissions: Array.from(permissions),
      isIdentityVerified: true,
      identityVerified: true,
      passportPhotoUrl: user.passportPhotoUrl,
      profilePicture: user.passportPhotoUrl,
    };

    const token = await this.generateToken(safeUser, { identityVerified: true });

    return {
      success: true,
      message: 'Onboarding complete. Full administrative access activated.',
      accessToken: token,
      token,
      user: safeUser,
    };
  }

  // ==========================================
  // WebAuthn / FIDO2 Biometric Passkey Engine
  // ==========================================

  async generateWebAuthnChallenge(identifier: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier.toLowerCase().trim() },
          { id: identifier },
          { phone: identifier }
        ]
      }
    });

    if (!user) {
      throw new NotFoundException('User account not found.');
    }

    const challenge = crypto.randomBytes(32).toString('base64url');
    const challengeExpiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    const currentPrivacy = (user.privacySettings as any) || {};
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        privacySettings: {
          ...currentPrivacy,
          webAuthnChallenge: challenge,
          webAuthnChallengeExpires: challengeExpiresAt.toISOString(),
        }
      }
    });

    const rpId = process.env.WEBAUTHN_RP_ID || 'cabi.africa';
    const rpName = 'Cabi Africa Institutional Security Gateway';

    return {
      challenge,
      rp: { name: rpName, id: rpId },
      user: {
        id: user.id,
        name: user.email,
        displayName: user.fullName || user.email,
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },  // ES256
        { alg: -257, type: 'public-key' } // RS256
      ],
      timeout: 60000,
      attestation: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'preferred',
        requireResidentKey: false,
      }
    };
  }

  async registerWebAuthnCredential(userId: string, credential: { id: string; rawId?: string; type?: string; response?: any }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found.');

    const currentPrivacy = (user.privacySettings as any) || {};
    const existingCreds: any[] = currentPrivacy.webAuthnCredentials || [];

    const newCredential = {
      id: credential.id,
      type: credential.type || 'public-key',
      registeredAt: new Date().toISOString(),
      userAgent: 'Platform Authenticator (Touch ID/Face ID/Windows Hello)',
    };

    // Prevent duplicate registration
    const updatedCreds = existingCreds.filter(c => c.id !== credential.id).concat(newCredential);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        privacySettings: {
          ...currentPrivacy,
          biometricsEnabled: true,
          webAuthnCredentials: updatedCreds,
          webAuthnChallenge: null,
          webAuthnChallengeExpires: null,
        }
      }
    });

    return {
      success: true,
      message: 'Biometric passkey enrolled successfully. 1-second Touch ID/Face ID unlock activated.',
      credentialId: credential.id,
    };
  }

  async verifyWebAuthnAssertion(_identifier: string, _credentialId: string, _assertionResponse?: any) {
    // Fail closed until full FIDO2 COSE public-key & signature cryptographic verification is implemented
    throw new UnauthorizedException(
      'Passkey sign-in requires full FIDO2 cryptographic verification. Please sign in with email, password, and 2FA.',
    );
  }

  async quickUnlockScreen(userId: string, authSecret: string, authType: 'passkey' | 'pin' | 'password') {
    const rateKey = `quick-unlock:${userId}`;
    this.checkRateLimit(rateKey);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: { include: { role: true } },
        userPermissions: true,
      }
    });

    if (!user) throw new UnauthorizedException('Account not found.');

    const privacy = (user.privacySettings as Record<string, any>) || {};
    if (user.status === 'SUSPENDED' || user.status === 'REJECTED' || privacy.isSuspended === true || privacy.deleted === true) {
      throw new UnauthorizedException('Account is suspended or deactivated.');
    }

    const now = new Date();
    if (authType === 'password') {
      const isMatch = await bcrypt.compare(authSecret, user.password);
      if (!isMatch) {
        this.recordFailedAttempt(rateKey);
        throw new UnauthorizedException('Invalid operational password.');
      }
    } else if (authType === 'pin') {
      const trimmedPin = (authSecret || '').trim();
      const phoneOtpValid = Boolean(
        user.phoneOtpExpires && now <= user.phoneOtpExpires && this.constantTimeEquals(user.phoneOtpCode, trimmedPin)
      );
      const emailOtpValid = Boolean(
        user.forgotEmailOtpExpires && now <= user.forgotEmailOtpExpires && this.constantTimeEquals(user.forgotEmailOtp, trimmedPin)
      );
      const totpValid = Boolean(
        user.isTwoFactorEnabled &&
        user.twoFactorSecret &&
        speakeasy.totp.verify({ secret: user.twoFactorSecret, encoding: 'base32', token: trimmedPin, window: 1 })
      );
      if (!phoneOtpValid && !emailOtpValid && !totpValid) {
        this.recordFailedAttempt(rateKey);
        throw new UnauthorizedException('Invalid or expired 6-digit Security PIN.');
      }
    } else if (authType === 'passkey') {
      const credentials: any[] = Array.isArray(privacy.webAuthnCredentials) ? privacy.webAuthnCredentials : [];
      const matchingCred = credentials.find((c) => c?.id && c.id === authSecret);
      if (!privacy.biometricsEnabled || !matchingCred) {
        this.recordFailedAttempt(rateKey);
        throw new UnauthorizedException('No verified biometric passkey enrolled for this account.');
      }
    } else {
      throw new BadRequestException('Unsupported quick unlock method.');
    }

    this.resetFailedAttempts(rateKey);

    const permissions = new Set<string>();
    user.userRoles.forEach((ur: PrismaUserRole & { role: PrismaRole }) => {
      if (ur.isActive && ur.role.isActive && (!ur.expiresAt || ur.expiresAt > now)) {
        ur.role.permissions.forEach((p: string) => permissions.add(p));
      }
    });
    user.userPermissions.forEach((up: PrismaUserPermission) => {
      if (up.isGranted) permissions.add(up.permission);
      else permissions.delete(up.permission);
    });

    return {
      success: true,
      unlocked: true,
      message: 'Workspace unlocked successfully.',
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        permissions: Array.from(permissions),
        identityVerified: true,
      }
    };
  }

  async recoverAccountWithSecurityQuestions(email: string, answers: Array<{ questionId: string; answer: string }>) {
    const recoveryRateKey = `admin-recovery:${email.toLowerCase().trim()}`;
    this.checkRateLimit(recoveryRateKey);

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new NotFoundException('Account not found.');

    const privacy = (user.privacySettings as any) || {};
    const storedQuestions: Array<{ questionId: string; answerHash: string }> = privacy.securityQuestions || [];
    if (storedQuestions.length === 0) {
      throw new BadRequestException('No security questions on file. Contact Super Administrator for manual recovery.');
    }

    let matchCount = 0;
    const matchedQuestionIds = new Set<string>();
    for (const provided of answers) {
      if (!provided?.questionId || matchedQuestionIds.has(provided.questionId)) continue;
      const match = storedQuestions.find(q => q.questionId === provided.questionId);
      if (match && typeof provided.answer === 'string' && await bcrypt.compare(provided.answer.trim().toLowerCase(), match.answerHash)) {
        matchedQuestionIds.add(provided.questionId);
        matchCount++;
      }
    }

    if (matchCount < Math.min(2, storedQuestions.length)) {
      this.recordFailedAttempt(recoveryRateKey);
      throw new UnauthorizedException('Security answers do not match our records.');
    }

    this.resetFailedAttempts(recoveryRateKey);

    const resetOtp = crypto.randomInt(100000, 1000000).toString();
    const hashedOtp = crypto.createHash('sha256').update(`${user.id}:${resetOtp}`).digest('hex');
    await (this.prisma.user as any).update({
      where: { id: user.id },
      data: {
        resetPasswordOtpHash: hashedOtp,
        resetPasswordExpires: new Date(Date.now() + 15 * 60 * 1000),
        resetPasswordAttempts: 0,
      },
    });

    await this.emailProvider.sendEmail(
      user.email,
      'Cabi Africa Admin Panel — Account Recovery Authorization',
      `Your 6-digit account recovery code is ${resetOtp}. Use it on the Reset Password page within 15 minutes.`,
    );

    return {
      success: true,
      message: 'Security answers verified. A 6-digit recovery code has been sent to your registered email.',
    };
  }

  async resendAdminOtp(challengeToken: string) {
    let decoded: any;
    try {
      decoded = this.jwtService.verify(challengeToken);
    } catch {
      throw new UnauthorizedException('Verification session expired. Please sign in again.');
    }

    if (decoded?.purpose !== 'ADMIN_IDENTITY_VERIFICATION' || !decoded?.sub) {
      throw new UnauthorizedException('Invalid verification challenge.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: decoded.sub },
      select: { id: true, email: true, phone: true },
    });
    if (!user) {
      throw new UnauthorizedException('User account not found.');
    }

    return this.issueAdminOtpChallenge(user.id, user.email, user.phone);
  }

  async createProspect(data: { firstName: string, lastName: string, email: string, phone: string, city: string, password?: string, referralCode?: string }) {
    // Check if user already exists
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: data.email },
          { phone: data.phone }
        ]
      }
    });

    if (existingUser) {
      return { userId: existingUser.id, status: (existingUser as any).status || 'PROSPECT' };
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpExpires = new Date();
    otpExpires.setMinutes(otpExpires.getMinutes() + 10);

    const user = await this.prisma.user.create({
      data: {
        email: data.email,
        phone: data.phone,
        fullName: `${data.firstName} ${data.lastName}`,
        password: await bcrypt.hash(data.password || 'Prospect@2026', 10),
        role: LegacyRole.DRIVER,
        status: 'PROSPECT' as any,
        city: data.city,
        referralCode: data.referralCode || `CABI-${Math.random().toString(36).substring(7).toUpperCase()}`,
        phoneOtpCode: otpCode,
        phoneOtpExpires: otpExpires,
        forgotEmailOtp: otpCode,
        forgotEmailOtpExpires: otpExpires,
      }
    });

    // Dual-Channel Verification Dispatch for Driver Leads
    const emailContent = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #f8fafc; padding: 40px; border-radius: 12px; max-width: 540px; margin: 0 auto; border: 1px solid #27272a;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #F59E0B; margin: 0; font-size: 24px; letter-spacing: 2px;">CABI AFRICA</h1>
    <p style="color: #94a3b8; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px;">Driver Onboarding Verification</p>
  </div>
  <div style="background: #18181b; padding: 24px; border-radius: 8px; border: 1px solid #3f3f46; margin-bottom: 24px;">
    <h2 style="color: #ffffff; font-size: 16px; margin-top: 0;">Welcome, ${data.firstName}!</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.6;">Your Cabi Driver Onboarding verification code is:</p>
    <div style="text-align: center; background: #09090b; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px dashed #F59E0B;">
      <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #F59E0B; font-family: monospace;">${otpCode}</span>
    </div>
    <p style="color: #ef4444; font-size: 12px; font-weight: 600; margin-bottom: 0;">⚠️ This code expires in 10 minutes. Never share this code with anyone.</p>
  </div>
  <p style="color: #64748b; font-size: 12px; text-align: center;">Cabi Africa Driver Community & Fleet Operations</p>
</div>
`;

    const smsMessage = `Welcome to Cabi Africa Driver Onboarding! Your verification code is: ${otpCode}. Valid for 10 minutes.`;

    await Promise.allSettled([
      this.smsProvider.sendSms(user.phone, smsMessage),
      this.emailProvider.sendEmail(user.email, 'Cabi Africa Driver Verification Code', emailContent),
    ]);

    return { userId: user.id, status: (user as any).status };
  }

  async getPendingDrivers() {
    const drivers = await this.prisma.user.findMany({
      where: {
        role: LegacyRole.DRIVER,
        status: 'PENDING' as any
      },
      include: {
        driverProfile: true
      }
    });
    return drivers.map(({ password: _pwd, phoneOtpCode: _otp, resetPasswordToken: _rst, ...safe }: any) => safe);
  }

  async getAllPlatformUsers() {
    const users = await this.prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
        privacySettings: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return users.map((u) => {
      const privacy = (u.privacySettings as any) || {};
      return {
        id: u.id,
        name: u.fullName || 'User',
        email: u.email || 'N/A',
        phone: u.phone || 'N/A',
        type: u.role === LegacyRole.DRIVER ? 'DRIVER' : 'PASSENGER',
        isDistressResponder: false,
        registrationDate: u.createdAt.toISOString(),
        status: privacy.isSuspended ? 'SUSPENDED' : 'ACTIVE',
      };
    });
  }

  async getSuspendedUsers() {
    const users = await this.prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
        privacySettings: true,
      },
      take: 500,
    });

    return users
      .filter((u) => (u.privacySettings as any)?.isSuspended === true)
      .map((u) => {
        const privacy = (u.privacySettings as any) || {};
        return {
          id: u.id,
          email: u.email,
          fullName: u.fullName,
          suspensionReason: privacy.suspensionReason || 'Administrative Review',
          suspensionDate: privacy.suspendedAt || u.createdAt.toISOString(),
        };
      });
  }

  async updateUserStatus(userId: string, status: string) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { status: status as any }
    });
    const { password: _pwd, phoneOtpCode: _otp, resetPasswordToken: _rst, ...safe } = updated as any;
    return safe;
  }

  async promoteToDriver(userId: string) {
    // Check if driver profile already exists
    const existingProfile = await this.prisma.driverProfile.findFirst({
      where: { userId }
    });

    if (existingProfile) {
      return existingProfile;
    }

    // Get the user to retrieve their password from registration
    const user = await this.prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      throw new Error('User not found');
    }

    // Atomically create driver profile AND promote user role to DRIVER
    const driverProfile = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { role: LegacyRole.DRIVER },
      });
      return tx.driverProfile.create({
        data: {
          userId: userId,
          licenseNumber: `DL-${userId.substring(0, 8)}`,
        },
      });
    });

    // Trigger Referral Commission for Registration
    // Fee is hardcoded to 500 for now, should be configurable
    try {
      const referralServiceUrl = process.env.REFERRAL_SERVICE_URL || 'http://referral-service:3337';
      const response = await fetch(`${referralServiceUrl}/api/admin/referral/process-registration-fee`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          driverId: driverProfile.id,
          fee: 500
        })
      });

      if (!response.ok) {
        console.error(`Failed to trigger referral commission: ${response.status} ${response.statusText}`);
      } else {
        console.log(`Referral commission triggered for new driver ${driverProfile.id}`);
      }
    } catch (error) {
      console.error('Error triggering referral commission:', error);
    }

    // Notify driver of activation
    await this.smsProvider.sendSms(user.phone, `Congratulations ${user.fullName}! Your Cabi Africa driver account has been activated. You can now start receiving rides.`);

    return driverProfile;
  }

  private normalizeResetPhone(phone: string): string {
    const cleaned = (phone || '').trim().replace(/[\s\-().]/g, '');
    if (/^0[17]\d{8}$/.test(cleaned)) {
      return `+254${cleaned.slice(1)}`;
    }
    if (/^254[17]\d{8}$/.test(cleaned)) {
      return `+${cleaned}`;
    }
    return cleaned;
  }

  private async findUserByResetIdentifier(rawIdentifier: string) {
    const clean = rawIdentifier.trim();
    if (!clean) return null;
    const lowerEmail = clean.toLowerCase();
    const normalizedPhone = this.normalizeResetPhone(clean);
    const phoneCandidates = Array.from(
      new Set([clean, normalizedPhone].filter((v) => v && v.length >= 9)),
    );

    return this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: lowerEmail, mode: 'insensitive' } },
          ...phoneCandidates.map((p) => ({ phone: p })),
        ],
      },
    });
  }

  async forgotPassword(forgotPasswordDto: ForgotPasswordDto) {
    const rawIdentifier = (
      forgotPasswordDto.identifier ||
      forgotPasswordDto.email ||
      forgotPasswordDto.phone ||
      ''
    ).trim();

    if (!rawIdentifier || rawIdentifier.length > 254) {
      throw new BadRequestException('Please provide either an email address or a phone number.');
    }

    const genericMessage =
      'If an account with those details exists, a password reset link and 6-digit verification code have been sent.';

    const user = await this.findUserByResetIdentifier(rawIdentifier);
    if (!user) {
      // Uniform response to prevent account enumeration
      return { sent: true, message: genericMessage };
    }

    // Per-account throttle: max 3 reset requests per 15 minutes (silent generic reply to avoid enumeration)
    const throttleKey = `pwd_reset_req:${user.id}`;
    const throttleRec = this.failedAttempts.get(throttleKey);
    const now = Date.now();
    if (throttleRec && now - throttleRec.lastAttempt < 15 * 60 * 1000 && throttleRec.attempts >= 3) {
      return { sent: true, message: genericMessage };
    }
    this.failedAttempts.set(throttleKey, {
      attempts: throttleRec && now - throttleRec.lastAttempt < 15 * 60 * 1000 ? throttleRec.attempts + 1 : 1,
      lastAttempt: now,
    });

    const rawToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
    const rawOtp = String(crypto.randomInt(100000, 1000000));
    const hashedOtp = crypto.createHash('sha256').update(`${user.id}:${rawOtp}`).digest('hex');
    const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await (this.prisma.user as any).update({
      where: { id: user.id },
      data: {
        resetPasswordToken: hashedToken,
        resetPasswordOtpHash: hashedOtp,
        resetPasswordExpires: expires,
        resetPasswordAttempts: 0,
      },
    });

    const siteUrl = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://cabi.africa').replace(/\/+$/, '');
    const resetUrl = `${siteUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

    const emailHtml = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;background:#131313;color:#f4f2ec;border-radius:10px;border:1px solid rgba(212,175,55,0.35);">
        <h2 style="color:#D4AF37;margin:0 0 12px;font-size:20px;">Reset Your CABI Africa Password</h2>
        <p style="color:#d0c5af;font-size:14px;line-height:1.5;margin:0 0 18px;">
          We received a request to reset your password. Use the 6-digit verification code in the mobile app or click the button below on web. Both expire in <strong>15 minutes</strong>.
        </p>
        <div style="background:#1c1b1b;border:1px solid rgba(212,175,55,0.45);border-radius:8px;padding:16px;text-align:center;margin:18px 0;">
          <div style="font-size:11px;letter-spacing:1.5px;color:#d0c5af;text-transform:uppercase;margin-bottom:6px;">Verification Code</div>
          <div style="font-size:28px;font-weight:800;letter-spacing:6px;color:#F3D27A;">${rawOtp}</div>
        </div>
        <p style="text-align:center;margin:22px 0;">
          <a href="${resetUrl}" style="display:inline-block;background:#D4AF37;color:#141000;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:800;font-size:14px;">
            Reset Password on Web
          </a>
        </p>
        <p style="color:#8f8778;font-size:12px;line-height:1.4;margin-top:18px;">
          If you didn't request this change, you can safely ignore this message — your password has not been changed.
        </p>
      </div>
    `;

    const deliveries: Promise<any>[] = [];
    if (user.email) {
      deliveries.push(
        this.emailProvider.sendEmail(user.email, 'CABI Africa — Password Reset Code & Link', emailHtml),
      );
    }
    if (user.phone && (!forgotPasswordDto.email || !user.email || Boolean(forgotPasswordDto.phone) || !rawIdentifier.includes('@'))) {
      deliveries.push(
        this.smsProvider.sendSms(
          user.phone,
          `CABI Africa password reset code: ${rawOtp}. Valid for 15 minutes. Never share this code.`,
        ),
      );
    }
    const dispatchPromise = Promise.allSettled(deliveries).catch((err) => {
      console.warn('Password reset notification dispatch warning:', err?.message || err);
    });
    let dispatchTimer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        dispatchPromise,
        new Promise<void>((resolve) => {
          dispatchTimer = setTimeout(resolve, 2500);
          dispatchTimer.unref?.();
        }),
      ]);
    } finally {
      if (dispatchTimer) clearTimeout(dispatchTimer);
    }

    return {
      sent: true,
      message: genericMessage,
      ...(process.env.NODE_ENV !== 'production' ? { devOtp: rawOtp, devResetUrl: resetUrl } : {}),
    };
  }

  async resetPassword(resetPasswordDto: ResetPasswordDto) {
    const newPassword = resetPasswordDto.newPassword || resetPasswordDto.password || '';
    const rawToken = (resetPasswordDto.token || '').trim();
    const rawOtp = (resetPasswordDto.otp || '').trim();
    const rawIdentifier = (
      resetPasswordDto.identifier ||
      resetPasswordDto.email ||
      resetPasswordDto.phone ||
      ''
    ).trim();

    const candidateCode = rawOtp || rawToken;
    if (!candidateCode) {
      throw new BadRequestException('A valid reset link token or 6-digit verification code is required.');
    }

    const passwordPolicy = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#^()_\-+={}[\]:;"'<>,.?/~`|\\])[A-Za-z\d@$!%*?&#^()_\-+={}[\]:;"'<>,.?/~`|\\]{8,}$/;
    if (!newPassword || newPassword.length < 8 || !passwordPolicy.test(newPassword)) {
      throw new BadRequestException(
        'Password must be at least 8 characters and include uppercase, lowercase, number, and symbol.',
      );
    }

    const now = new Date();
    const isSixDigitOtp = /^\d{6}$/.test(candidateCode);
    let user: any = null;
    let verifiedByOtp = false;
    let hashedToken: string | null = null;
    let hashedOtp: string | null = null;

    if (isSixDigitOtp) {
      if (!rawIdentifier) {
        throw new BadRequestException('Please provide the email or phone number associated with this 6-digit code.');
      }
      user = await this.findUserByResetIdentifier(rawIdentifier);
      if (!user || !user.resetPasswordOtpHash || !user.resetPasswordExpires || new Date(user.resetPasswordExpires) <= now) {
        throw new BadRequestException('Invalid or expired verification code.');
      }

      if ((user.resetPasswordAttempts || 0) >= 5) {
        await (this.prisma.user as any).update({
          where: { id: user.id },
          data: {
            resetPasswordToken: null,
            resetPasswordOtpHash: null,
            resetPasswordExpires: null,
            resetPasswordAttempts: 0,
          },
        });
        throw new BadRequestException('Too many failed attempts. Please request a new reset code.');
      }

      hashedOtp = crypto.createHash('sha256').update(`${user.id}:${candidateCode}`).digest('hex');
      const expectedBuf = Buffer.from(user.resetPasswordOtpHash);
      const actualBuf = Buffer.from(hashedOtp);
      const otpMatch =
        expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

      if (!otpMatch) {
        const nextAttempts = (user.resetPasswordAttempts || 0) + 1;
        await (this.prisma.user as any).update({
          where: { id: user.id },
          data: nextAttempts >= 5
            ? {
                resetPasswordToken: null,
                resetPasswordOtpHash: null,
                resetPasswordExpires: null,
                resetPasswordAttempts: 0,
              }
            : { resetPasswordAttempts: nextAttempts },
        });
        throw new BadRequestException('Invalid or expired verification code.');
      }
      verifiedByOtp = true;
    } else {
      hashedToken = crypto.createHash('sha256').update(candidateCode).digest('hex');
      user = await this.prisma.user.findFirst({
        where: {
          resetPasswordToken: hashedToken,
          resetPasswordExpires: { gt: now },
        },
      });

      if (!user) {
        throw new BadRequestException('Invalid or expired reset link. Please request a new one.');
      }
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    // Atomic conditional update to eliminate TOCTOU token replay race conditions
    const atomicWhere: any = {
      id: user.id,
      resetPasswordExpires: { gt: now },
      ...(verifiedByOtp
        ? { resetPasswordOtpHash: hashedOtp }
        : { resetPasswordToken: hashedToken }),
    };

    const result = await (this.prisma.user as any).updateMany({
      where: atomicWhere,
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordOtpHash: null,
        resetPasswordExpires: null,
        resetPasswordAttempts: 0,
        passwordChangedAt: new Date(),
      },
    });

    if (!result || result.count !== 1) {
      throw new ConflictException('This reset token or code has already been used or expired.');
    }

    // Clear per-account reset request throttle & login lockouts
    this.resetFailedAttempts(`pwd_reset_req:${user.id}`);
    if (user.email) this.resetFailedAttempts(`login:${user.email.toLowerCase()}`);

    // Send post-reset security confirmation alert (best-effort)
    const confirmTasks: Promise<any>[] = [];
    if (user.email) {
      confirmTasks.push(
        this.emailProvider.sendEmail(
          user.email,
          'CABI Africa — Your Password Was Changed',
          `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#131313;color:#f4f2ec;border-radius:10px;border:1px solid rgba(212,175,55,0.35);"><h2 style="color:#D4AF37;margin:0 0 10px;">Password Updated Successfully</h2><p style="color:#d0c5af;font-size:14px;line-height:1.5;">Your CABI Africa password was just changed and all previous sessions were signed out. If you did not make this change, contact <a href="mailto:support@cabi.africa" style="color:#F3D27A;">support@cabi.africa</a> immediately.</p></div>`,
        ),
      );
    }
    await Promise.allSettled(confirmTasks);

    return {
      success: true,
      message: 'Your password has been reset successfully. You can now sign in.',
    };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driverProfile: {
          include: {
            vehicles: true
          }
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      status: (user as any).status,
      isEmailVerified: user.isEmailVerified,
      isPhoneVerified: user.isPhoneVerified,
      isIdentityVerified: user.isIdentityVerified,
      passportPhotoUrl: user.passportPhotoUrl,
      profilePicture: user.passportPhotoUrl,
      city: user.city,
      nickname: user.nickname,
      preferredPublicName: user.nickname,
      driverProfile: user.driverProfile,
    };
  }

  async updateProfile(userId: string, data: {
    fullName?: string;
    firstName?: string;
    lastName?: string;
    passportPhotoUrl?: string;
    profilePicture?: string;
    photoUrl?: string;
    city?: string;
    nickname?: string;
    preferredPublicName?: string;
    phone?: string;
  }) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driverProfile: {
          include: {
            vehicles: true
          }
        }
      }
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const updateData: any = {};
    if (data.fullName) {
      updateData.fullName = data.fullName.trim();
    } else if (data.firstName || data.lastName) {
      const parts = [data.firstName || '', data.lastName || ''].filter(Boolean);
      if (parts.length > 0) {
        updateData.fullName = parts.join(' ');
      }
    }

    const photo = data.passportPhotoUrl || data.profilePicture || data.photoUrl;
    if (photo !== undefined) {
      updateData.passportPhotoUrl = photo;
    }

    if (data.city !== undefined) updateData.city = data.city;
    if (data.nickname !== undefined) updateData.nickname = data.nickname;
    if (data.preferredPublicName !== undefined) updateData.nickname = data.preferredPublicName;
    if (data.phone !== undefined) updateData.phone = data.phone;

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: updateData,
      include: {
        driverProfile: {
          include: {
            vehicles: true
          }
        }
      }
    });

    return {
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      phone: updated.phone,
      role: updated.role,
      status: (updated as any).status,
      isEmailVerified: updated.isEmailVerified,
      isPhoneVerified: updated.isPhoneVerified,
      isIdentityVerified: updated.isIdentityVerified,
      passportPhotoUrl: updated.passportPhotoUrl,
      profilePicture: updated.passportPhotoUrl,
      city: updated.city,
      nickname: updated.nickname,
      preferredPublicName: updated.nickname,
      driverProfile: updated.driverProfile,
    };
  }

  async uploadProfilePicture(userId: string, file?: any, photoUrl?: string) {
    let finalUrl: string | undefined = photoUrl;
    if (file && this.storageProvider) {
      try {
        const uploadRes: any = await this.storageProvider.uploadFile(file, `profiles/${userId}/avatar`);
        finalUrl = uploadRes?.url || (typeof uploadRes === 'string' ? uploadRes : undefined);
      } catch (e) {
        // If file buffer, create data URI fallback if upload fails
        if (file.buffer && file.mimetype) {
          finalUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
        }
      }
    }
    return this.updateProfile(userId, { passportPhotoUrl: finalUrl });
  }

  async verifyBiometric(userId: string) {
    const driverProfile = await this.prisma.driverProfile.findUnique({
      where: { userId }
    });

    if (!driverProfile) {
      throw new NotFoundException('Driver profile not found');
    }

    return this.prisma.driverProfile.update({
      where: { id: driverProfile.id },
      data: { isBiometricVerified: true }
    });
  }

  async deleteAccount(userId: string, reason?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driverProfile: true,
        ridesAsPassenger: {
          where: {
            status: { in: ['DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'IN_PROGRESS', 'MATCHING'] }
          },
          take: 1,
        },
      }
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.ridesAsPassenger && user.ridesAsPassenger.length > 0) {
      throw new BadRequestException('Cannot delete account while you have an active ride in progress. Please complete or cancel the ride first.');
    }

    if (user.driverProfile) {
      const activeDriverRides = await this.prisma.ride.findFirst({
        where: {
          driverId: user.driverProfile.id,
          status: { in: ['DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'IN_PROGRESS', 'MATCHING'] },
        }
      });
      if (activeDriverRides) {
        throw new BadRequestException('Cannot delete account while an active trip is in progress. Please complete your trip first.');
      }
      await this.prisma.driverProfile.update({
        where: { id: user.driverProfile.id },
        data: { isOnline: false }
      });
    }

    const shortId = userId.substring(0, 8);
    const timestamp = Date.now();

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        status: 'SUSPENDED',
        fullName: 'Deleted User',
        nickname: null,
        email: `deleted_${shortId}_${timestamp}@cabi.africa`,
        phone: `del_${shortId}_${timestamp}`,
        passportPhotoUrl: null,
        privacySettings: {
          deleted: true,
          deletedAt: new Date().toISOString(),
          reason: reason || 'Self-service account deletion',
        },
      }
    });

    return {
      success: true,
      message: 'Account successfully deactivated and personal data anonymized.'
    };
  }
}
