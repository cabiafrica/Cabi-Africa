import type { NextApiRequest, NextApiResponse } from 'next';
import { getPersistedTrips, updatePersistedTripReview } from '@/lib/corporatePersistence';
import { authorizeCorporateAccess, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    const caller = requireAuth(req, res);
    if (!caller) return;

    const targetOrgId = authorizeCorporateAccess(caller, req, res);
    if (!targetOrgId) return;

    if (req.method === 'GET') {
        try {
            const trips = await getPersistedTrips(targetOrgId);
            return res.status(200).json({ success: true, data: trips });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to fetch corporate trips' });
        }
    }

    if (req.method === 'PATCH') {
        try {
            const { tripId, status, reviewedBy } = req.body ?? {};
            if (!tripId || (status !== 'APPROVED' && status !== 'FLAGGED')) {
                return res.status(400).json({
                    success: false,
                    message: 'tripId and status (APPROVED | FLAGGED) are required',
                });
            }

            const updatedTrip = await updatePersistedTripReview(
                targetOrgId,
                tripId,
                status,
                reviewedBy || caller.email || 'Company Admin'
            );

            if (!updatedTrip) {
                return res.status(404).json({ success: false, message: 'Trip not found' });
            }

            return res.status(200).json({
                success: true,
                message: `Trip review status updated to ${status}`,
                data: updatedTrip,
            });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to update trip review' });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
