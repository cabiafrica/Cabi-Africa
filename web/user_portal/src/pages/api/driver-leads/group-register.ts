import type { NextApiRequest, NextApiResponse } from 'next';
import { applyCorsHeaders } from '@/lib/serverAuth';
import {
    enforceRateLimit,
    isValidEmail,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
} from '@/lib/registrationSecurity';

interface DriverEntry {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    vehicleType: string;
}

interface GroupRegistrationRequest {
    organizationName: string;
    contactPerson: string;
    contactEmail: string;
    contactPhone: string;
    organizationType: string;
    referralCode?: string;
    drivers: DriverEntry[];
    recaptchaToken: string;
}

interface GroupRegistrationResponse {
    success: boolean;
    organizationId?: string;
    driverIds?: string[];
    paymentIntentId?: string;
    clientSecret?: string;
    totalAmount?: number;
    discount?: number;
    finalAmount?: number;
    message?: string;
    error?: string;
}

const MAX_DRIVERS_PER_GROUP = 50;
const ALLOWED_ORG_TYPES = new Set(['wealth_group', 'sacco', 'fleet', 'cooperative', 'other']);
const ALLOWED_VEHICLE_TYPES = new Set(['car', 'motorcycle', 'tuktuk', 'standard', 'premium', 'xl', 'boda']);

