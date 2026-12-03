import type { NextApiRequest, NextApiResponse } from 'next';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit, maskEmail } from '@/lib/registrationSecurity';
import {
    getDriverGroupInvitation,
    respondToDriverGroupInvitation,
} from '@/lib/driverGroupInviteService';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
        return;
    }

    const { token } = req.query;
    if (typeof token !== 'string' || !token.trim() || token.length > 128) {
        return res.status(400).json({ success: false, message: 'Invitation token is required.' });
    }

    if (req.method === 'GET') {
        if (!enforceRateLimit(req, res, 'driver-group-invite-get', 20, 15 * 60 * 1000)) {
            return;
        }
        try {
            const invite = await getDriverGroupInvitation(token.trim());
            if (!invite) {
                return res.status(404).json({
                    success: false,
                    message: 'Driver group invitation not found or expired.',
                });
            }

            return res.status(200).json({
                success: true,
                data: {
                    id: invite.id,
                    groupId: invite.groupId,
                    groupName: invite.groupName,
                    organizationType: invite.organizationType,
                    invitedByName: invite.invitedByName,
                    driverName: invite.driverName,
                    driverEmail: maskEmail(invite.driverEmail),
                    status: invite.status,
                    createdAt: invite.createdAt,
                    expiresAt: invite.expiresAt,
                },
            });
        } catch (error: any) {
            console.error('Fetch driver group invite error:', error?.message || error);
            return res.status(503).json({ success: false, message: 'Unable to load invitation right now.' });
        }
    }

    if (req.method === 'POST') {
        if (!enforceRateLimit(req, res, 'driver-group-invite-respond', 10, 15 * 60 * 1000)) {
            return;
        }

        // Driver MUST authenticate before accepting or declining
        const caller = requireAuth(req, res);
        if (!caller) {
            return;
        }

        const rawAction = String(req.body?.action || 'accept').trim().toLowerCase();
        if (rawAction !== 'accept' && rawAction !== 'decline') {
            return res.status(400).json({
                success: false,
                message: 'Invalid action. Allowed actions: accept, decline.',
            });
        }

        try {
            const result = await respondToDriverGroupInvitation({
                token: token.trim(),
                callerUserId: caller.sub || caller.id || '',
                callerEmail: caller.email,
                action: rawAction,
            });

            if (!result.ok) {
                return res.status(result.status).json({
                    success: false,
                    message: result.message,
                });
            }

            return res.status(200).json({
                success: true,
                message: result.message,
                data: result.invite
                    ? {
                          groupId: result.invite.groupId,
                          groupName: result.invite.groupName,
                          status: result.invite.status,
                          respondedAt: result.invite.respondedAt,
                      }
                    : undefined,
            });
        } catch (error: any) {
            console.error('Respond driver group invite error:', error?.message || error);
            return res.status(503).json({
                success: false,
                message: 'Unable to process invitation response right now.',
            });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
