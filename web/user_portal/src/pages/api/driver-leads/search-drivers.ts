import type { NextApiRequest, NextApiResponse } from 'next';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import { searchRegisteredDrivers } from '@/lib/driverGroupInviteService';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, error: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    if (!enforceRateLimit(req, res, 'driver-group-search', 30, 15 * 60 * 1000)) {
        return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
        return res.status(400).json({
            success: false,
            error: 'Enter at least 2 characters (Driver ID, phone number, email, license number, or name).',
        });
    }

    if (q.length > 100) {
        return res.status(400).json({
            success: false,
            error: 'Search query is too long.',
        });
    }

    try {
        const drivers = await searchRegisteredDrivers(q);
        return res.status(200).json({
            success: true,
            drivers,
        });
    } catch (error: any) {
        console.error('Driver search error:', error?.message || error);
        return res.status(503).json({
            success: false,
            error: 'Driver search service is temporarily unavailable. Please try again shortly.',
        });
    }
}
