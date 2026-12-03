import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';

const ELEVATED_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'DISPATCHER']);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
        return;
    }

    const slug = Array.isArray(req.query.slug) ? req.query.slug : [String(req.query.slug || '')];

    // /api/dispatch/drivers/:driverId/status
    if (slug[0] === 'drivers' && slug[1] && slug[2] === 'status' && req.method === 'GET') {
        const caller = requireAuth(req, res);
        if (!caller) return;
        const driverId = slug[1];
        try {
            const profile = await prisma.driverProfile.findFirst({
                where: { OR: [{ id: driverId }, { userId: driverId }] },
            });
            return res.status(200).json({ isOnline: profile?.isOnline ?? false });
        } catch {
            return res.status(503).json({ message: 'Unable to fetch driver status.' });
        }
    }

    // /api/dispatch/drivers/:driverId/toggle-status
    if (slug[0] === 'drivers' && slug[1] && slug[2] === 'toggle-status' && req.method === 'POST') {
        if (!enforceRateLimit(req, res, 'dispatch-toggle-status', 30, 5 * 60 * 1000)) {
            return;
        }
        const caller = requireAuth(req, res);
        if (!caller) return;

        const driverId = slug[1];
        const isOnline = Boolean(req.body?.isOnline);
        const callerRole = (caller.role || '').toUpperCase();
        const isElevated = ELEVATED_ROLES.has(callerRole);

        try {
            const profile = await prisma.driverProfile.findFirst({
                where: { OR: [{ id: driverId }, { userId: driverId }] },
            });
            if (!profile) {
                return res.status(404).json({ message: 'Driver profile not found.' });
            }
            if (!isElevated && profile.userId !== caller.sub && profile.userId !== caller.id) {
                return res.status(403).json({ message: 'Forbidden: you can only change your own online status.' });
            }
            const updated = await prisma.driverProfile.update({
                where: { id: profile.id },
                data: { isOnline },
            });
            return res.status(200).json({ isOnline: updated.isOnline });
        } catch (err: any) {
            console.warn('toggle-status error:', err?.message || err);
            return res.status(503).json({ message: 'Unable to update driver status right now.' });
        }
    }

    // /api/dispatch/drivers/:driverId/location
    if (slug[0] === 'drivers' && slug[1] && slug[2] === 'location' && req.method === 'POST') {
        if (!enforceRateLimit(req, res, 'dispatch-location', 120, 5 * 60 * 1000)) {
            return;
        }
        const caller = requireAuth(req, res);
        if (!caller) return;

        const driverId = slug[1];
        const lat = Number(req.body?.lat);
        const lng = Number(req.body?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return res.status(400).json({ message: 'Valid latitude (-90..90) and longitude (-180..180) are required.' });
        }

        const callerRole = (caller.role || '').toUpperCase();
        const isElevated = ELEVATED_ROLES.has(callerRole);

        try {
            const profile = await prisma.driverProfile.findFirst({
                where: { OR: [{ id: driverId }, { userId: driverId }] },
            });
            if (!profile) {
                return res.status(404).json({ message: 'Driver profile not found.' });
            }
            if (!isElevated && profile.userId !== caller.sub && profile.userId !== caller.id) {
                return res.status(403).json({ message: 'Forbidden: you can only update your own GPS location.' });
            }
            await prisma.driverProfile.update({
                where: { id: profile.id },
                data: { currentLocation: { lat, lng, updatedAt: new Date().toISOString() } },
            });
            return res.status(200).json({ success: true });
        } catch (err: any) {
            console.warn('driver location update error:', err?.message || err);
            return res.status(503).json({ message: 'Unable to update driver location right now.' });
        }
    }

    return res.status(404).json({ message: 'Dispatch endpoint not found.' });
}
