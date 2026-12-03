import type { NextApiRequest, NextApiResponse } from 'next';
import crypto from 'crypto';

interface RateLimitEntry {
    count: number;
    resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
const MAX_RATE_LIMIT_KEYS = 5000;

export function resetRateLimitsForTest(): void {
    rateLimitStore.clear();
}

export function getClientIp(req: NextApiRequest): string {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
        return xff.split(',')[0].trim();
    }
    if (Array.isArray(xff) && xff[0]) {
        return xff[0].split(',')[0].trim();
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
        return realIp.trim();
    }
    return req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(
    bucket: string,
    key: string,
    maxRequests: number,
    windowMs: number
): { allowed: boolean; retryAfterSec: number; remaining: number } {
    const now = Date.now();
    if (rateLimitStore.size > MAX_RATE_LIMIT_KEYS) {
        for (const [k, entry] of rateLimitStore.entries()) {
            if (entry.resetAt <= now) {
                rateLimitStore.delete(k);
            }
        }
    }

    const storeKey = `${bucket}:${key}`;
    const existing = rateLimitStore.get(storeKey);

    if (!existing || existing.resetAt <= now) {
        rateLimitStore.set(storeKey, { count: 1, resetAt: now + windowMs });
        return {
            allowed: true,
            retryAfterSec: Math.ceil(windowMs / 1000),
            remaining: Math.max(0, maxRequests - 1),
        };
    }

    if (existing.count >= maxRequests) {
        return {
            allowed: false,
            retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
            remaining: 0,
        };
    }

    existing.count += 1;
    return {
        allowed: true,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
        remaining: Math.max(0, maxRequests - existing.count),
    };
}

export function enforceRateLimit(
    req: NextApiRequest,
    res: NextApiResponse,
    bucket: string,
    maxRequests: number,
    windowMs: number,
    extraKey?: string
): boolean {
    const ip = getClientIp(req);
    const key = extraKey ? `${ip}:${extraKey.toLowerCase()}` : ip;
    const result = checkRateLimit(bucket, key, maxRequests, windowMs);
    if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        res.status(429).json({
            success: false,
            error: 'Too many registration attempts. Please wait and try again.',
            message: 'Too many registration attempts. Please wait and try again.',
        });
        return false;
    }
    return true;
}

export function normalizeEmail(email: unknown): string {
    return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

const EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function isValidEmail(email: string): boolean {
    if (!email || email.length > 254) return false;
    return EMAIL_REGEX.test(email);
}

export function normalizePhone(phone: unknown): string {
    if (typeof phone !== 'string') return '';
    const cleaned = phone.trim().replace(/[\s\-().]/g, '');
    if (/^0[17]\d{8}$/.test(cleaned)) {
        return `+254${cleaned.slice(1)}`;
    }
    if (/^254[17]\d{8}$/.test(cleaned)) {
        return `+${cleaned}`;
    }
    return cleaned;
}

export function isValidPhone(phone: string): boolean {
    return /^\+\d{9,15}$/.test(phone);
}

export function validateStrongPassword(password: unknown): { valid: boolean; message?: string } {
    if (typeof password !== 'string' || password.length < 8) {
        return { valid: false, message: 'Password must be at least 8 characters long.' };
    }
    if (password.length > 128) {
        return { valid: false, message: 'Password must not exceed 128 characters.' };
    }
    if (!/[a-z]/.test(password)) {
        return { valid: false, message: 'Password must contain at least one lowercase letter.' };
    }
    if (!/[A-Z]/.test(password)) {
        return { valid: false, message: 'Password must contain at least one uppercase letter.' };
    }
    if (!/\d/.test(password)) {
        return { valid: false, message: 'Password must contain at least one number.' };
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
        return { valid: false, message: 'Password must contain at least one special character.' };
    }
    return { valid: true };
}

export function isValidKraPin(pin: unknown): boolean {
    if (typeof pin !== 'string' || !pin.trim()) return true; // Optional
    return /^[AP]\d{9}[A-Z]$/i.test(pin.trim());
}

export function isSafeHttpUrl(rawUrl: unknown): boolean {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return true; // Optional
    try {
        const parsed = new URL(rawUrl.trim());
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

export function isSafeDocumentUrl(rawUrl: unknown): boolean {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return true; // Optional
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('..')) {
        return true;
    }
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

export function isValidHexColor(color: unknown): boolean {
    if (typeof color !== 'string' || !color.trim()) return true;
    return /^#[0-9a-fA-F]{6}$/.test(color.trim());
}

export function maskPhone(phone?: string): string | undefined {
    if (!phone) return undefined;
    const clean = phone.trim();
    if (clean.length <= 6) return '***';
    return `${clean.slice(0, 5)}****${clean.slice(-2)}`;
}

export function maskEmail(email?: string): string | undefined {
    if (!email) return undefined;
    const clean = email.trim().toLowerCase();
    const [local, domain] = clean.split('@');
    if (!local || !domain) return '***';
    if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
    return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function generateSecureOtp(): string {
    return String(crypto.randomInt(100000, 1000000));
}
