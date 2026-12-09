import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { getCallerFleetProfiles, getCallerUserId, isPlatformAdmin } from '@/lib/vehicleAuth';

const IS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const { driverProfileId, fleetManagerId, isShared } = req.query;
    const callerId = getCallerUserId(caller);
    const admin = isPlatformAdmin(caller);

    try {
        const whereClause: any = {};

        if (admin) {
            if (typeof driverProfileId === 'string' && IS_UUID.test(driverProfileId)) {
                whereClause.OR = [
                    { driverProfileId },
                    { vehicleDrivers: { some: { driverProfileId, isActive: true } } },
                ];
            }
            if (typeof fleetManagerId === 'string' && IS_UUID.test(fleetManagerId)) {
                whereClause.fleetManagerId = fleetManagerId;
            }
        } else {
            // Strictly scope to vehicles owned, managed, or actively assigned to this authenticated user
            const profiles = await getCallerFleetProfiles(callerId);
            const scopeFilters: any[] = [];

            if (profiles.fleetManagerId) {
                scopeFilters.push({ fleetManagerId: profiles.fleetManagerId });
            }
            if (profiles.driverProfileId) {
                scopeFilters.push({ driverProfileId: profiles.driverProfileId });
                scopeFilters.push({
                    vehicleDrivers: {
                        some: { driverProfileId: profiles.driverProfileId, isActive: true },
                    },
                });
            }

            if (scopeFilters.length === 0) {
                return res.status(200).json({ success: true, vehicles: [] });
            }

            // If a specific filter was requested, ensure it matches the caller's own profile
            if (
                typeof fleetManagerId === 'string' &&
                fleetManagerId.trim() &&
                fleetManagerId !== profiles.fleetManagerId
            ) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: you are not authorized to view another fleet manager\'s vehicles.',
                });
            }
            if (
                typeof driverProfileId === 'string' &&
                driverProfileId.trim() &&
                driverProfileId !== profiles.driverProfileId &&
                driverProfileId !== callerId
            ) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: you are not authorized to view another driver\'s vehicles.',
                });
            }

            whereClause.OR = scopeFilters;
        }

        if (isShared !== undefined) {
            whereClause.isShared = isShared === 'true';
        }

        const vehicles = await prisma.vehicle.findMany({
            where: whereClause,
            include: {
                driver_profiles: {
                    include: {
                        user: {
                            select: {
                                fullName: true,
                                phone: true,
                                email: true,
                            },
                        },
                    },
                },
                fleetManager: {
                    include: {
                        user: {
                            select: {
                                fullName: true,
                                phone: true,
                                email: true,
                            },
                        },
                    },
                },
                vehicleDrivers: {
                    where: { isActive: true },
                    include: {
                        driver: {
                            include: {
                                user: {
                                    select: {
                                        fullName: true,
                                        phone: true,
                                        email: true,
                                    },
                                },
                            },
                        },
                    },
                },
                vehicleShifts: {
                    where: { status: 'ACTIVE' },
                    include: {
                        driver: {
                            include: {
                                user: {
                                    select: {
                                        fullName: true,
                                    },
                                },
                            },
                        },
                    },
                },
                benefitClaims: {
                    include: {
                        benefit: true,
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        return res.status(200).json({ success: true, vehicles });
    } catch (error: any) {
        console.error('Error fetching vehicles:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Failed to load vehicles.' });
    }
}
