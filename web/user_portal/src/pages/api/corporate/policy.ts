import type { NextApiRequest, NextApiResponse } from 'next';
import { getPersistedPolicy, updatePersistedPolicy } from '@/lib/corporatePersistence';
import { authorizeCorporateAccess, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    const caller = requireAuth(req, res);
    if (!caller) return;

    const targetOrgId = authorizeCorporateAccess(caller, req, res);
    if (!targetOrgId) return;

    if (req.method === 'GET') {
        try {
            const policy = await getPersistedPolicy(targetOrgId);
            return res.status(200).json({ success: true, data: policy });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to fetch corporate policy' });
        }
    }

    if (req.method === 'PUT' || req.method === 'POST') {
        try {
            const updates = req.body ?? {};
            const updated = await updatePersistedPolicy(targetOrgId, updates);
            return res.status(200).json({
                success: true,
                message: 'Corporate ride policy updated successfully',
                data: updated,
            });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to update corporate policy' });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
