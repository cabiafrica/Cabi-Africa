import type { NextApiRequest, NextApiResponse } from 'next';
import { getPersistedOverview } from '@/lib/corporatePersistence';
import { authorizeCorporateAccess, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) return;

    const targetOrgId = authorizeCorporateAccess(caller, req, res);
    if (!targetOrgId) return;

    try {
        const stats = await getPersistedOverview(targetOrgId);
        if (!stats.account) {
            return res.status(404).json({ success: false, message: 'Corporate account not found' });
        }

        return res.status(200).json({
            success: true,
            data: stats,
        });
    } catch (error: any) {
        console.error('Error fetching corporate overview:', error);
        return res.status(500).json({ success: false, message: 'Failed to fetch corporate overview' });
    }
}
