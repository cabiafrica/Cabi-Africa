
import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { applyCorsHeaders, signUserToken } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    isValidEmail,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
    validateStrongPassword,
} from '@/lib/registrationSecurity';

interface RegistrationRequest {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    dateOfBirth?: string;
    street?: string;
    city?: string;
    county?: string;
    vehicleType?: string;
    vehicleMake?: string;
    vehicleModel?: string;
    vehicleYear?: number;
    licensePlate?: string;
    nationalId?: string;
    drivingLicense?: string;
    password: string;
    recaptchaToken?: string;
    referralCode?: string;
    agreeToTerms: boolean;
}

interface RegistrationResponse {
    success: boolean;
    userId?: string;
    onboardingToken?: string;
    paymentIntentId?: string;
    clientSecret?: string;
    message?: string;
    error?: string;
}

export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse<RegistrationResponse>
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

    if (!enforceRateLimit(req, res, 'driver-lead-register', 10, 15 * 60 * 1000)) {
        return;
    }

    try {
        const data: RegistrationRequest = req.body ?? {};
        const firstName = typeof data.firstName === 'string' ? data.firstName.trim() : '';
        const lastName = typeof data.lastName === 'string' ? data.lastName.trim() : '';
        const email = normalizeEmail(data.email);
        const phone = normalizePhone(data.phone);

        if (!firstName || !lastName || !email || !phone) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: firstName, lastName, email, and phone are required.',
            });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({
                success: false,
                error: 'Please provide a valid email address.',
            });
        }

        if (!isValidPhone(phone)) {
            return res.status(400).json({
                success: false,
                error: 'Please provide a valid international phone number (e.g. +2547XXXXXXXX).',
            });
        }

        const passwordCheck = validateStrongPassword(data.password);
        if (!passwordCheck.valid) {
            return res.status(400).json({
                success: false,
                error: passwordCheck.message,
            });
        }

        if (data.agreeToTerms !== true) {
            return res.status(400).json({
                success: false,
                error: 'You must agree to the Terms & Conditions to register.',
            });
        }

        // Prevent account takeover: reject duplicate email or phone up-front before creating
        const existingUser = await prisma.user.findFirst({
            where: {
                OR: [{ email }, { phone }],
            },
            select: { id: true, email: true, phone: true },
        });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                error: 'An account with this email or phone number already exists. Please sign in to continue onboarding.',
            });
        }

        const backendPayload = {
            firstName,
            lastName,
            email,
            phone,
            password: data.password,
            dateOfBirth: data.dateOfBirth,
            street: data.street,
            city: data.city || data.county || 'Nairobi',
            county: data.county,
            vehicleType: (data.vehicleType || 'car').toLowerCase(),
            vehicleMake: data.vehicleMake,
            vehicleModel: data.vehicleModel,
            vehicleYear: data.vehicleYear,
            licensePlate: data.licensePlate,
            nationalId: data.nationalId,
            drivingLicense: data.drivingLicense,
            recaptchaToken: data.recaptchaToken || '',
            referralCode: data.referralCode,
            agreeToTerms: true,
        };

        try {
            const backendUrl =
                process.env.DRIVER_LEAD_SERVICE_URL ||
                (process.env.NODE_ENV === 'production'
                    ? 'https://api.cabi.africa/api'
                    : 'http://localhost:3010/api');
            const response = await fetch(`${backendUrl}/driver-leads/register`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(backendPayload),
                signal: AbortSignal.timeout(4000),
            });

            if (response.ok) {
                const result = await response.json().catch(() => ({}));
                const userId = result.id || result.userId;
                const onboardingToken = userId
                    ? signUserToken({ sub: String(userId), id: String(userId), email, role: 'DRIVER', phone }, '2h')
                    : undefined;
                return res.status(201).json({
                    success: true,
                    userId,
                    onboardingToken,
                    message: 'Registration successful! Your application is pending approval.',
                });
            }

            if (response.status === 400 || response.status === 409) {
                const errJson = await response.json().catch(() => ({}));
                return res.status(response.status).json({
                    success: false,
                    error: errJson.message || 'Invalid registration details or duplicate account.',
                });
            }

            console.warn(`Driver Lead Service responded with HTTP ${response.status}, triggering direct DB create fallback...`);
        } catch (backendError: any) {
            console.warn('Driver Lead Service connection warning, using direct DB create fallback:', backendError?.message);
        }

        // Resilient direct DB creation (strictly CREATE only — never UPSERT over existing users)
        try {
            const hashedPassword = await bcrypt.hash(data.password, 12);
            const user = await prisma.user.create({
                data: {
                    email,
                    phone,
                    password: hashedPassword,
                    fullName: `${firstName} ${lastName}`.trim().slice(0, 120),
                    role: 'DRIVER' as any,
                    city: data.city || data.county || 'Nairobi',
                    status: 'PENDING' as any,
                    idNumber: data.nationalId?.trim() || null,
                    driverProfile: {
                        create: {
                            licenseNumber: data.drivingLicense?.trim() || `DL-${Date.now()}`,
                        },
                    },
                },
            });

            const onboardingToken = signUserToken(
                { sub: user.id, id: user.id, email: user.email, role: 'DRIVER', phone: user.phone },
                '2h'
            );

            return res.status(201).json({
                success: true,
                userId: user.id,
                onboardingToken,
                message: 'Registration successful! Your application is pending approval.',
            });
        } catch (dbError: any) {
            if (dbError?.code === 'P2002') {
                return res.status(409).json({
                    success: false,
                    error: 'An account with this email or phone number already exists.',
                });
            }
            console.error('Direct database fallback error:', dbError);
            return res.status(500).json({
                success: false,
                error: 'Registration processing failed. Please check your details and try again.',
            });
        }
    } catch (error) {
        console.error('Registration processing error:', error);
        return res.status(500).json({
            success: false,
            error: 'An unexpected error occurred. Please try again.',
        });
    }
}
