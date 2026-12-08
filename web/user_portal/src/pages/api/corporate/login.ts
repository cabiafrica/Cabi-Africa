import type { NextApiRequest, NextApiResponse } from 'next';
import * as bcrypt from 'bcryptjs';
import { corporateService } from '@/lib/corporateService';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, signUserToken } from '@/lib/serverAuth';
import { enforceRateLimit, isValidEmail, normalizeEmail } from '@/lib/registrationSecurity';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'corporate-login-ip', 12, 15 * 60 * 1000)) {
        return;
    }

    const { email, password } = req.body ?? {};
    const cleanEmail = normalizeEmail(email);

    if (!cleanEmail || !isValidEmail(cleanEmail) || typeof password !== 'string' || !password) {
        return res.status(400).json({
            success: false,
            message: 'Please provide a valid work email and password.',
        });
    }

    if (!enforceRateLimit(req, res, 'corporate-login-id', 8, 15 * 60 * 1000, cleanEmail)) {
        return;
    }

    try {
        const account = corporateService.getAccount(cleanEmail);
        const storedCorpHash = account ? corporateService.getAdminPasswordHash(account.id) : undefined;

        let authenticated = false;
        let authUserId = account?.id || '';
        let authPhone = account?.phone;
        let adminName = '';

        // 1. Verify against corporate store password hash if present
        if (account && storedCorpHash) {
            if (account.status === 'SUSPENDED') {
                return res.status(403).json({
                    success: false,
                    message: 'This corporate account is suspended. Please contact Cabi Africa support.',
                });
            }
            authenticated = await bcrypt.compare(password, storedCorpHash);
            if (authenticated) {
                const members = corporateService.getMembers(account.id);
                const adminMember = members.find((m) => m.email.toLowerCase() === cleanEmail) || members[0];
                authUserId = adminMember?.userId || adminMember?.id || account.id;
                adminName = adminMember?.fullName || account.companyName;
            }
        }

        // 2. Fallback to Prisma User password verification (e.g. after password reset or container restart)
        if (!authenticated) {
            const dbUser: any = await prisma.user
                .findFirst({
                    where: { email: { equals: cleanEmail, mode: 'insensitive' } },
                    include: { organization_members: { include: { organizations: true } } },
                })
                .catch(() => null);

            if (dbUser && dbUser.password) {
                const status = String(dbUser.status || '').toUpperCase();
                const privacy = (dbUser.privacySettings as Record<string, any>) || {};
                if (
                    status === 'SUSPENDED' ||
                    status === 'REJECTED' ||
                    privacy.isSuspended === true ||
                    privacy.deleted === true
                ) {
                    return res.status(403).json({
                        success: false,
                        message: 'This account is suspended or deactivated.',
                    });
                }

                const isMatch = await bcrypt.compare(password, dbUser.password);
                if (isMatch) {
                    const org = dbUser.organization_members?.organizations;
                    if (account || org) {
                        authenticated = true;
                        authUserId = dbUser.id;
                        authPhone = dbUser.phone || authPhone;
                        adminName = dbUser.fullName || adminName;
                        const resolvedAccount = account || {
                            id: org.id,
                            companyName: org.name,
                            businessEmail: org.email || dbUser.email,
                            phone: dbUser.phone || '',
                        };
                        const token = signUserToken({
                            sub: authUserId,
                            id: authUserId,
                            email: dbUser.email,
                            role: 'CORPORATE_ADMIN',
                            phone: authPhone,
                        });
                        return res.status(200).json({
                            success: true,
                            token,
                            accessToken: token,
                            account: resolvedAccount,
                            admin: {
                                id: authUserId,
                                fullName: adminName,
                                email: dbUser.email,
                            },
                        });
                    }
                }
            }
        }

        if (!authenticated || !account) {
            return res.status(401).json({
                success: false,
                message: 'Invalid corporate email or password.',
            });
        }

        const token = signUserToken({
            sub: authUserId,
            id: authUserId,
            email: account.businessEmail,
            role: 'CORPORATE_ADMIN',
            phone: authPhone,
        });

        return res.status(200).json({
            success: true,
            token,
            accessToken: token,
            account,
            admin: {
                id: authUserId,
                fullName: adminName || account.companyName,
                email: account.businessEmail,
            },
        });
    } catch (error: any) {
        console.error('Corporate login error:', error?.message || error);
        return res.status(500).json({
            success: false,
            message: 'Unable to sign in right now. Please try again shortly.',
        });
    }
}
