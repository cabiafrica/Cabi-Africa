import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';

const ALLOWED_USAGES = new Set(['TAXI', 'COMMERCIAL', 'PRIVATE', 'INSTITUTIONAL']);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, PATCH, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET' && req.method !== 'PATCH') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'vehicle-detail', 60, 15 * 60 * 1000)) {
        return;
    }

    // Require authenticated caller (prevents unauth PII/document leak & unauthorized PATCH)
    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const { id } = req.query;
    if (typeof id !== 'string' || !id.trim()) {
        return res.status(400).json({ success: false, message: 'Invalid vehicle ID' });
    }

    const callerId = caller.sub || caller.id || '';
    const callerRole = String(caller.role || '').toUpperCase();
    const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';

    if (req.method === 'GET') {
        try {
            const vehicle = await prisma.vehicle.findUnique({
                where: { id },
                include: {
                    driver_profiles: {
                        include: {
                            user: {
                                select: {
                                    id: true,
                                    fullName: true,
                                    phone: true,
                                    email: true
                                }
                            }
                        }
                    },
                    fleetManager: {
                        include: {
                            user: {
                                select: {
                                    id: true,
                                    fullName: true,
                                    phone: true
                                }
                            }
                        }
                    },
                    vehicleDrivers: {
                        where: { isActive: true },
                        include: {
                            driver: {
                                include: {
                                    user: {
                                        select: {
                                            id: true,
                                            fullName: true,
                                            phone: true,
                                            email: true
                                        }
                                    }
                                }
                            }
                        }
                    },
                    vehicleShifts: {
                        orderBy: { startedAt: 'desc' },
                        take: 10,
                        include: {
                            driver: {
                                include: {
                                    user: {
                                        select: {
                                            fullName: true
                                        }
                                    }
                                }
                            }
                        }
                    },
                    benefitClaims: {
                        orderBy: { reportedAt: 'desc' },
                        include: {
                            benefit: true,
                            driver: {
                                include: {
                                    user: {
                                        select: {
                                            fullName: true
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            });

            if (!vehicle) {
                return res.status(404).json({ success: false, message: 'Vehicle not found' });
            }

            const isPrimaryDriver = vehicle.driver_profiles?.userId === callerId;
            const isFleetOwner = vehicle.fleetManager?.userId === callerId;
            const isAssignedDriver = (vehicle.vehicleDrivers || []).some(
                (vd: any) => vd.driver?.userId === callerId
            );

            if (!isAdmin && !isPrimaryDriver && !isFleetOwner && !isAssignedDriver) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: you are not authorized to view this vehicle.',
                });
            }

            // Compute unlocked qualifications
            const approvedBenefitIds = new Set(
                vehicle.benefitClaims
                    .filter((c: { status: string }) => c.status === 'APPROVED')
                    .map((c: { benefitId: string }) => c.benefitId)
            );

            const allQualifications = await prisma.vehicleQualification.findMany({
                where: { isActive: true },
                include: { requirements: true }
            });

            const unlockedQualifications = allQualifications.filter((q: { requirements: any[] }) => {
                if (!q.requirements || q.requirements.length === 0) return false;
                return q.requirements.every((reqItem: { benefitId: string }) => approvedBenefitIds.has(reqItem.benefitId));
            });

            return res.status(200).json({ success: true, vehicle, unlockedQualifications });
        } catch (error: any) {
            console.error('Error fetching vehicle details:', error?.message || error);
            return res.status(500).json({ success: false, message: 'Internal server error' });
        }
    }

    if (req.method === 'PATCH') {
        try {
            const existing = await prisma.vehicle.findUnique({
                where: { id },
                include: {
                    driver_profiles: { select: { userId: true } },
                    fleetManager: { select: { userId: true } },
                },
            });

            if (!existing) {
                return res.status(404).json({ success: false, message: 'Vehicle not found' });
            }

            const isOwner = existing.driver_profiles?.userId === callerId || existing.fleetManager?.userId === callerId;
            if (!isAdmin && !isOwner) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: only the vehicle owner, fleet manager, or an administrator can update this vehicle.',
                });
            }

            const { isShared, fleetManagerId, usage, capacity } = req.body ?? {};
            if (usage !== undefined && !ALLOWED_USAGES.has(String(usage).toUpperCase())) {
                return res.status(400).json({ success: false, message: 'Invalid vehicle usage value.' });
            }
            if (capacity !== undefined && (!Number.isFinite(Number(capacity)) || Number(capacity) <= 0 || Number(capacity) > 100)) {
                return res.status(400).json({ success: false, message: 'Invalid vehicle capacity.' });
            }

            const updatedVehicle = await prisma.vehicle.update({
                where: { id },
                data: {
                    ...(isShared !== undefined && { isShared: Boolean(isShared) }),
                    // Only admins can reassign fleetManagerId to prevent hijacking
                    ...(isAdmin && fleetManagerId !== undefined && { fleetManagerId }),
                    ...(usage !== undefined && { usage: String(usage).toUpperCase() as any }),
                    ...(capacity !== undefined && { capacity: Number(capacity) }),
                }
            });

            return res.status(200).json({ success: true, vehicle: updatedVehicle });
        } catch (error: any) {
            console.error('Error updating vehicle:', error?.message || error);
            return res.status(500).json({ success: false, message: 'Internal server error updating vehicle' });
        }
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
}
