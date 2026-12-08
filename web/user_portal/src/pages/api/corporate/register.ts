import type { NextApiRequest, NextApiResponse } from 'next';
import * as bcrypt from 'bcryptjs';
import { corporateService } from '@/lib/corporateService';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, signUserToken } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    isValidEmail,
    isValidKraPin,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
    validateStrongPassword,
} from '@/lib/registrationSecurity';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'corporate-register', 5, 15 * 60 * 1000)) {
        return;
    }

    try {
        const {
            companyName,
            businessEmail,
            phone,
            regNumber,
            kraPin,
            industry,
            city,
            country,
            adminName,
            password,
        } = req.body ?? {};

        const cleanCompanyName = typeof companyName === 'string' ? companyName.trim() : '';
        const cleanEmail = normalizeEmail(businessEmail);
        const cleanPhone = normalizePhone(phone);
        const cleanRegNumber = typeof regNumber === 'string' ? regNumber.trim() : '';
        const cleanAdminName = typeof adminName === 'string' ? adminName.trim() : '';

        if (!cleanCompanyName || !cleanEmail || !cleanPhone || !cleanRegNumber || !cleanAdminName) {
            return res.status(400).json({
                success: false,
                message: 'Please provide companyName, businessEmail, phone, regNumber, and adminName',
            });
        }

        if (!isValidEmail(cleanEmail)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid corporate business email address',
            });
        }

        if (!isValidPhone(cleanPhone)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid international phone number (e.g. +2547XXXXXXXX)',
            });
        }

        if (kraPin && !isValidKraPin(kraPin)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid KRA PIN format (expected e.g. P051234567Z)',
            });
        }

        const passwordCheck = validateStrongPassword(password);
        if (!passwordCheck.valid) {
            return res.status(400).json({
                success: false,
                message: passwordCheck.message,
            });
        }

        // Check if an account already exists with this email
        const existing = corporateService.getAccount(cleanEmail);
        if (existing) {
            return res.status(409).json({
                success: false,
                message: 'A corporate account with this business email already exists',
            });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const { account, wallet, policy, adminMember } = corporateService.createAccount({
            companyName: cleanCompanyName.slice(0, 120),
            businessEmail: cleanEmail,
            phone: cleanPhone,
            regNumber: cleanRegNumber.slice(0, 64),
            kraPin: typeof kraPin === 'string' ? kraPin.trim().toUpperCase() : undefined,
            industry: typeof industry === 'string' ? industry.trim().slice(0, 80) : undefined,
            city: typeof city === 'string' && city.trim() ? city.trim().slice(0, 64) : 'Nairobi',
            country: typeof country === 'string' && country.trim() ? country.trim().slice(0, 64) : 'Kenya',
            adminName: cleanAdminName.slice(0, 120),
        });

        // Persist password hash securely (never returned in response)
        corporateService.setAdminPasswordHash(account.id, hashedPassword);

        // Best-effort persist corporate admin user into Prisma if DB client is active
        let authUserId = adminMember.id;
        try {
            if (prisma?.user?.findFirst && prisma?.user?.create) {
                const existingUser = await prisma.user.findFirst({
                    where: { OR: [{ email: cleanEmail }, { phone: cleanPhone }] },
                    select: { id: true },
                });
                if (!existingUser) {
                    const createdUser = await prisma.user.create({
                        data: {
                            email: cleanEmail,
                            phone: cleanPhone,
                            password: hashedPassword,
                            fullName: cleanAdminName.slice(0, 120),
                            role: 'PASSENGER',
                            city: account.city,
                        },
                    });
                    authUserId = createdUser.id;
                    corporateService.updateMember(adminMember.id, { userId: createdUser.id });
                }
            }
        } catch (dbErr) {
            console.warn('Corporate admin Prisma sync skipped:', (dbErr as any)?.message);
        }

        // Issue cryptographically signed corporate session token (never platform ADMIN role)
        const token = signUserToken({
            sub: authUserId,
            id: authUserId,
            email: account.businessEmail,
            role: 'CORPORATE_ADMIN',
            phone: account.phone,
        });

        return res.status(201).json({
            success: true,
            message: 'Corporate account created successfully',
            token,
            accessToken: token,
            account,
            wallet,
            policy,
            admin: adminMember,
        });
    } catch (error: any) {
        console.error('Error creating corporate account:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error creating corporate account',
        });
    }
}
