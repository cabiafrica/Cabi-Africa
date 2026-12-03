import type { NextApiRequest, NextApiResponse } from 'next';
import { verifyStoredOtp } from '@/lib/otpService';
import { applyCorsHeaders } from '@/lib/serverAuth';
import { enforceRateLimit, normalizeEmail, normalizePhone } from '@/lib/registrationSecurity';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'auth-verify-otp', 10, 15 * 60 * 1000)) {
        return;
    }

    const { identifier, code, purpose = 'registration' } = req.body ?? {};
    const rawId = typeof identifier === 'string' ? identifier.trim() : '';
    const cleanCode = typeof code === 'string' ? code.trim() : '';

    if (!rawId || !cleanCode) {
        return res.status(400).json({ verified: false, message: 'Identifier and OTP code are required.' });
    }

    if (!/^\d{6}$/.test(cleanCode)) {
        return res.status(400).json({ verified: false, message: 'Verification code must be a 6-digit number.' });
    }

    const normalizedIdentifier = rawId.includes('@') ? normalizeEmail(rawId) : normalizePhone(rawId);

    try {
        const valid = await verifyStoredOtp(normalizedIdentifier, String(purpose), cleanCode, false);
        if (!valid) {
            return res.status(400).json({ verified: false, message: 'Invalid or expired verification code.' });
        }

        return res.status(200).json({ verified: true, message: 'OTP verified successfully.' });
    } catch (error: any) {
        console.error('verify-otp error:', error?.message || error);
        return res.status(503).json({
            verified: false,
            message: 'Verification service is temporarily unavailable. Please try again shortly.',
        });
    }
}
