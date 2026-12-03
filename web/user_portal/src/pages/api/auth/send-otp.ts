import type { NextApiRequest, NextApiResponse } from 'next';
import { generateAndStoreOtp, sendEmailMessage, sendSmsMessage } from '@/lib/otpService';
import { applyCorsHeaders } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    isValidEmail,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
} from '@/lib/registrationSecurity';

const ALLOWED_PURPOSES = new Set(['registration', 'login', 'password_reset', 'verification']);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'auth-send-otp', 5, 15 * 60 * 1000)) {
        return;
    }

    const { email, phone, purpose = 'registration' } = req.body ?? {};
    const normalizedEmail = normalizeEmail(email);
    const normalizedPhone = normalizePhone(phone);
    const cleanPurpose = ALLOWED_PURPOSES.has(String(purpose)) ? String(purpose) : 'registration';

    if (!normalizedEmail && !normalizedPhone) {
        return res.status(400).json({ message: 'A valid email or phone number is required to send OTP.' });
    }

    if (normalizedEmail && !isValidEmail(normalizedEmail)) {
        return res.status(400).json({ message: 'Please enter a valid email address.' });
    }

    if (normalizedPhone && !isValidPhone(normalizedPhone)) {
        return res.status(400).json({ message: 'Please enter a valid international phone number (e.g. +2547XXXXXXXX).' });
    }

    try {
        const primaryIdentifier = normalizedPhone || normalizedEmail;
        const code = await generateAndStoreOtp(primaryIdentifier, cleanPurpose);
        const channels: string[] = [];

        if (normalizedPhone) {
            await sendSmsMessage(
                normalizedPhone,
                `Your CABI Africa verification code is ${code}. It expires in 10 minutes.`
            );
            channels.push('sms');
        }

        if (normalizedEmail) {
            await sendEmailMessage({
                to: normalizedEmail,
                subject: 'Your CABI Africa Verification Code',
                text: `Your CABI Africa verification code is ${code}. Valid for 10 minutes.`,
                html: `<div style="font-family:sans-serif;padding:24px;background:#0a0a0c;color:#f8fafc;border-radius:12px;">
                    <h2 style="color:#d4af37;margin:0 0 12px;">CABI Africa Verification</h2>
                    <p>Use the 6-digit code below to verify your account:</p>
                    <div style="font-size:32px;font-weight:900;letter-spacing:6px;color:#d4af37;margin:16px 0;">${code}</div>
                    <p style="font-size:12px;color:#94a3b8;">This code expires in 10 minutes.</p>
                </div>`,
            });
            channels.push('email');
        }

        return res.status(200).json({
            sent: true,
            channels,
            message: `Verification code sent via ${channels.join(' and ')}.`,
            ...(process.env.NODE_ENV !== 'production' ? { devOtp: code } : {}),
        });
    } catch (error: any) {
        console.error('send-otp error:', error?.message || error);
        // Never leak internal database or infrastructure details to clients
        return res.status(503).json({
            message: 'Verification service is temporarily unavailable. Please try again shortly.',
        });
    }
}
