import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { isValidContactPhone } from '@/config/contactConfig';
import { extractCallerUser, applyCorsHeaders, signUserToken } from '@/lib/serverAuth';
import { verifyStoredOtp } from '@/lib/otpService';
import { normalizePhone } from '@/lib/registrationSecurity';

function normalizeVehicleType(vehicleType?: string): 'STANDARD' | 'PREMIUM' | 'XL' | 'BODA' {
    const raw = (vehicleType || 'STANDARD').toUpperCase();
    if (raw.includes('BODA')) return 'BODA';
    if (raw.includes('EXECUTIVE') || raw.includes('PREMIUM')) return 'PREMIUM';
    if (raw.includes('XL') || raw.includes('DIPLOMATIC')) return 'XL';
    return 'STANDARD';
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    const { pickupLocation, dropoffLocation, vehicleType, fare, passengerId, verification, requestedFor, paymentMethod } = req.body ?? {};
    const normalizedPaymentMethod = ['CASH', 'WALLET', 'CORPORATE'].includes(String(paymentMethod || 'CASH').toUpperCase())
        ? String(paymentMethod || 'CASH').toUpperCase()
        : 'CASH';
    const caller = extractCallerUser(req);

    let hasValidVerification = false;
    if (
        !caller &&
        verification &&
        typeof verification.name === 'string' &&
        verification.name.trim().length >= 2 &&
        typeof verification.phone === 'string' &&
        isValidContactPhone(verification.phone) &&
        typeof verification.code === 'string' &&
        /^\d{4,6}$/.test(verification.code.trim())
    ) {
        const normalizedPhone = normalizePhone(verification.phone);
        hasValidVerification = await verifyStoredOtp(normalizedPhone, 'verification', verification.code.trim(), true);
    }

    if (!caller && !hasValidVerification) {
        return res.status(401).json({
            message: 'Please complete server-verified OTP authentication or sign in to confirm your trip.',
        });
    }

    if (!pickupLocation || !dropoffLocation || !vehicleType) {
        return res.status(400).json({ message: 'Missing required pickup, drop-off, or vehicle tier.' });
    }

    const numericFare = Number(fare ?? 0);
    if (!Number.isFinite(numericFare) || numericFare < 0) {
        return res.status(400).json({ message: 'Fare must be a valid non-negative number' });
    }

    let resolvedPassengerId =
        caller && (caller.role === 'ADMIN' || caller.role === 'DISPATCHER')
            ? passengerId || caller.sub || caller.id
            : caller?.sub || caller?.id;

    // Ensure verified web passengers have a real database User record before creating a ride
    if (!resolvedPassengerId && hasValidVerification) {
        try {
            const cleanPhone = verification.phone.trim();
            const cleanName = verification.name.trim();
            const existingUser = await prisma.user.findUnique({ where: { phone: cleanPhone } });
            if (existingUser) {
                resolvedPassengerId = existingUser.id;
            } else {
                const emailSlug = cleanPhone.replace(/[^0-9]/g, '');
                const createdUser = await prisma.user.create({
                    data: {
                        fullName: cleanName,
                        phone: cleanPhone,
                        email: `rider.${emailSlug}.${Date.now()}@cabi.africa`,
                        password: '',
                        role: 'PASSENGER',
                        isPhoneVerified: true,
                        isVerifiedPassenger: true,
                        status: 'ACTIVE',
                    },
                });
                resolvedPassengerId = createdUser.id;
            }
        } catch (dbUserErr) {
            console.warn('Could not resolve or create passenger user in Prisma:', (dbUserErr as Error).message);
        }
    }

    // 1. Try creating ride via dispatch-service
    try {
        const rawDispatchUrl =
            process.env.DISPATCH_SERVICE_URL ||
            process.env.NEXT_PUBLIC_DISPATCH_SERVICE_URL ||
            (process.env.NODE_ENV === 'production'
                ? 'https://cabi.africa/api'
                : 'http://127.0.0.1:3334/api');
        const cleanBaseUrl = rawDispatchUrl.replace(/\/+$/, '');
        const targetUrl = cleanBaseUrl.endsWith('/api') ? `${cleanBaseUrl}/rides` : `${cleanBaseUrl}/api/rides`;

        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
        };
        if (req.headers.authorization) {
            headers['Authorization'] = req.headers.authorization;
        } else if (resolvedPassengerId && hasValidVerification) {
            const guestJwt = signUserToken(
                {
                    sub: resolvedPassengerId,
                    id: resolvedPassengerId,
                    role: 'PASSENGER',
                    phone: verification.phone.trim(),
                },
                '15m'
            );
            headers['Authorization'] = `Bearer ${guestJwt}`;
        }

        const response = await fetch(targetUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                passengerId: resolvedPassengerId || 'guest',
                pickupLocation,
                dropoffLocation,
                vehicleType: normalizeVehicleType(vehicleType),
                fare: numericFare,
                paymentMethod: normalizedPaymentMethod,
                isVerifiedPassenger: true,
                verificationMethod: verification?.method || 'PHONE_OTP',
            }),
        });

        if (response.ok) {
            const ride = await response.json();
            return res.status(201).json(ride);
        }

        const errorData = await response.json().catch(() => ({}));
        // Never bypass 4xx validation / corporate policy / auth / conflict rejections via direct Prisma fallback
        if (response.status >= 400 && response.status < 500) {
            return res.status(response.status).json({
                success: false,
                message:
                    errorData?.message ||
                    errorData?.error ||
                    'Ride request could not be authorized. Please review your payment method and try again.',
                ...errorData,
            });
        }
        console.warn('Dispatch service returned server error:', response.status, errorData);
    } catch (error) {
        console.warn('Dispatch service unreachable, attempting direct database persistence:', (error as Error).message);
    }

    // Never allow CORPORATE or WALLET bookings to bypass dispatch-service policy/balance validation
    if (normalizedPaymentMethod === 'CORPORATE' || normalizedPaymentMethod === 'WALLET') {
        return res.status(503).json({
            success: false,
            message: `Dispatch billing service is temporarily unavailable to verify ${normalizedPaymentMethod} eligibility. Please try again shortly or switch to Cash.`,
        });
    }

    // 2. Direct Prisma persistence (real database record, status REQUESTED, driver null)
    if (resolvedPassengerId) {
        try {
            const tripCode = `CB-${Math.floor(1000 + Math.random() * 9000)}`;
            const normalizedRequestedFor =
                requestedFor &&
                typeof requestedFor.name === 'string' &&
                requestedFor.name.trim().length >= 2 &&
                typeof requestedFor.phone === 'string' &&
                isValidContactPhone(requestedFor.phone)
                    ? { name: requestedFor.name.trim(), phone: requestedFor.phone.trim() }
                    : undefined;

            const pickupPayload =
                typeof pickupLocation === 'string'
                    ? { address: pickupLocation, tripCode, ...(normalizedRequestedFor ? { requestedFor: normalizedRequestedFor } : {}) }
                    : { ...pickupLocation, tripCode, ...(normalizedRequestedFor ? { requestedFor: normalizedRequestedFor } : {}) };
            const dropoffPayload =
                typeof dropoffLocation === 'string'
                    ? { address: dropoffLocation }
                    : dropoffLocation;

            const ride = await prisma.ride.create({
                data: {
                    passengerId: resolvedPassengerId,
                    pickupLocation: pickupPayload,
                    dropoffLocation: dropoffPayload,
                    status: 'REQUESTED',
                    requestedVehicleType: normalizeVehicleType(vehicleType),
                    matchingStartedAt: new Date(),
                    fare: numericFare,
                    paymentMethod: normalizedPaymentMethod,
                    paymentStatus: 'PENDING',
                    distance: 0,
                    duration: 0,
                },
            });
            return res.status(201).json({ ...ride, tripCode });
        } catch (dbRideErr) {
            console.error('Database ride persistence failed:', (dbRideErr as Error).message);
        }
    }

    return res.status(503).json({
        message: 'Dispatch service is currently unavailable. Please ensure dispatch backend connectivity and try again.',
    });
}
