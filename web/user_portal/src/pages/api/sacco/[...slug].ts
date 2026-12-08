import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
        return;
    }

    const slug = Array.isArray(req.query.slug) ? req.query.slug : [String(req.query.slug || '')];

    if (slug[0] === 'health') {
        return res.status(200).json({ status: 'UP', service: 'sacco' });
    }

    const caller = requireAuth(req, res);
    if (!caller) return;

    const callerId = String(caller.sub || caller.id);
    const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(String(caller.role || '').toUpperCase());

    if (slug[0] === 'balance') {
        const requestedDriverId = String(req.query.driverId || callerId);
        try {
            const profile = await prisma.driverProfile.findFirst({
                where: { OR: [{ id: requestedDriverId }, { userId: requestedDriverId }] },
                include: { saccoLedger: true },
            });
            if (profile && !isAdmin && profile.userId !== callerId) {
                return res.status(403).json({ message: 'Forbidden: Cannot view another driver SACCO balance.' });
            }
            const totalSavings =
                profile?.saccoLedger?.reduce((sum, entry: any) => sum + Number(entry.amount || 0), 0) ?? 0;
            return res.status(200).json({
                driverId: requestedDriverId,
                balance: totalSavings,
                totalSavings,
                loanEligibility: totalSavings * 3,
                currency: 'KES',
            });
        } catch {
            return res.status(200).json({ driverId: requestedDriverId, balance: 0, totalSavings: 0, loanEligibility: 0, currency: 'KES' });
        }
    }

    if (slug[0] === 'transactions') {
        const requestedDriverId = String(req.query.driverId || callerId);
        try {
            const profile = await prisma.driverProfile.findFirst({
                where: { OR: [{ id: requestedDriverId }, { userId: requestedDriverId }] },
                include: { saccoLedger: { orderBy: { createdAt: 'desc' }, take: 50 } },
            });
            if (profile && !isAdmin && profile.userId !== callerId) {
                return res.status(403).json({ message: 'Forbidden: Cannot view another driver SACCO transactions.' });
            }
            return res.status(200).json(profile?.saccoLedger ?? []);
        } catch {
            return res.status(200).json([]);
        }
    }

    return res.status(200).json({ data: [] });
}
