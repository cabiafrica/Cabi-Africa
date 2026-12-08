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

    // Bridge mobile & PWA OTP verification requests ({ phone/email, otpCode }) to auth-gateway
    if (req.body && typeof req.body.otpCode === 'string' && !req.body.code) {
        const gatewayBase = (process.env.AUTH_GATEWAY_URL || 'http://auth-gateway:3030').replace(/\/$/, '');
        try {
            const upstream = await fetch(`${gatewayBase}/api/auth/verify-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    phone: req.body.phone,
                    email: req.body.email,
                    identifier: req.body.identifier,
                    otpCode: String(req.body.otpCode).trim(),
                }),
            });
            const text = await upstream.text();
            try {
                return res.status(upstream.status).json(JSON.parse(text));
            } catch {
                return res.status(upstream.status).send(text);
            }
        } catch (error: any) {
            console.error('auth-gateway verify-otp proxy error:', error?.message || error);
            return res.status(503).json({
                verified: false,
                message: 'Authentication service is temporarily unavailable. Please try again shortly.',
            });
        }
    }

    const { identifier, email, phone, code, purpose = 'registration' } = req.body ?? {};
    const rawId = typeof identifier === 'string' ? identifier.trim() : '';
    const cleanCode = typeof code === 'string' ? code.trim() : '';
    const normalizedEmail = typeof email === 'string' && email.trim() ? normalizeEmail(email) : '';
    const normalizedPhone = typeof phone === 'string' && phone.trim() ? normalizePhone(phone) : '';

    if ((!rawId && !normalizedEmail && !normalizedPhone) || !cleanCode) {
        return res.status(400).json({ verified: false, message: 'Identifier and OTP code are required.' });
    }

    if (!/^\d{6}$/.test(cleanCode)) {
        return res.status(400).json({ verified: false, message: 'Verification code must be a 6-digit number.' });
    }

    const candidates = Array.from(
        new Set(
            [
                rawId ? (rawId.includes('@') ? normalizeEmail(rawId) : normalizePhone(rawId)) : '',
                normalizedEmail,
                normalizedPhone,
            ].filter(Boolean)
        )
    );

    try {
        let valid = false;
        for (const candidate of candidates) {
            if (await verifyStoredOtp(candidate, String(purpose), cleanCode, false)) {
                valid = true;
                break;
            }
        }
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
