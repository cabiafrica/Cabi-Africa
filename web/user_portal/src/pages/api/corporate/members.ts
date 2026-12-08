import type { NextApiRequest, NextApiResponse } from 'next';
import {
    getPersistedMembers,
    invitePersistedMember,
    removePersistedMember,
    updatePersistedMember,
} from '@/lib/corporatePersistence';
import { authorizeCorporateAccess, requireAuth } from '@/lib/serverAuth';

const MAX_BULK_IMPORT = 50;

function resolveSiteOrigin(req: NextApiRequest): string {
    if (process.env.NEXT_PUBLIC_SITE_URL) {
        return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, '');
    }
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto = typeof protoHeader === 'string' && protoHeader ? protoHeader.split(',')[0].trim() : 'https';
    if (req.headers.host) {
        return `${proto}://${req.headers.host}`;
    }
    return 'https://cabi.africa';
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    const caller = requireAuth(req, res);
    if (!caller) return;

    const targetOrgId = authorizeCorporateAccess(caller, req, res);
    if (!targetOrgId) return;

    if (req.method === 'GET') {
        try {
            const members = await getPersistedMembers(targetOrgId);
            return res.status(200).json({ success: true, data: members });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to fetch team members' });
        }
    }

    if (req.method === 'POST') {
        try {
            const origin = resolveSiteOrigin(req);

            // Bulk import request
            if (req.body?.bulk === true && Array.isArray(req.body.members)) {
                const { members, invitedBy } = req.body;
                if (!members || members.length === 0) {
                    return res.status(400).json({ success: false, message: 'No employee records provided for import' });
                }
                if (members.length > MAX_BULK_IMPORT) {
                    return res.status(400).json({
                        success: false,
                        message: `Bulk import is limited to ${MAX_BULK_IMPORT} employees per batch`,
                    });
                }

                const existingMembers = await getPersistedMembers(targetOrgId);
                const seenEmails = new Set(existingMembers.map((m) => m.email.toLowerCase()));
                const added = [];
                let skipped = 0;
                const errors: string[] = [];

                for (const row of members) {
                    const rowName = typeof row?.fullName === 'string' ? row.fullName.trim() : '';
                    const rowEmail = typeof row?.email === 'string' ? row.email.trim().toLowerCase() : '';
                    const rowPhone = typeof row?.phone === 'string' ? row.phone.trim() : '';

                    if (!rowName || !rowEmail) {
                        errors.push(`Skipped incomplete employee row (${rowEmail || 'missing email'})`);
                        continue;
                    }
                    if (seenEmails.has(rowEmail)) {
                        skipped++;
                        continue;
                    }

                    try {
                        const { member } = await invitePersistedMember({
                            corporateAccountId: targetOrgId,
                            fullName: rowName,
                            email: rowEmail,
                            phone: rowPhone || '+254700000000',
                            role: row?.role === 'ADMIN' || row?.role === 'BILLING_LEAD' ? row.role : 'EMPLOYEE',
                            department: typeof row?.department === 'string' && row.department.trim() ? row.department.trim() : 'General',
                            invitedBy: invitedBy || caller.email || 'Company Admin',
                            inviteOrigin: origin,
                        });
                        seenEmails.add(rowEmail);
                        added.push(member);
                    } catch (err: any) {
                        errors.push(`Failed to import ${rowEmail}: ${err?.message || 'error'}`);
                    }
                }

                return res.status(201).json({
                    success: true,
                    message: `Successfully imported ${added.length} team members (${skipped} duplicates skipped)`,
                    data: {
                        addedCount: added.length,
                        skippedCount: skipped,
                        errors,
                        members: added,
                    },
                });
            }

            const { fullName, email, phone, role, department, invitedBy } = req.body ?? {};

            if (!fullName?.trim() || !email?.trim() || !phone?.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Full name, work email, and phone number are required',
                });
            }

            const { member, invite } = await invitePersistedMember({
                corporateAccountId: targetOrgId,
                fullName: fullName.trim(),
                email: email.trim(),
                phone: phone.trim(),
                role: role || 'EMPLOYEE',
                department: department || 'General',
                invitedBy: invitedBy || caller.email || 'Company Admin',
                inviteOrigin: origin,
            });

            const inviteUrl = `${origin}/corporate/join?token=${invite.token}`;

            return res.status(201).json({
                success: true,
                message: `Invitation generated for ${fullName}`,
                data: {
                    member,
                    invite,
                    inviteUrl,
                },
            });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to invite team member' });
        }
    }

    if (req.method === 'PATCH') {
        try {
            const { memberId, updates } = req.body ?? {};
            if (!memberId) {
                return res.status(400).json({ success: false, message: 'memberId is required' });
            }

            const updated = await updatePersistedMember(targetOrgId, memberId, updates || {});
            if (!updated) {
                return res.status(404).json({ success: false, message: 'Member not found' });
            }

            return res.status(200).json({ success: true, data: updated });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to update member' });
        }
    }

    if (req.method === 'DELETE') {
        try {
            const { memberId } = req.body ?? {};
            if (!memberId) {
                return res.status(400).json({ success: false, message: 'memberId is required' });
            }

            const success = await removePersistedMember(targetOrgId, memberId);
            return res.status(200).json({ success, message: 'Member removed from corporate profile' });
        } catch (error: any) {
            return res.status(500).json({ success: false, message: 'Failed to remove member' });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
