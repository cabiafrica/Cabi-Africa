import nodemailer from 'nodemailer';
import * as jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

const OTP_TTL_MS = 10 * 60 * 1000;
const memoryOtpStore = new Map<string, { code: string; expiresAt: number }>();

function getJwtSecret(): string {
    return (
        process.env.JWT_SECRET ||
        (process.env.NODE_ENV !== 'production' ? 'dev-only-jwt-secret-do-not-use-in-prod' : '')
    );
}

export async function sendEmailMessage(params: {
    to: string;
    subject: string;
    html: string;
    text?: string;
    attachments?: Array<{ filename: string; content: string; contentType?: string }>;
}): Promise<{ delivered: boolean; mode: 'smtp' | 'sandbox' }> {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM || 'CABI Africa <no-reply@cabi.africa>';

    if (!host || !user || !pass) {
        if (process.env.NODE_ENV === 'production') {
            console.warn(`[Email Not Configured] SMTP_* missing; skipped live email to ${params.to} (content redacted).`);
            return { delivered: false, mode: 'sandbox' };
        }
        console.log(`[Email Sandbox] To: ${params.to} | Subject: ${params.subject}\n${params.text || ''}`);
        return { delivered: true, mode: 'sandbox' };
    }

    const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        family: 4,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
    } as any);

    await transporter.sendMail({
        from,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
        attachments: params.attachments,
    });

    return { delivered: true, mode: 'smtp' };
}

export function formatToE164(phone: string): string {
    const clean = phone.trim().replace(/[\s-]/g, '');
    if (clean.startsWith('0')) {
        return `+254${clean.slice(1)}`;
    }
    if (clean.startsWith('254')) {
        return `+${clean}`;
    }
    if (!clean.startsWith('+')) {
        return `+${clean}`;
    }
    return clean;
}

export async function sendSmsMessage(
    phone: string,
    message: string
): Promise<{ delivered: boolean; mode: 'africastalking' | 'sandbox' }> {
    const username = process.env.AT_USERNAME;
    const apiKey = process.env.AT_API_KEY;
    const senderId = process.env.AT_SENDER_ID;
    const formattedPhone = formatToE164(phone);

    if (!username || !apiKey) {
        if (process.env.NODE_ENV === 'production') {
            console.warn(`[SMS Not Configured] AT_USERNAME/AT_API_KEY missing; skipped live SMS to ${formattedPhone} (content redacted).`);
            return { delivered: false, mode: 'sandbox' };
        }
        console.log(`[SMS Sandbox] To: ${formattedPhone} | Message: ${message}`);
        return { delivered: true, mode: 'sandbox' };
    }

    const isSandbox = username.toLowerCase() === 'sandbox';
    const endpoint = isSandbox
        ? 'https://api.sandbox.africastalking.com/version1/messaging'
        : 'https://api.africastalking.com/version1/messaging';

    const sendAttempt = async (withSender: boolean) => {
        const body = new URLSearchParams({
            username,
            to: formattedPhone,
            message,
        });
        if (withSender && senderId && !isSandbox) {
            body.append('from', senderId);
        }

        return await fetch(endpoint, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded',
                apiKey,
            },
            body: body.toString(),
        });
    };

    let res = await sendAttempt(Boolean(senderId));

    // If sender ID was rejected, retry immediately without 'from'
    if (!res.ok && senderId) {
        console.warn(`[Africa's Talking] Initial SMS with senderId '${senderId}' returned ${res.status}. Retrying without sender ID...`);
        res = await sendAttempt(false);
    }

    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn('[Africa\'s Talking SMS] Failed:', res.status, errText);
        return { delivered: false, mode: 'sandbox' };
    }

    const json = await res.json().catch(() => ({}));
    console.log(`[Africa's Talking SMS] Sent to ${formattedPhone}:`, json);
    return { delivered: true, mode: 'africastalking' };
}

function safeCompareOtp(expected: string, provided: string): boolean {
    const a = Buffer.from(expected.trim());
    const b = Buffer.from(provided.trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function generateAndStoreOtp(identifier: string, purpose: string): Promise<string> {
    const code = String(crypto.randomInt(100000, 1000000));
    const key = `otp:${purpose}:${identifier.trim().toLowerCase()}`;
    const expiresAt = Date.now() + OTP_TTL_MS;
    const value = JSON.stringify({ code, expiresAt });

    try {
        await prisma.setting.upsert({
            where: { key },
            update: { value },
            create: { key, value },
        });
    } catch (err) {
        if (process.env.NODE_ENV !== 'production' || process.env.ALLOW_MEMORY_OTP_FALLBACK === 'true') {
            memoryOtpStore.set(key, { code, expiresAt });
        } else {
            throw err;
        }
    }

    return code;
}

export async function verifyStoredOtp(
    identifier: string,
    purpose: string,
    code: string,
    consume = true
): Promise<boolean> {
    const key = `otp:${purpose}:${identifier.trim().toLowerCase()}`;
    let parsed: { code: string; expiresAt: number } | null = null;

    try {
        const record = await prisma.setting.findUnique({ where: { key } });
        if (record) {
            parsed = (typeof record.value === 'string' ? JSON.parse(record.value) : record.value) as {
                code: string;
                expiresAt: number;
            };
        }
    } catch {
        // Fallback to memory store only if populated in non-prod/fallback mode
        parsed = null;
    }

    if (!parsed && (process.env.NODE_ENV !== 'production' || process.env.ALLOW_MEMORY_OTP_FALLBACK === 'true')) {
        const mem = memoryOtpStore.get(key);
        if (mem) {
            parsed = mem;
        }
    }

    if (!parsed) return false;

    try {
        if (Date.now() > parsed.expiresAt) {
            if (consume) {
                memoryOtpStore.delete(key);
                await prisma.setting.delete({ where: { key } }).catch(() => undefined);
            }
            return false;
        }
        const match = safeCompareOtp(parsed.code, code);
        if (match && consume) {
            memoryOtpStore.delete(key);
            await prisma.setting.delete({ where: { key } }).catch(() => undefined);
        }
        return match;
    } catch {
        return false;
    }
}

export function createPasswordResetToken(userId: string, email: string): string {
    const secret = getJwtSecret();
    if (!secret) throw new Error('JWT_SECRET is not configured');
    return jwt.sign({ sub: userId, email, purpose: 'password_reset' }, secret, { expiresIn: '1h' });
}

export function verifyPasswordResetToken(token: string): { sub: string; email: string } | null {
    const secret = getJwtSecret();
    if (!secret) return null;
    try {
        const decoded = jwt.verify(token, secret) as { sub: string; email: string; purpose?: string };
        if (decoded.purpose !== 'password_reset') return null;
        return { sub: decoded.sub, email: decoded.email };
    } catch {
        return null;
    }
}
