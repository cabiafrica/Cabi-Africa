import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import * as bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, signUserToken } from '@/lib/serverAuth';
import { enforceRateLimit, normalizePhone } from '@/lib/registrationSecurity';

const BACKEND_URL =
    process.env.BACKEND_URL ||
    process.env.AUTH_GATEWAY_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api.cabi.africa/api';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'auth-login-ip', 12, 15 * 60 * 1000)) {
        return;
    }

    const { email, password } = req.body ?? {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        return res.status(400).json({ message: 'Missing email/phone or password' });
    }

    const rawIdentifier = email.trim();
    const normalizedEmail = rawIdentifier.toLowerCase();
    const normalizedPhone = normalizePhone(rawIdentifier);

    // Secondary per-account rate limit to block distributed credential stuffing
    if (!enforceRateLimit(req, res, 'auth-login-id', 8, 15 * 60 * 1000, normalizedEmail)) {
        return;
    }

    // 1. Try proxying to backend microservice
    try {
        const cleanBaseUrl = BACKEND_URL.replace(/\/+$/, '');
        const targetUrl = cleanBaseUrl.endsWith('/api') ? `${cleanBaseUrl}/auth/login` : `${cleanBaseUrl}/api/auth/login`;

        const response = await axios.post(
            targetUrl,
            {
                email: rawIdentifier,
                password,
            },
            { timeout: 5000 }
        );

        return res.status(200).json(response.data);
    } catch (backendError: any) {
        if (
            backendError.response?.status === 400 ||
            backendError.response?.status === 401 ||
            backendError.response?.status === 403 ||
            backendError.response?.status === 429
        ) {
            return res.status(backendError.response.status).json(backendError.response.data);
        }
        console.warn('Backend proxy unreachable or error, attempting secure database fallback:', backendError.message);
    }

    // 2. Fallback: Authenticate via Prisma database directly with bcrypt validation
    try {
        const dbUser: any = await prisma.user.findFirst({
            where: {
                OR: [
                    { email: normalizedEmail },
                    { phone: rawIdentifier },
                    ...(normalizedPhone && normalizedPhone !== rawIdentifier ? [{ phone: normalizedPhone }] : []),
                ],
            },
            include: {
                driverProfile: true,
                fleetManagerProfile: true,
            },
        });

        if (dbUser && dbUser.password) {
            const status = String(dbUser.status || '').toUpperCase();
            const privacy = (dbUser.privacySettings as Record<string, any>) || {};
            if (
                status === 'SUSPENDED' ||
                status === 'BANNED' ||
                status === 'REJECTED' ||
                privacy.isSuspended === true ||
                privacy.deleted === true
            ) {
                return res.status(403).json({
                    message: 'This account is currently suspended or deactivated. Please contact Cabi Africa support.',
                });
            }

            // Never bypass staff/admin 2FA via direct DB fallback
            const dbRole = String(dbUser.role || '').toUpperCase();
            if (dbRole === 'ADMIN' || dbRole === 'DISPATCHER') {
                return res.status(503).json({
                    message: 'Staff authentication requires the security gateway. Please sign in via admin.cabi.africa or dispatch.cabi.africa.',
                });
            }

            const isMatch = await bcrypt.compare(password, dbUser.password);
            if (isMatch) {
                const hasPendingSignupOtp = Boolean(dbUser.phoneOtpCode || dbUser.forgotEmailOtp);
                if (
                    dbRole === 'PASSENGER' &&
                    status === 'PROSPECT' &&
                    !dbUser.isEmailVerified &&
                    !dbUser.isPhoneVerified &&
                    hasPendingSignupOtp
                ) {
                    return res.status(401).json({
                        message: 'Please verify your account using the 6-digit code sent to your email or phone before signing in.',
                    });
                }
                const nameParts = (dbUser.fullName || 'Cabi User').split(' ');
                const role = dbRole === 'DRIVER' || dbUser.driverProfile ? 'DRIVER' : 'PASSENGER';
                const token = signUserToken({
                    sub: dbUser.id,
                    id: dbUser.id,
                    email: dbUser.email,
                    role,
                    phone: dbUser.phone || undefined,
                });

                return res.status(200).json({
                    success: true,
                    token,
                    accessToken: token,
                    user: {
                        id: dbUser.id,
                        email: dbUser.email,
                        fullName: dbUser.fullName,
                        firstName: nameParts[0],
                        lastName: nameParts.slice(1).join(' '),
                        role,
                        phone: dbUser.phone,
                        driverProfileId: dbUser.driverProfile?.id,
                        driverProfile: dbUser.driverProfile,
                        fleetManagerId: dbUser.fleetManagerProfile?.id,
                    },
                });
            }
        }
    } catch (dbError: any) {
        console.error('Direct DB authentication error:', dbError?.message);
    }

    return res.status(401).json({
        message: 'Invalid email/phone or password.',
    });
}
