import type { NextApiRequest, NextApiResponse } from 'next';
import { applyCorsHeaders } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';

/**
 * Proxies /api/auth/register to unified auth-gateway so all registration
 * enforces identical validation, OTP dispatch, and role isolation.
 */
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

    const gatewayBase = (
        process.env.AUTH_GATEWAY_URL ||
        process.env.BACKEND_URL ||
        'http://auth-gateway:3030'
    ).replace(/\/+$/, '');
    const targetUrl = gatewayBase.endsWith('/api')
        ? `${gatewayBase}/auth/register`
        : `${gatewayBase}/api/auth/register`;

    try {
        const upstream = await fetch(targetUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(req.body ?? {}),
            signal: AbortSignal.timeout(12000),
        });

        const text = await upstream.text();
        try {
            return res.status(upstream.status).json(JSON.parse(text));
        } catch {
            return res.status(upstream.status).send(text);
        }
    } catch (error: any) {
        console.error('auth-gateway register proxy error:', error?.message || error);
        return res.status(503).json({
            message: 'Registration service is temporarily unavailable. Please try again shortly.',
        });
    }
}
