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
const SAFE_SOCIAL_HANDLE = /^@?[a-zA-Z0-9._-]{1,64}$/;

function sanitizeSocialLink(value: unknown, baseUrl: string): { valid: boolean; normalized: string | null } {
    if (typeof value !== 'string' || !value.trim()) {
        return { valid: true, normalized: null };
    }
    const trimmed = value.trim();
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        // Contains a URL scheme — must be safe http(s):// only (blocks javascript:, data:, vbscript:)
        return isSafeHttpUrl(trimmed)
            ? { valid: true, normalized: trimmed }
            : { valid: false, normalized: null };
    }
    if (SAFE_SOCIAL_HANDLE.test(trimmed)) {
        const cleanHandle = trimmed.replace(/^@+/, '');
        return { valid: true, normalized: `${baseUrl}${cleanHandle}` };
    }
    return { valid: false, normalized: null };
}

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

        // Validate website strictly as http(s):// URL (blocks javascript:/data: XSS)
        if (data.website && !isSafeHttpUrl(data.website)) {
            return res.status(400).json({
                success: false,
                error: 'Invalid URL for website. Must start with http:// or https://',
            });
        }

        // Validate social fields: allow safe @handles or http(s):// URLs, never javascript:/data:
        const twitterCheck = sanitizeSocialLink(data.twitter, 'https://x.com/');
        if (!twitterCheck.valid) {
            return res.status(400).json({
                success: false,
                error: 'Invalid Twitter (X) handle or URL. Use @handle or https://x.com/handle.',
            });
        }
        const facebookCheck = sanitizeSocialLink(data.facebook, 'https://facebook.com/');
        if (!facebookCheck.valid) {
            return res.status(400).json({
                success: false,
                error: 'Invalid Facebook page handle or URL. Use page name or https://facebook.com/page.',
            });
        }
        const instagramCheck = sanitizeSocialLink(data.instagram, 'https://instagram.com/');
        if (!instagramCheck.valid) {
            return res.status(400).json({
                success: false,
                error: 'Invalid Instagram handle or URL. Use @handle or https://instagram.com/handle.',
            });
        }
        const linkedinCheck = sanitizeSocialLink(data.linkedin, 'https://linkedin.com/company/');
        if (!linkedinCheck.valid) {
            return res.status(400).json({
                success: false,
                error: 'Invalid LinkedIn handle or URL. Use company slug or https://linkedin.com/company/slug.',
            });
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
                twitter: twitterCheck.normalized,
                facebook: facebookCheck.normalized,
                instagram: instagramCheck.normalized,
                linkedin: linkedinCheck.normalized,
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
