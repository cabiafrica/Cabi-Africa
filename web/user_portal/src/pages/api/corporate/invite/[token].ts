import type { NextApiRequest, NextApiResponse } from 'next';
import { acceptPersistedInvite, getPersistedInviteByToken } from '@/lib/corporatePersistence';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit, maskPhone } from '@/lib/registrationSecurity';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
        return;
    }

    const { token } = req.query;

    if (typeof token !== 'string' || !token || token.length > 128) {
        return res.status(400).json({ success: false, message: 'Invite token is required' });
    }

    if (req.method === 'GET') {
        if (!enforceRateLimit(req, res, 'corporate-invite-get', 20, 15 * 60 * 1000)) {
            return;
        }
        try {
            const data = await getPersistedInviteByToken(token);
            if (!data) {
                return res.status(404).json({
                    success: false,
                    message: 'Invitation not found or has already been accepted/expired',
                });
            }

            return res.status(200).json({
                success: true,
                data: {
                    companyName: data.account.companyName,
                    city: data.account.city,
                    country: data.account.country,
                    email: data.invite.email,
                    phone: maskPhone(data.invite.phone),
                    role: data.invite.role,
                    department: data.invite.department,
                    expiresAt: data.invite.expiresAt,
                },
            });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Error checking invitation' });
        }
    }

    if (req.method === 'POST') {
        if (!enforceRateLimit(req, res, 'corporate-invite-accept', 10, 15 * 60 * 1000)) {
            return;
        }

        // Require authenticated caller; never trust unauthenticated req.body.userId
        const caller = requireAuth(req, res);
        if (!caller) {
            return;
        }

        try {
            const inviteLookup = await getPersistedInviteByToken(token);
            if (!inviteLookup) {
                return res.status(400).json({
                    success: false,
                    message: 'Unable to accept invitation. Token may be invalid, expired, or already used.',
                });
            }

            const callerRole = (caller.role || '').toUpperCase();
            const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
            const callerEmail = (caller.email || '').trim().toLowerCase();

            if (!isAdmin && (!callerEmail || callerEmail !== inviteLookup.invite.email.toLowerCase())) {
                return res.status(403).json({
                    success: false,
                    message: 'This invitation was issued to a different email address. Please sign in with the invited account.',
                });
            }

            const acceptedMember = await acceptPersistedInvite(
                token,
                caller.sub || caller.id || '',
                isAdmin ? undefined : callerEmail
            );

            if (!acceptedMember) {
                return res.status(400).json({
                    success: false,
                    message: 'Unable to accept invitation. Token may be invalid, expired, or already used.',
                });
            }

            return res.status(200).json({
                success: true,
                message: 'Invitation accepted! You are now linked to your company’s corporate travel account.',
                data: acceptedMember,
            });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Error accepting invitation' });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
