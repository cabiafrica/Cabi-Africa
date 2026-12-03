import type { NextApiRequest, NextApiResponse } from 'next';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import {
    getDriverMembershipAndInvites,
    leaveCurrentDriverGroup,
} from '@/lib/driverGroupInviteService';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, DELETE, OPTIONS')) {
        return;
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const userId = caller.sub || caller.id || '';

    if (req.method === 'GET') {
        if (!enforceRateLimit(req, res, 'driver-group-membership-get', 30, 5 * 60 * 1000)) {
            return;
        }
        try {
            const data = await getDriverMembershipAndInvites({
                userId,
                email: caller.email,
            });
            return res.status(200).json({
                success: true,
                currentGroup: data.currentGroup,
                pendingInvitations: data.pendingInvitations.map((inv) => ({
                    id: inv.id,
                    token: inv.token,
                    groupId: inv.groupId,
                    groupName: inv.groupName,
                    organizationType: inv.organizationType,
                    invitedByName: inv.invitedByName,
                    status: inv.status,
                    createdAt: inv.createdAt,
                    expiresAt: inv.expiresAt,
                })),
            });
        } catch (error: any) {
            console.error('driver-groups/my-membership GET error:', error?.message || error);
            return res.status(503).json({
                success: false,
                message: 'Unable to load driver group membership right now.',
            });
        }
    }

    if (req.method === 'DELETE') {
        if (!enforceRateLimit(req, res, 'driver-group-leave', 10, 15 * 60 * 1000)) {
            return;
        }
        try {
            const result = await leaveCurrentDriverGroup({
                userId,
                email: caller.email,
            });
            return res.status(result.status).json({
                success: result.ok,
                message: result.message,
            });
        } catch (error: any) {
            console.error('driver-groups/my-membership DELETE error:', error?.message || error);
            return res.status(503).json({
                success: false,
                message: 'Unable to leave driver group right now.',
            });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
