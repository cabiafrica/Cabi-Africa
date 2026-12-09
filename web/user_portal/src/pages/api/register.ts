import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import formidable from 'formidable';
import fs from 'fs';
import FormData from 'form-data';
import { prisma } from '@/lib/prisma';
import { verifyStoredOtp } from '@/lib/otpService';
import { signUserToken } from '@/lib/serverAuth';
import { verifyMagicBytes } from '@/lib/documentStorage';
import {
    enforceRateLimit,
    isValidEmail,
    isValidPhone,
    normalizeEmail,
    normalizePhone,
    validateStrongPassword,
} from '@/lib/registrationSecurity';

const BACKEND_URL =
    process.env.BACKEND_URL ||
    process.env.AUTH_GATEWAY_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api.cabi.africa/api';

const ALLOWED_ROLES = new Set(['passenger', 'driver', 'vehicle_owner', 'organization']);
const DRIVER_FILE_FIELD_MAP: Record<string, string> = {
    drivingLicence: 'license_front',
    drivingLicense: 'license_front',
    license_front: 'license_front',
    license_back: 'license_back',
    psvBadge: 'psv_badge',
    psv_badge: 'psv_badge',
    policeClearance: 'police_clearance',
    police_clearance: 'police_clearance',
    driverPhoto: 'profile_photo',
    profile_photo: 'profile_photo',
    national_id: 'national_id',
};
const ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'application/pdf',
]);
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB per file
const MAX_TOTAL_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB total
const MAX_FILES = 8;

export const config = {
    api: {
        bodyParser: false,
    },
};

