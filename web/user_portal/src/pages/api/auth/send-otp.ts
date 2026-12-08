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
        // Issue strictly channel-bound OTPs so a phone OTP is NEVER cross-delivered to an unverified email
        const channels: string[] = [];
        const deliveries: Promise<unknown>[] = [];
        let devCode: string | undefined;

        if (normalizedPhone) {
            const phoneCode = await generateAndStoreOtp(normalizedPhone, cleanPurpose);
            devCode = phoneCode;
            deliveries.push(
                sendSmsMessage(
                    normalizedPhone,
                    `Your CABI Africa verification code is ${phoneCode}. It expires in 10 minutes.`
                ).catch((err: any) => console.warn('send-otp SMS warning:', err?.message || err))
            );
            channels.push('sms');
        }

        if (normalizedEmail) {
            const emailCode = await generateAndStoreOtp(normalizedEmail, cleanPurpose);
            if (!devCode) devCode = emailCode;
            deliveries.push(
                sendEmailMessage({
                    to: normalizedEmail,
                    subject: 'Your CABI Africa Verification Code',
                    text: `Your CABI Africa verification code is ${emailCode}. Valid for 10 minutes.`,
                    html: `<div style="font-family:sans-serif;padding:24px;background:#0a0a0c;color:#f8fafc;border-radius:12px;">
                    <h2 style="color:#d4af37;margin:0 0 12px;">CABI Africa Verification</h2>
                    <p>Use the 6-digit code below to verify your account:</p>
                    <div style="font-size:32px;font-weight:900;letter-spacing:6px;color:#d4af37;margin:16px 0;">${emailCode}</div>
                    <p style="font-size:12px;color:#94a3b8;">This code expires in 10 minutes.</p>
                </div>`,
                }).catch((err: any) => console.warn('send-otp email warning:', err?.message || err))
            );
            channels.push('email');
        }

        // Bounded wait so slow SMTP/SMS gateways never hang the signup UI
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
            channels,
            message: `Verification code sent via ${channels.join(' and ')}.`,
            ...(process.env.NODE_ENV !== 'production' ? { devOtp: devCode } : {}),
        });
    } catch (error: any) {
        console.error('send-otp error:', error?.message || error);
        // Never leak internal database or infrastructure details to clients
        return res.status(503).json({
            message: 'Verification service is temporarily unavailable. Please try again shortly.',
        });
    }
}
