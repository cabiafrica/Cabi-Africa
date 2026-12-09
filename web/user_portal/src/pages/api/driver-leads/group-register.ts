import type { NextApiRequest, NextApiResponse } from 'next';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    isValidEmail,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
} from '@/lib/registrationSecurity';
import {
    createDriverGroupInvitation,
    createDriverGroupRecord,
    resolveRegisteredDriver,
    ResolvedDriverRecord,
} from '@/lib/driverGroupInviteService';
import { sendEmailMessage, sendSmsMessage } from '@/lib/otpService';

interface GroupInviteRequest {
    organizationName: string;
    contactPerson: string;
    contactEmail: string;
    contactPhone: string;
    organizationType: string;
    referralCode?: string;
    driverProfileIds: string[];
    recaptchaToken?: string;
}

interface GroupRegistrationResponse {
    success: boolean;
    organizationId?: string;
    groupName?: string;
    invitedCount?: number;
    invitations?: Array<{
        driverProfileId: string;
        driverName: string;
        status: 'PENDING';
        inviteUrl: string;
        expiresAt: string;
    }>;
    message?: string;
    error?: string;
}

const MAX_DRIVERS_PER_GROUP = 50;
const ALLOWED_ORG_TYPES = new Set(['wealth_group', 'sacco', 'fleet', 'cooperative', 'other']);

async function verifyRecaptchaToken(token?: string): Promise<boolean> {
    const secret = process.env.RECAPTCHA_SECRET_KEY;
    if (!secret) {
        return true;
    }
    if (!token || typeof token !== 'string' || token.trim().length < 10) {
        return false;
    }
    try {
        const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `secret=${encodeURIComponent(secret)}&response=${encodeURIComponent(token)}`,
        });
        const data = await res.json();
        return Boolean(data?.success);
    } catch {
        return false;
    }
}

