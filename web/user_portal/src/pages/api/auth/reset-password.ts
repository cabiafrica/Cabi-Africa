import type { NextApiRequest, NextApiResponse } from 'next';
import * as bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { verifyPasswordResetToken, verifyStoredOtp } from '@/lib/otpService';
import { applyCorsHeaders } from '@/lib/serverAuth';
import { enforceRateLimit, normalizePhone, validateStrongPassword } from '@/lib/registrationSecurity';

const consumedResetTokens = new Set<string>();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'auth-reset-password', 8, 15 * 60 * 1000)) {
        return;
    }

    const { token, identifier, otp, password } = req.body ?? {};
    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
        return res.status(400).json({ message: pwCheck.message });
    }

    try {
        let userId: string | null = null;
        let tokenDigest: string | null = null;

        if (token && typeof token === 'string') {
            tokenDigest = crypto.createHash('sha256').update(token).digest('hex');
            if (consumedResetTokens.has(tokenDigest)) {
                return res.status(400).json({ message: 'This reset link has already been used. Please request a new one.' });
            }

            const decoded = verifyPasswordResetToken(token);
            if (!decoded) {
                return res.status(400).json({ message: 'Reset link is invalid or has expired. Please request a new one.' });
            }

            // Also check persisted replay marker if DB is available
            const replayKey = `used_reset_token:${tokenDigest.slice(0, 32)}`;
            const usedRecord = await prisma.setting.findUnique({ where: { key: replayKey } }).catch(() => null);
            if (usedRecord) {
                consumedResetTokens.add(tokenDigest);
                return res.status(400).json({ message: 'This reset link has already been used. Please request a new one.' });
            }

            userId = decoded.sub;
        } else if (identifier && otp) {
            const clean = String(identifier).trim();
            const normalizedPhone = normalizePhone(clean);
            const cleanOtp = String(otp).trim();
            if (!/^\d{6}$/.test(cleanOtp)) {
                return res.status(400).json({ message: 'Invalid or expired OTP code.' });
            }

            const user = await prisma.user.findFirst({
                where: {
                    OR: [
                        { email: clean.toLowerCase() },
                        { phone: clean },
                        ...(normalizedPhone && normalizedPhone !== clean ? [{ phone: normalizedPhone }] : []),
                    ],
                },
            });
            if (!user) {
                return res.status(400).json({ message: 'Invalid verification code or account.' });
            }
            const validOtp = await verifyStoredOtp(user.email, 'password_reset', cleanOtp, true);
            if (!validOtp) {
                return res.status(400).json({ message: 'Invalid or expired OTP code.' });
            }
            userId = user.id;
        } else {
            return res.status(400).json({ message: 'A valid reset token or OTP code is required.' });
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        await prisma.user.update({
            where: { id: userId },
            data: { password: hashedPassword },
        });

        if (tokenDigest) {
            consumedResetTokens.add(tokenDigest);
            if (consumedResetTokens.size > 2000) consumedResetTokens.clear();
            const replayKey = `used_reset_token:${tokenDigest.slice(0, 32)}`;
            await prisma.setting
                .upsert({
                    where: { key: replayKey },
                    update: { value: new Date().toISOString() },
                    create: { key: replayKey, value: new Date().toISOString() },
                })
                .catch(() => undefined);
        }

        return res.status(200).json({
            success: true,
            message: 'Your password has been reset successfully. You can now sign in.',
        });
    } catch (error: any) {
        console.error('reset-password error:', error?.message || error);
        return res.status(503).json({
            message: 'Password reset service is temporarily unavailable. Please try again shortly.',
        });
    }
}
