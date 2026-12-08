import type { NextApiRequest, NextApiResponse } from 'next';
import * as bcrypt from 'bcryptjs';
import { createPersistedCorporateAccount } from '@/lib/corporatePersistence';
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

        const hashedPassword = await bcrypt.hash(password, 12);

        const created = await createPersistedCorporateAccount({
            companyName: cleanCompanyName.slice(0, 120),
            businessEmail: cleanEmail,
            phone: cleanPhone,
            regNumber: cleanRegNumber.slice(0, 64),
            kraPin: typeof kraPin === 'string' ? kraPin.trim().toUpperCase() : undefined,
            industry: typeof industry === 'string' ? industry.trim().slice(0, 80) : undefined,
            city: typeof city === 'string' && city.trim() ? city.trim().slice(0, 64) : 'Nairobi',
            country: typeof country === 'string' && country.trim() ? country.trim().slice(0, 64) : 'Kenya',
            adminName: cleanAdminName.slice(0, 120),
            hashedPassword,
            rawPassword: password,
        });

        if (created.conflict) {
            return res.status(409).json({
                success: false,
                message: created.conflict,
            });
        }

        const { account, wallet, policy, adminMember, authUserId } = created;

        // Issue cryptographically signed corporate session token scoped to this orgId
        const token = signUserToken({
            sub: authUserId,
            id: authUserId,
            email: account.businessEmail,
            role: 'CORPORATE_ADMIN',
            phone: account.phone,
            orgId: account.id,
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