function firstField(val: string | string[] | undefined): string {
    return (Array.isArray(val) ? val[0] : val) ?? '';
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'web-register-proxy', 10, 15 * 60 * 1000)) {
        return;
    }

    const tempFilePaths: string[] = [];

    try {
        const form = formidable({
            maxFiles: MAX_FILES,
            maxFileSize: MAX_FILE_SIZE_BYTES,
            maxTotalFileSize: MAX_TOTAL_FILE_SIZE_BYTES,
            allowEmptyFiles: false,
        });
        const [fields, files] = await form.parse(req);

        // Collect temp file paths for guaranteed cleanup
        Object.values(files).forEach((fileList) => {
            const filesArray = Array.isArray(fileList) ? fileList : [fileList];
            filesArray.forEach((file) => {
                if (file?.filepath) tempFilePaths.push(file.filepath);
            });
        });

        const role = (firstField(fields.role).trim().toLowerCase() || 'passenger');
        if (!ALLOWED_ROLES.has(role)) {
            return res.status(400).json({ message: 'Invalid registration role.' });
        }

        const email = normalizeEmail(firstField(fields.email));
        const phone = normalizePhone(firstField(fields.phone));
        const password = firstField(fields.password);
        const firstName = firstField(fields.firstName).trim();
        const lastName = firstField(fields.lastName).trim();
        const otpCode = firstField(fields.otpCode).trim();
        const referralCode = firstField(fields.referralCode).trim();

        if (!email || !isValidEmail(email)) {
            return res.status(400).json({ message: 'A valid email address is required.' });
        }
        if (phone && !isValidPhone(phone)) {
            return res.status(400).json({ message: 'Please provide a valid international phone number.' });
        }
        const passwordCheck = validateStrongPassword(password);
        if (!passwordCheck.valid) {
            return res.status(400).json({ message: passwordCheck.message });
        }

        // Validate uploaded file MIME types AND magic bytes (block MIME spoofing)
        for (const [key, fileList] of Object.entries(files)) {
            const filesArray = Array.isArray(fileList) ? fileList : [fileList];
            for (const file of filesArray) {
                if (!file) continue;
                const mime = (file.mimetype || '').toLowerCase();
                if (!ALLOWED_MIME_TYPES.has(mime)) {
                    return res.status(400).json({
                        message: `Unsupported file type for ${key}. Allowed formats: JPEG, PNG, WebP, or PDF.`,
                    });
                }
                const sig = await verifyMagicBytes(file.filepath, mime);
                if (!sig.valid) {
                    return res.status(400).json({
                        message: `Invalid file content for ${key}. Please upload a valid JPEG, PNG, WebP, or PDF file.`,
                    });
                }
            }
        }

        const cleanBaseUrl = BACKEND_URL.replace(/\/+$/, '');

        // Passenger & Vehicle Owner hit auth-gateway's JSON @Post('register') endpoint
        if (role === 'passenger' || role === 'vehicle_owner') {
            const targetUrl = cleanBaseUrl.endsWith('/api')
                ? `${cleanBaseUrl}/auth/register`
                : `${cleanBaseUrl}/api/auth/register`;

            const jsonPayload: Record<string, any> = {
                firstName: firstName || 'Cabi',
                lastName: lastName || 'User',
                email,
                phone,
                password,
                role: 'passenger',
            };
            if (referralCode) {
                jsonPayload.referralCode = referralCode;
            }

            const response = await axios.post(targetUrl, jsonPayload, {
                headers: { 'Content-Type': 'application/json' },
                timeout: 15000,
            });

            const createdUserId = response.data?.userId || response.data?.id;
            let fleetManagerId: string | undefined;

            // If web OTP was verified prior to submission, finalize account verification and sign session JWT
            if (createdUserId && otpCode && /^\d{6}$/.test(otpCode)) {
                const emailOtpOk = await verifyStoredOtp(email, 'registration', otpCode, true).catch(() => false);
                const phoneOtpOk = !emailOtpOk && phone
                    ? await verifyStoredOtp(phone, 'registration', otpCode, true).catch(() => false)
                    : false;

                if (emailOtpOk || phoneOtpOk) {
                    try {
                        if ((prisma as any)?.user?.update) {
                            await (prisma.user as any).update({
                                where: { id: createdUserId },
                                data: {
                                    status: 'ACTIVE',
                                    isEmailVerified: emailOtpOk || undefined,
                                    isPhoneVerified: phoneOtpOk || undefined,
                                    phoneOtpCode: null,
                                    phoneOtpExpires: null,
                                    forgotEmailOtp: null,
                                    forgotEmailOtpExpires: null,
                                },
                            });
                        }
                        if (role === 'vehicle_owner' && (prisma as any)?.fleetManager?.upsert) {
                            const fm = await prisma.fleetManager.upsert({
                                where: { userId: createdUserId },
                                update: {},
                                create: {
                                    userId: createdUserId,
                                    phone: phone || null,
                                },
                            });
                            fleetManagerId = fm?.id;
                        }
                    } catch (dbErr: any) {
                        console.warn('Post-registration web verification sync skipped:', dbErr?.message);
                    }

                    const token = signUserToken({
                        sub: createdUserId,
                        id: createdUserId,
                        email,
                        role: 'PASSENGER',
                        phone: phone || undefined,
                    });

                    return res.status(200).json({
                        ...response.data,
                        success: true,
                        token,
                        accessToken: token,
                        user: {
                            id: createdUserId,
                            email,
                            fullName: `${firstName} ${lastName}`.trim() || 'Cabi User',
                            firstName,
                            lastName,
                            phone,
                            role: role === 'vehicle_owner' ? 'vehicle_owner' : 'passenger',
                            fleetManagerId,
                        },
                    });
                }
            }

            return res.status(200).json(response.data);
        }

        // Multipart flow for Driver & Organization registration
        const backendFormData = new FormData();

        Object.entries(fields).forEach(([key, value]) => {
            const val = firstField(value);
            if (key === 'email') {
                backendFormData.append(key, email);
            } else if (key === 'phone' && phone) {
                backendFormData.append(key, phone);
            } else if (key === 'role') {
                backendFormData.append(key, role);
            } else if (val !== undefined) {
                backendFormData.append(key, val);
            }
        });

        Object.entries(files).forEach(([key, fileList]) => {
            const filesArray = Array.isArray(fileList) ? fileList : [fileList];
            const mappedKey =
                role === 'driver'
                    ? DRIVER_FILE_FIELD_MAP[key]
                    : key === 'regCertificate'
                    ? 'registration_certificate'
                    : key;
            if (!mappedKey) return;

            filesArray.forEach((file) => {
                if (file) {
                    const safeName = (file.originalFilename || mappedKey).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
                    backendFormData.append(mappedKey, fs.createReadStream(file.filepath), {
                        filename: safeName,
                        contentType: file.mimetype || 'application/octet-stream',
                    });
                }
            });
        });

        const endpoint = role === 'driver' ? '/auth/register-driver' : '/auth/register-organization';
        const targetUrl = cleanBaseUrl.endsWith('/api') ? `${cleanBaseUrl}${endpoint}` : `${cleanBaseUrl}/api${endpoint}`;

        const response = await axios.post(targetUrl, backendFormData, {
            headers: {
                ...backendFormData.getHeaders(),
            },
            timeout: 15000,
        });

        return res.status(200).json(response.data);
    } catch (error: any) {
        console.error('Registration Proxy error:', error.response?.data || error.message);
        if (error?.code === 1009 || error?.httpCode === 413) {
            return res.status(413).json({ message: 'Uploaded files exceed the maximum allowed size (5MB per file, 20MB total).' });
        }
        const status = error.response?.status || 500;
        const message = error.response?.data?.message || 'Registration failed';
        return res.status(status).json({ message });
    } finally {
        await Promise.all(
            tempFilePaths.map((fp) => fs.promises.unlink(fp).catch(() => undefined))
        );
    }
}
