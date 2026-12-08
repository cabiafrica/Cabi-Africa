import type { NextApiRequest, NextApiResponse } from 'next';
import * as bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { sendEmailMessage, sendSmsMessage } from '@/lib/otpService';
import { applyCorsHeaders, signUserToken } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    generateSecureOtp,
    isValidEmail,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
    validateStrongPassword,
} from '@/lib/registrationSecurity';

const ALLOWED_SELF_REG_ROLES = new Set(['PASSENGER', 'DRIVER']);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'auth-register', 10, 15 * 60 * 1000)) {
        return;
    }

    const { firstName, lastName, fullName, email, phone, password, role, licenseNumber } = req.body ?? {};
    const resolvedFullName = (fullName || `${firstName || ''} ${lastName || ''}`).trim().slice(0, 120) || 'Cabi User';
    const normalizedPhone = normalizePhone(phone);
    const providedEmail = normalizeEmail(email);

    if (!normalizedPhone || !isValidPhone(normalizedPhone)) {
        return res.status(400).json({ message: 'A valid international phone number (e.g. +2547XXXXXXXX) is required' });
    }

    if (providedEmail && !isValidEmail(providedEmail)) {
        return res.status(400).json({ message: 'Please provide a valid email address' });
    }

    const normalizedEmail = providedEmail || `${normalizedPhone.replace(/\W+/g, '')}@cabi.africa`;

    const passwordCheck = validateStrongPassword(password);
    if (!passwordCheck.valid) {
        return res.status(400).json({ message: passwordCheck.message });
    }

    const requestedRole = String(role || 'PASSENGER').trim().toUpperCase();
    if (!ALLOWED_SELF_REG_ROLES.has(requestedRole)) {
        return res.status(400).json({ message: 'Invalid registration role. Allowed roles: PASSENGER, DRIVER' });
    }
    const isDriver = requestedRole === 'DRIVER';

    try {
        const existing = await prisma.user.findFirst({
            where: {
                OR: [{ email: normalizedEmail }, { phone: normalizedPhone }],
            },
        });

        if (existing) {
            return res.status(409).json({ message: 'An account with this email or phone already exists' });
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const otpCode = generateSecureOtp();
        const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

        const created = await prisma.user.create({
            data: {
                email: normalizedEmail,
                phone: normalizedPhone,
                password: hashedPassword,
                fullName: resolvedFullName,
                role: isDriver ? 'DRIVER' : 'PASSENGER',
                phoneOtpCode: otpCode,
                phoneOtpExpires: otpExpires,
                forgotEmailOtp: otpCode,
                forgotEmailOtpExpires: otpExpires,
                ...(isDriver
                    ? {
                          driverProfile: {
                              create: {
                                  licenseNumber:
                                      typeof licenseNumber === 'string' && licenseNumber.trim()
                                          ? licenseNumber.trim().slice(0, 64)
                                          : `DL-${Date.now()}`,
                              },
                          },
                      }
                    : {}),
            },
            include: {
                driverProfile: true,
            },
        });

        // Dispatch registration verification OTP (best-effort, non-blocking in test/offline mode)
        await Promise.allSettled([
            sendSmsMessage(normalizedPhone, `Your CABI Africa verification code is ${otpCode}. It expires in 10 minutes.`),
            ...(providedEmail
                ? [
                      sendEmailMessage({
                          to: providedEmail,
                          subject: 'Your CABI Africa Verification Code',
                          text: `Your CABI Africa verification code is ${otpCode}. Valid for 10 minutes.`,
                          html: `<p>Your CABI Africa verification code is <strong>${otpCode}</strong>. Valid for 10 minutes.</p>`,
                      }),
                  ]
                : []),
        ]).catch(() => undefined);

        const token = signUserToken({
            sub: created.id,
            id: created.id,
            email: created.email,
            role: isDriver ? 'DRIVER' : 'PASSENGER',
            phone: created.phone,
        });
        const nameParts = created.fullName.split(' ');

        return res.status(201).json({
            id: created.id,
            token,
            accessToken: token,
            user: {
                id: created.id,
                email: created.email,
                fullName: created.fullName,
                firstName: nameParts[0],
                lastName: nameParts.slice(1).join(' '),
                phone: created.phone,
                role: isDriver ? 'driver' : 'passenger',
                driverProfileId: created.driverProfile?.id,
                driverProfile: created.driverProfile,
            },
        });
    } catch (error: any) {
        console.error('Mobile auth/register error:', error);
        return res.status(500).json({ message: 'Registration failed. Please try again.' });
    }
}
