import type { NextApiRequest, NextApiResponse } from 'next';
import * as bcrypt from 'bcryptjs';
import { corporateService } from '@/lib/corporateService';
import { findCorporateAccountByIdOrEmail, findCorporateAccountForUser } from '@/lib/corporatePersistence';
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
        // 1. Primary path: verify against durable PostgreSQL User password (survives restarts & password resets)
        const dbUser: any = (prisma as any)?.user?.findFirst
            ? await prisma.user
                  .findFirst({
                      where: { email: { equals: cleanEmail, mode: 'insensitive' } },
                  })
                  .catch(() => null)
            : null;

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
            if (!isMatch) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid corporate email or password.',
                });
            }

            const corpMatch = await findCorporateAccountForUser(dbUser.id, dbUser.email);
            const resolvedAccount =
                corpMatch?.account || (await findCorporateAccountByIdOrEmail(cleanEmail));

            if (!resolvedAccount) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid corporate email or password.',
                });
            }

            if (resolvedAccount.status === 'SUSPENDED') {
                return res.status(403).json({
                    success: false,
                    message: 'This corporate account is suspended. Please contact Cabi Africa support.',
                });
            }

            // Strictly verify corporate admin authorization (prevent EMPLOYEE / INVITED / SUSPENDED privilege escalation)
            const member = corpMatch?.member;
            const isBillingOwnerEmail =
                resolvedAccount.businessEmail &&
                resolvedAccount.businessEmail.toLowerCase() === cleanEmail;
            const isAuthorizedAdmin = member
                ? member.status === 'ACTIVE' && (member.role === 'ADMIN' || member.role === 'BILLING_LEAD')
                : isBillingOwnerEmail;

            if (!isAuthorizedAdmin) {
                return res.status(403).json({
                    success: false,
                    message:
                        member?.status === 'INVITED'
                            ? 'Please accept your corporate invitation link first. Only active corporate administrators can sign in to the Corporate Portal.'
                            : member?.status === 'SUSPENDED'
                              ? 'Your corporate membership is suspended. Please contact your company administrator.'
                              : 'Corporate Portal access is restricted to active corporate administrators. Employees can book corporate rides directly on Cabi Go or /book.',
                });
            }

            const token = signUserToken({
                sub: dbUser.id,
                id: dbUser.id,
                email: dbUser.email,
                role: 'CORPORATE_ADMIN',
                phone: dbUser.phone || resolvedAccount.phone,
                orgId: resolvedAccount.id,
            });

            return res.status(200).json({
                success: true,
                token,
                accessToken: token,
                account: resolvedAccount,
                admin: {
                    id: dbUser.id,
                    fullName: corpMatch?.member?.fullName || dbUser.fullName || resolvedAccount.companyName,
                    email: dbUser.email,
                },
            });
        }

        // 2. Fallback path for mocked/in-memory accounts without a Prisma User row
        const account = corporateService.getAccount(cleanEmail);
        const storedCorpHash = account ? corporateService.getAdminPasswordHash(account.id) : undefined;

        if (!account || !storedCorpHash) {
            return res.status(401).json({
                success: false,
                message: 'Invalid corporate email or password.',
            });
        }

        if (account.status === 'SUSPENDED') {
            return res.status(403).json({
                success: false,
                message: 'This corporate account is suspended. Please contact Cabi Africa support.',
            });
        }

        const authenticated = await bcrypt.compare(password, storedCorpHash);
        if (!authenticated) {
            return res.status(401).json({
                success: false,
                message: 'Invalid corporate email or password.',
            });
        }

        const members = corporateService.getMembers(account.id);
        const adminMember = members.find((m) => m.email.toLowerCase() === cleanEmail) || members[0];
        const authUserId = adminMember?.userId || adminMember?.id || account.id;
        const adminName = adminMember?.fullName || account.companyName;

        const token = signUserToken({
            sub: authUserId,
            id: authUserId,
            email: account.businessEmail,
            role: 'CORPORATE_ADMIN',
            phone: account.phone,
            orgId: account.id,
        });

        return res.status(200).json({
            success: true,
            token,
            accessToken: token,
            account,
            admin: {
                id: authUserId,
                fullName: adminName,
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
