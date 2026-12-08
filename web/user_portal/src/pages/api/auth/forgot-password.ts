import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import {
    createPasswordResetToken,
    generateAndStoreOtp,
    sendEmailMessage,
    sendSmsMessage,
} from '@/lib/otpService';
import { applyCorsHeaders } from '@/lib/serverAuth';
import { enforceRateLimit, normalizePhone } from '@/lib/registrationSecurity';

const GENERIC_RESET_RESPONSE =
    'If an account matches that email or phone, a password reset link and OTP have been sent.';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'auth-forgot-password', 5, 15 * 60 * 1000)) {
        return;
    }

    const { identifier, email, phone } = req.body ?? {};
    const raw = identifier ?? email ?? phone;
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || clean.length > 254) {
        return res.status(400).json({ message: 'Please provide your email address or phone number.' });
    }

    const normalizedPhone = normalizePhone(clean);

    try {
        const user = await prisma.user.findFirst({
            where: {
                OR: [
                    { email: clean.toLowerCase() },
                    { phone: clean },
                    ...(normalizedPhone && normalizedPhone !== clean ? [{ phone: normalizedPhone }] : []),
                ],
            },
        });

        // Always return identical generic success message to prevent account enumeration
        if (!user) {
            return res.status(200).json({
                sent: true,
                message: GENERIC_RESET_RESPONSE,
            });
        }

        const token = createPasswordResetToken(user.id, user.email);
        const otp = await generateAndStoreOtp(user.email, 'password_reset');

        // Never trust req.headers.origin for password reset links (blocks Host/Origin poisoning)
        const baseUrl =
            process.env.NEXT_PUBLIC_SITE_URL ||
            (process.env.NODE_ENV === 'production' ? 'https://cabi.africa' : 'http://localhost:3000');
        const resetUrl = `${baseUrl.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(token)}`;

        const deliveries: Promise<unknown>[] = [];
        if (user.email) {
            deliveries.push(
                sendEmailMessage({
                    to: user.email,
                    subject: 'Reset Your CABI Africa Password',
                    text: `Reset your password using this link: ${resetUrl}\nOr use OTP code: ${otp} (valid for 10 minutes).`,
                    html: `<div style="font-family:sans-serif;padding:24px;background:#0a0a0c;color:#f8fafc;border-radius:12px;">
                    <h2 style="color:#d4af37;margin:0 0 12px;">Reset Your CABI Password</h2>
                    <p>Click the button below to set a new password (link expires in 1 hour):</p>
                    <p style="margin:20px 0;">
                        <a href="${resetUrl}" style="background:#d4af37;color:#0a0a0c;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:800;">
                            Reset Password
                        </a>
                    </p>
                    <p style="font-size:13px;color:#cbd5e1;">Or enter verification code: <strong style="color:#d4af37;">${otp}</strong></p>
                </div>`,
                }).catch((err: any) => console.warn('forgot-password email warning:', err?.message || err))
            );
        }

        if (user.phone) {
            deliveries.push(
                sendSmsMessage(
                    user.phone,
                    `CABI Africa password reset OTP: ${otp}. Valid for 10 minutes.`
                ).catch((err: any) => console.warn('forgot-password SMS warning:', err?.message || err))
            );
        }

        let dispatchTimer: NodeJS.Timeout | undefined;
        try {
            await Promise.race([
                Promise.allSettled(deliveries),
                new Promise<void>((resolve) => {
                    dispatchTimer = setTimeout(resolve, 2500);
                    dispatchTimer.unref?.();
                }),
            ]);
        } finally {
            if (dispatchTimer) clearTimeout(dispatchTimer);
        }

        return res.status(200).json({
            sent: true,
            message: GENERIC_RESET_RESPONSE,
            ...(process.env.NODE_ENV !== 'production' ? { devResetUrl: resetUrl, devOtp: otp } : {}),
        });
    } catch (error: any) {
        console.error('forgot-password error:', error?.message || error);
        return res.status(503).json({
            message: 'Password reset service is temporarily unavailable. Please try again shortly.',
        });
    }
}