async function verifyRecaptchaToken(token?: string): Promise<boolean> {
    const secret = process.env.RECAPTCHA_SECRET_KEY;
    if (!secret) {
        // When reCAPTCHA is not configured in the environment, rely on IP rate limiting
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

    if (!enforceRateLimit(req, res, 'driver-group-register', 5, 15 * 60 * 1000)) {
        return;
    }

    try {
        const rawBody: any = req.body ?? {};
        // Support both flat payload and nested { organization, drivers } payload cleanly
        const orgSource = rawBody.organization && typeof rawBody.organization === 'object' ? rawBody.organization : rawBody;
        const data: GroupRegistrationRequest = {
            organizationName: orgSource.organizationName ?? rawBody.organizationName,
            contactPerson: orgSource.contactPerson ?? rawBody.contactPerson,
            contactEmail: orgSource.contactEmail ?? rawBody.contactEmail,
            contactPhone: orgSource.contactPhone ?? rawBody.contactPhone,
            organizationType: orgSource.organizationType ?? rawBody.organizationType,
            referralCode: orgSource.referralCode ?? rawBody.referralCode,
            drivers: rawBody.drivers,
            recaptchaToken: rawBody.recaptchaToken || '',
        };

        const orgName = typeof data.organizationName === 'string' ? data.organizationName.trim() : '';
        const contactPerson = typeof data.contactPerson === 'string' ? data.contactPerson.trim() : '';
        const contactEmail = normalizeEmail(data.contactEmail);
        const contactPhone = normalizePhone(data.contactPhone);
        const orgType = String(data.organizationType || 'other').trim().toLowerCase();

        // Validation: Check required fields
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

        // Validation: Check drivers array & enforce bounded size to prevent DoS
        if (!Array.isArray(data.drivers) || data.drivers.length === 0) {
            return res.status(400).json({
                success: false,
                error: 'At least one driver is required.',
            });
        }

        if (data.drivers.length > MAX_DRIVERS_PER_GROUP) {
            return res.status(400).json({
                success: false,
                error: `A single group registration cannot exceed ${MAX_DRIVERS_PER_GROUP} drivers.`,
            });
        }

        const seenEmails = new Set<string>();
        const seenPhones = new Set<string>();
        const sanitizedDrivers: DriverEntry[] = [];

        for (let i = 0; i < data.drivers.length; i++) {
            const driver = data.drivers[i];
            const firstName = typeof driver?.firstName === 'string' ? driver.firstName.trim() : '';
            const lastName = typeof driver?.lastName === 'string' ? driver.lastName.trim() : '';
            const email = normalizeEmail(driver?.email);
            const phone = normalizePhone(driver?.phone);
            const vehicleType = String(driver?.vehicleType || 'car').trim().toLowerCase();

            if (!firstName || !lastName || !email || !phone) {
                return res.status(400).json({
                    success: false,
                    error: `Driver ${i + 1}: Missing required information.`,
                });
            }
            if (!isValidEmail(email)) {
                return res.status(400).json({
                    success: false,
                    error: `Driver ${i + 1}: Invalid email address.`,
                });
            }
            if (!isValidPhone(phone)) {
                return res.status(400).json({
                    success: false,
                    error: `Driver ${i + 1}: Invalid international phone number.`,
                });
            }
            if (!ALLOWED_VEHICLE_TYPES.has(vehicleType)) {
                return res.status(400).json({
                    success: false,
                    error: `Driver ${i + 1}: Invalid vehicle type.`,
                });
            }
            if (seenEmails.has(email) || seenPhones.has(phone)) {
                return res.status(400).json({
                    success: false,
                    error: `Driver ${i + 1}: Duplicate email or phone within the group submission.`,
                });
            }
            seenEmails.add(email);
            seenPhones.add(phone);
            sanitizedDrivers.push({ firstName, lastName, email, phone, vehicleType });
        }

        // Validate reCAPTCHA token when configured
        const recaptchaOk = await verifyRecaptchaToken(data.recaptchaToken);
        if (!recaptchaOk) {
            return res.status(400).json({
                success: false,
                error: 'Invalid or expired reCAPTCHA verification. Please try again.',
            });
        }

        // Call backend API to create driver group
        const BACKEND_URL =
            process.env.NEXT_PUBLIC_DRIVER_LEAD_SERVICE_URL ||
            (process.env.NODE_ENV === 'production'
                ? 'https://api.cabi.africa'
                : 'http://localhost:3010');
        const backendResponse = await fetch(`${BACKEND_URL}/api/v1/driver-groups`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: req.headers.authorization || '',
            },
            body: JSON.stringify({
                name: orgName,
                description: `Group registered by ${contactPerson} (${contactEmail})`,
                organizationType: orgType,
            }),
        });

        if (!backendResponse.ok) {
            const errorData = await backendResponse.json().catch(() => ({}));
            return res.status(backendResponse.status >= 400 && backendResponse.status < 500 ? backendResponse.status : 400).json({
                success: false,
                error: errorData.message || 'Failed to create driver group',
            });
        }

        const groupData = await backendResponse.json();

        const numberOfDrivers = sanitizedDrivers.length;
        const registrationFeePerDriver = 0; // KES - Free registration
        const subtotal = 0;
        const discount = 0;
        const finalAmount = 0;

        const paymentData = {
            id: `free-group-${Date.now()}`,
            paymentIntentId: `free-group-${Date.now()}`,
            clientSecret: 'FREE_ONBOARDING',
        };

        // Create drivers with referral relationships
        const driverIds: string[] = [];
        let previousDriverId: string | null = null;

        for (let i = 0; i < sanitizedDrivers.length; i++) {
            const driverData = sanitizedDrivers[i];

            const driverResponse = await fetch(`${BACKEND_URL}/api/v1/driver-leads/register`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: req.headers.authorization || '',
                },
                body: JSON.stringify({
                    ...driverData,
                    driverGroupId: groupData.id,
                    referrerId: previousDriverId,
                    agreeToTerms: true,
                }),
            });

            if (!driverResponse.ok) {
                return res.status(400).json({
                    success: false,
                    error: `Failed to register driver ${i + 1}`,
                });
            }

            const driverResult = await driverResponse.json();
            driverIds.push(driverResult.userId);
            previousDriverId = driverResult.userId;
        }

        if (previousDriverId) {
            const referralUrl =
                process.env.NEXT_PUBLIC_REFERRAL_SERVICE_URL ||
                (process.env.NODE_ENV === 'production'
                    ? 'https://api.cabi.africa'
                    : 'http://localhost:3338');
            await fetch(`${referralUrl}/api/referral/process-registration`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    driverId: previousDriverId,
                    registrationFee: registrationFeePerDriver,
                }),
            }).catch(() => undefined);
        }

        return res.status(201).json({
            success: true,
            organizationId: groupData.id,
            driverIds,
            paymentIntentId: paymentData.paymentIntentId,
            clientSecret: paymentData.clientSecret,
            totalAmount: subtotal,
            discount,
            finalAmount,
            message: `Successfully registered ${numberOfDrivers} drivers for ${orgName}. Onboarding is pending compliance verification.`,
        });
    } catch (error) {
        console.error('Group registration error:', error);
        return res.status(500).json({
            success: false,
            error: 'An unexpected error occurred. Please try again.',
        });
    }
}

