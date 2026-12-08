import { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) return;

    const { passengerId, rideId } = req.query;

    if (!passengerId && !rideId) {
        return res.status(400).json({ message: 'Missing passengerId or rideId' });
    }

    const callerId = String(caller.sub || caller.id);
    const isPrivileged = ['ADMIN', 'SUPER_ADMIN', 'DISPATCHER'].includes(String(caller.role || '').toUpperCase());

    if (passengerId && !isPrivileged && String(passengerId) !== callerId) {
        return res.status(403).json({ message: 'Forbidden: Cannot view another passenger ride status.' });
    }

    try {
        const whereClause: Record<string, unknown> = rideId
            ? { id: rideId as string }
            : {
                  passengerId: (passengerId as string) || callerId,
                  status: {
                      in: ['REQUESTED', 'MATCHING', 'DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'IN_PROGRESS'],
                  },
              };

        const ride = await prisma.ride.findFirst({
            where: whereClause,
            include: {
                driver: {
                    include: {
                        user: {
                            select: {
                                id: true,
                                fullName: true,
                                phone: true,
                                averageRating: true,
                                passportPhotoUrl: true,
                            },
                        },
                        vehicles: true,
                    },
                },
            },
            orderBy: {
                createdAt: 'desc',
            },
        });

        if (!ride) {
            return res.status(404).json({ message: 'No active ride found' });
        }

        if (!isPrivileged && ride.passengerId !== callerId && ride.driver?.userId !== callerId) {
            return res.status(403).json({ message: 'Forbidden: Not authorized to view this ride.' });
        }

        const tripCode = (ride as any).tripCode || (ride.pickupLocation as any)?.tripCode || ride.id;
        return res.status(200).json({ ...ride, tripCode });
    } catch (error) {
        console.error('Fetch ride status error:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}
