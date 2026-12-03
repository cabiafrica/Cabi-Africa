import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import crypto from 'crypto';
import { applyCorsHeaders } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    isSafeHttpUrl,
    isValidEmail,
    isValidHexColor,
    normalizeEmail,
} from '@/lib/registrationSecurity';

interface OrgMember {
    name: string;
    contact: string;
    position: string;
    isDistressResponder?: boolean;
}

interface SubgroupConfig {
    name: string;
    features: string[];
}

interface OrgRegistrationRequest {
    orgName: string;
    email: string;
    bio: string;
    regNumber: string;
    website?: string;
    twitter?: string;
    facebook?: string;
    instagram?: string;
    linkedin?: string;
    primaryColor?: string;
    members: OrgMember[];
    subgroups?: SubgroupConfig[];
}

const MAX_ORG_MEMBERS = 25;
const MAX_ORG_SUBGROUPS = 20;

export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, error: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'org-register', 5, 15 * 60 * 1000)) {
        return;
    }

    try {
        const data: OrgRegistrationRequest = req.body ?? {};
        const orgName = typeof data.orgName === 'string' ? data.orgName.trim() : '';
        const email = normalizeEmail(data.email);
        const regNumber = typeof data.regNumber === 'string' ? data.regNumber.trim() : '';

        // Basic Organization Validation
        if (!orgName || !email || !regNumber) {
            return res.status(400).json({
                success: false,
                error: 'Missing required organization fields: orgName, email, or regNumber',
            });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({ success: false, error: 'Please provide a valid organization email address.' });
        }

        if (!isValidHexColor(data.primaryColor)) {
            return res.status(400).json({ success: false, error: 'Primary color must be a valid 6-digit hex color (e.g. #F59E0B).' });
        }

        // Validate URLs to prevent XSS/javascript:/data: injection
        const urlChecks: Array<[string, string | undefined]> = [
            ['website', data.website],
            ['twitter', data.twitter],
            ['facebook', data.facebook],
            ['instagram', data.instagram],
            ['linkedin', data.linkedin],
        ];
        for (const [label, val] of urlChecks) {
            if (val && !isSafeHttpUrl(val)) {
                return res.status(400).json({
                    success: false,
                    error: `Invalid URL for ${label}. Must start with http:// or https://`,
                });
            }
        }

        // Members Validation + bounded array cap
        if (!data.members || !Array.isArray(data.members) || data.members.length === 0) {
            return res.status(400).json({ success: false, error: 'At least one organization member (founder/admin) is required' });
        }
        if (data.members.length > MAX_ORG_MEMBERS) {
            return res.status(400).json({ success: false, error: `Maximum ${MAX_ORG_MEMBERS} initial organization members allowed.` });
        }

        const invalidMembers = data.members.filter((m) => !m?.name?.trim() || !m?.contact?.trim() || !m?.position?.trim());
        if (invalidMembers.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'All members must have a name, contact, and position',
                count: invalidMembers.length,
            });
        }

        // Subgroups validation + bounded cap
        const subgroups = Array.isArray(data.subgroups) ? data.subgroups : [];
        if (subgroups.length > MAX_ORG_SUBGROUPS) {
            return res.status(400).json({ success: false, error: `Maximum ${MAX_ORG_SUBGROUPS} subgroups allowed per registration.` });
        }
        for (const sg of subgroups) {
            if (!sg?.name?.trim()) {
                return res.status(400).json({ success: false, error: 'Each subgroup must have a valid name.' });
            }
        }

        // Check duplicates for unique constraints
        const existingOrg = await prisma.organizations.findFirst({
            where: {
                OR: [{ email }, { registrationNumber: regNumber }],
            },
        });

        if (existingOrg) {
            const field = existingOrg.email === email ? 'Email' : 'Registration Number';
            return res.status(409).json({ success: false, error: `${field} already exists in our records.` });
        }

        // Create Organization, Members, and UNVERIFIED Subgroups atomically
        const organization = await prisma.organizations.create({
            data: {
                id: crypto.randomUUID(),
                name: orgName.slice(0, 120),
                email,
                bio: (data.bio || '').trim().slice(0, 2000),
                registrationNumber: regNumber.slice(0, 64),
                primaryColor: data.primaryColor?.trim() || '#000000',
                website: data.website?.trim() || null,
                twitter: data.twitter?.trim() || null,
                facebook: data.facebook?.trim() || null,
                instagram: data.instagram?.trim() || null,
                linkedin: data.linkedin?.trim() || null,
                status: 'UNVERIFIED',
                updatedAt: new Date(),
                organization_members: {
                    create: data.members.map((m: OrgMember) => ({
                        id: crypto.randomUUID(),
                        name: m.name.trim().slice(0, 120),
                        contact: m.contact.trim().slice(0, 64),
                        position: m.position.trim().slice(0, 80),
                        isDistressResponder: Boolean(m.isDistressResponder),
                    })),
                },
                other_organizations: {
                    create: subgroups.map((sg) => ({
                        id: crypto.randomUUID(),
                        name: sg.name.trim().slice(0, 120),
                        email: `${crypto.randomUUID()}@subgroup.cabi.local`,
                        registrationNumber: `SUB-${crypto.randomUUID().substring(0, 8).toUpperCase()}`,
                        features: Array.isArray(sg.features) ? sg.features.slice(0, 20).map((f) => String(f).slice(0, 64)) : [],
                        status: 'UNVERIFIED',
                        updatedAt: new Date(),
                    })),
                },
            },
        });

        return res.status(201).json({
            success: true,
            orgId: organization.id,
            message: 'Organization registered successfully. Pending verification.',
        });
    } catch (error: any) {
        console.error('CRITICAL: Org Registration Failure:', error);

        if (error.code === 'P2002') {
            return res.status(409).json({ success: false, error: 'A record with these details already exists.' });
        }

        return res.status(500).json({
            success: false,
            error: 'An internal server error occurred while processing your registration. Please try again later.',
        });
    }
}