export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse<GroupRegistrationResponse>
) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({
            success: false,
            error: 'Method not allowed',
        });
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    if (!enforceRateLimit(req, res, 'driver-group-register', 5, 15 * 60 * 1000)) {
        return;
    }

    try {
        const rawBody: any = req.body ?? {};
        const orgSource =
            rawBody.organization && typeof rawBody.organization === 'object' ? rawBody.organization : rawBody;

        // Extract driverProfileIds (reject legacy raw driver registration objects)
        const rawDriverIds: unknown[] = Array.isArray(rawBody.driverProfileIds)
            ? rawBody.driverProfileIds
            : [];

        const data: GroupInviteRequest = {
            organizationName: orgSource.organizationName ?? rawBody.organizationName,
            contactPerson: orgSource.contactPerson ?? rawBody.contactPerson,
            contactEmail: orgSource.contactEmail ?? rawBody.contactEmail,
            contactPhone: orgSource.contactPhone ?? rawBody.contactPhone,
            organizationType: orgSource.organizationType ?? rawBody.organizationType,
            referralCode: orgSource.referralCode ?? rawBody.referralCode,
            driverProfileIds: rawDriverIds.map((id) => String(id || '').trim()).filter(Boolean),
            recaptchaToken: rawBody.recaptchaToken || '',
        };

        const orgName = typeof data.organizationName === 'string' ? data.organizationName.trim() : '';
        const contactPerson = typeof data.contactPerson === 'string' ? data.contactPerson.trim() : '';
        const contactEmail = normalizeEmail(data.contactEmail);
        const contactPhone = normalizePhone(data.contactPhone);
        const orgType = String(data.organizationType || 'other').trim().toLowerCase();

        if (!orgName || !contactPerson || !contactEmail || !contactPhone) {
            return res.status(400).json({
                success: false,
                error: 'Missing required organization information (name, contact person, email, and phone).',
            });
        }

        if (!isValidEmail(contactEmail)) {
            return res.status(400).json({
                success: false,
                error: 'Please provide a valid contact email address.',
            });
        }

        if (!isValidPhone(contactPhone)) {
            return res.status(400).json({
                success: false,
                error: 'Please provide a valid international contact phone number.',
            });
        }

        if (!ALLOWED_ORG_TYPES.has(orgType)) {
            return res.status(400).json({
                success: false,
                error: 'Invalid organization type. Allowed: wealth_group, sacco, fleet, cooperative, other.',
            });
        }

        if (data.driverProfileIds.length === 0) {
            return res.status(400).json({
                success: false,
                error: 'Please search and select at least one existing registered driver to invite.',
            });
        }

        if (data.driverProfileIds.length > MAX_DRIVERS_PER_GROUP) {
            return res.status(400).json({
                success: false,
                error: `A single group invitation batch cannot exceed ${MAX_DRIVERS_PER_GROUP} drivers.`,
            });
        }

        // Reject duplicate driver IDs within the submission
        const uniqueDriverIds = Array.from(new Set(data.driverProfileIds));
        if (uniqueDriverIds.length !== data.driverProfileIds.length) {
            return res.status(400).json({
                success: false,
                error: 'Duplicate drivers detected in your invitation list.',
            });
        }

        const recaptchaOk = await verifyRecaptchaToken(data.recaptchaToken);
        if (!recaptchaOk) {
            return res.status(400).json({
                success: false,
                error: 'Invalid or expired reCAPTCHA verification. Please try again.',
            });
        }

        // Verify every selected driver exists AND is NOT already in a group (max 1 group per driver)
        const resolvedDrivers: ResolvedDriverRecord[] = [];
        for (const driverProfileId of uniqueDriverIds) {
            const driver = await resolveRegisteredDriver(driverProfileId);
            if (!driver) {
                return res.status(404).json({
                    success: false,
                    error: `Driver (${driverProfileId}) is not registered on Cabi Africa. Drivers must register individually before being invited to a group.`,
                });
            }
            if (driver.driverGroupId) {
                return res.status(409).json({
                    success: false,
                    error: `${driver.fullName} already belongs to a driver group${driver.currentGroupName ? ` (${driver.currentGroupName})` : ''}. A driver cannot be in more than 1 group.`,
                });
            }
            resolvedDrivers.push(driver);
        }

        // Create the driver group (drivers are NOT assigned yet — they must accept their invitation!)
        const group = await createDriverGroupRecord({
            name: orgName.slice(0, 120),
            description: `${orgType.replace(/_/g, ' ')} managed by ${contactPerson} (${contactEmail})`,
        });

        const portalBaseUrl =
            process.env.NEXT_PUBLIC_PORTAL_URL ||
            (process.env.NODE_ENV === 'production' ? 'https://cabi.africa' : 'http://localhost:3000');

        const invitations = [];
        for (const driver of resolvedDrivers) {
            const invite = await createDriverGroupInvitation({
                groupId: group.id,
                groupName: group.name,
                organizationType: orgType,
                invitedByName: contactPerson,
                invitedByEmail: contactEmail,
                driver,
            });

            const inviteUrl = `${portalBaseUrl}/drivers/groups/invite/${invite.token}`;

            // Dispatch best-effort invitation notifications so the driver can review & accept
            if (driver.email) {
                await sendEmailMessage({
                    to: driver.email,
                    subject: `Invitation to join ${group.name} on Cabi Africa`,
                    text: `${contactPerson} invited you to join ${group.name}. Review and accept your invitation here: ${inviteUrl}. Note: You can only belong to 1 driver group at a time.`,
                    html: `<div style="font-family:sans-serif;padding:24px;background:#0a0a0c;color:#f8fafc;border-radius:12px;">
                        <h2 style="color:#d4af37;margin:0 0 12px;">Driver Group Invitation</h2>
                        <p><strong>${contactPerson}</strong> invited you to join <strong>${group.name}</strong> on Cabi Africa.</p>
                        <p style="font-size:13px;color:#cbd5e1;">Membership is optional and requires your confirmation. Note that each driver can belong to at most 1 group.</p>
                        <p style="margin:20px 0;"><a href="${inviteUrl}" style="background:#d4af37;color:#000;padding:12px 24px;border-radius:8px;font-weight:bold;text-decoration:none;">Review &amp; Accept Invitation</a></p>
                    </div>`,
                }).catch(() => undefined);
            }
            if (driver.phone) {
                await sendSmsMessage(
                    driver.phone,
                    `CABI Africa: ${contactPerson} invited you to join ${group.name}. Review & accept: ${inviteUrl}`
                ).catch(() => undefined);
            }

            invitations.push({
                driverProfileId: driver.driverProfileId,
                driverName: driver.fullName,
                status: 'PENDING' as const,
                inviteUrl,
                expiresAt: invite.expiresAt,
            });
        }

        return res.status(201).json({
            success: true,
            organizationId: group.id,
            groupName: group.name,
            invitedCount: invitations.length,
            invitations,
            message: `Group "${group.name}" created and ${invitations.length} invitation(s) sent. Drivers will join once they accept.`,
        });
    } catch (error: any) {
        console.error('Group registration error:', error?.message || error);
        return res.status(503).json({
            success: false,
            error: 'Group invitation service is temporarily unavailable. Please try again shortly.',
        });
    }
}
