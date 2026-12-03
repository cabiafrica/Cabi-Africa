import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'vehicle-check', 30, 15 * 60 * 1000)) {
        return;
    }

    const plateParam = Array.isArray(req.query.plateNumber) ? req.query.plateNumber[0] : req.query.plateNumber;
    const logbookParam = Array.isArray(req.query.logbookNumber) ? req.query.logbookNumber[0] : req.query.logbookNumber;

    const plateNumber = typeof plateParam === 'string' ? plateParam.trim().toUpperCase() : '';
    const logbookNumber = typeof logbookParam === 'string' ? logbookParam.trim().toUpperCase() : '';

    if (!plateNumber && !logbookNumber) {
        return res.status(400).json({ message: 'Please provide a license plate or logbook number' });
    }

    if (plateNumber.length > 20 || logbookNumber.length > 32) {
        return res.status(400).json({ message: 'Invalid plate or logbook query length' });
    }

    const orConditions: Array<Record<string, unknown>> = [];
    if (plateNumber) {
        orConditions.push({ plateNumber: { equals: plateNumber, mode: 'insensitive' } });
    }
    if (logbookNumber) {
        orConditions.push({ logbookNumber: { equals: logbookNumber, mode: 'insensitive' } });
    }

    try {
        const existingVehicle = await prisma.vehicle.findFirst({
            where: {
                OR: orConditions,
            },
            select: {
                id: true,
                plateNumber: true,
                make: true,
                model: true,
                year: true,
                type: true,
            },
        });

        if (existingVehicle) {
            return res.status(200).json({
                exists: true,
                vehicle: existingVehicle,
                message: 'Vehicle already registered',
            });
        }

        return res.status(200).json({
            exists: false,
            message: 'Vehicle not found, available for registration',
        });
    } catch (error: any) {
        console.error('Vehicle check error:', error);
        return res.status(500).json({ message: 'Internal server error checking vehicle' });
    }
}
