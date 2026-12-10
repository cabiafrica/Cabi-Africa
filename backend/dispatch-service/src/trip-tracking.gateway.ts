import {
  SubscribeMessage,
  WebSocketGateway,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '@cabi/backend/database';

const WS_ALLOWED_ORIGINS = (
  process.env.CORS_ORIGINS ||
  'https://cabi.africa,https://app.cabi.africa,https://admin.cabi.africa,https://dispatch.cabi.africa'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const DRIVER_DISCONNECT_GRACE_MS = Number(process.env.DRIVER_DISCONNECT_GRACE_MS || 60_000);
const URBAN_SPEED_KMH = 28;

@WebSocketGateway({
  cors: {
    origin:
      process.env.NODE_ENV === 'production'
        ? WS_ALLOWED_ORIGINS
        : [...WS_ALLOWED_ORIGINS, 'http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002', 'http://localhost:5173'],
    credentials: true,
  },
  namespace: '/trip-tracking',
})
export class TripTrackingGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;
  private logger: Logger = new Logger('TripTrackingGateway');
  private readonly disconnectTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private readonly activeDriverSockets: Map<string, Set<string>> = new Map();

  constructor(private prisma: PrismaService) { }

  afterInit(_server: Server) {
    this.logger.log('WebSocket Gateway Initialized on /trip-tracking');
  }

  private haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private verifySocketUser(client: Socket): { userId: string; driverProfileId?: string; role: string } | null {
    const rawToken =
      client.handshake?.auth?.token ||
      (typeof client.handshake?.headers?.authorization === 'string'
        ? client.handshake.headers.authorization.replace(/^Bearer\s+/i, '').trim()
        : undefined);
    const secret =
      process.env.JWT_SECRET ||
      process.env.SUPABASE_JWT_SECRET ||
      (process.env.NODE_ENV !== 'production' ? 'dev-only-jwt-secret-do-not-use-in-prod' : '');
    if (!rawToken || !secret) return null;
    try {
      const decoded = jwt.verify(String(rawToken), secret) as any;
      const userId = String(decoded?.sub || decoded?.id || decoded?.userId || '');
      if (!userId) return null;
      return {
        userId,
        driverProfileId: decoded?.driverProfileId || decoded?.driverProfile?.id,
        role: String(decoded?.role || 'USER').toUpperCase(),
      };
    } catch {
      return null;
    }
  }

  private async resolveDriverProfileId(client: Socket, requestedDriverId?: string): Promise<string | null> {
    const user = client.data?.user;
    if (!user) return null;

    if (['ADMIN', 'SUPER_ADMIN', 'DISPATCHER'].includes(user.role)) {
      if (!requestedDriverId) return null;
      const found = await this.prisma.driverProfile.findFirst({
        where: { OR: [{ id: requestedDriverId }, { userId: requestedDriverId }] },
        select: { id: true },
      });
      return found?.id || null;
    }

    if (user.role !== 'DRIVER') return null;

    if (!user.driverProfileId) {
      const profile = await this.prisma.driverProfile.findFirst({
        where: { userId: user.userId },
        select: { id: true },
      });
      if (profile?.id) {
        user.driverProfileId = profile.id;
      }
    }

    const resolvedId = user.driverProfileId;
    if (!resolvedId) return null;

    if (
      requestedDriverId &&
      requestedDriverId !== user.userId &&
      requestedDriverId !== resolvedId
    ) {
      return null;
    }
    return resolvedId;
  }

  private registerDriverSocket(driverProfileId: string, socketId: string) {
    const pendingTimer = this.disconnectTimers.get(driverProfileId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.disconnectTimers.delete(driverProfileId);
    }
    const sockets = this.activeDriverSockets.get(driverProfileId) || new Set<string>();
    sockets.add(socketId);
    this.activeDriverSockets.set(driverProfileId, sockets);
  }

  async handleConnection(client: Socket) {
    const user = this.verifySocketUser(client);
    if (!user) {
      this.logger.warn(`Rejected unauthenticated trip-tracking socket: ${client.id}`);
      client.disconnect(true);
      return;
    }
    client.data = { ...(client.data || {}), user };

    if (user.role === 'DRIVER') {
      try {
        const profileId = await this.resolveDriverProfileId(client);
        if (profileId) {
          this.registerDriverSocket(profileId, client.id);
          client.join(`driver:${profileId}`);
          client.join(`driver:${user.userId}`);
        }
      } catch (err: any) {
        this.logger.warn(`Failed resolving driverProfile on connect for ${user.userId}: ${err?.message}`);
      }
    }

    this.logger.log(`Client authenticated: ${client.id} (${user.userId}, ${user.role})`);
  }

  handleDisconnect(client: Socket) {
    const user = client.data?.user;
    const driverProfileId = user?.driverProfileId;
    this.logger.log(`Client disconnected: ${client.id}`);

    if (user?.role === 'DRIVER' && driverProfileId) {
      const sockets = this.activeDriverSockets.get(driverProfileId);
      if (sockets) {
        sockets.delete(client.id);
        if (sockets.size > 0) return;
        this.activeDriverSockets.delete(driverProfileId);
      }

      const existing = this.disconnectTimers.get(driverProfileId);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(async () => {
        this.disconnectTimers.delete(driverProfileId);
        if ((this.activeDriverSockets.get(driverProfileId)?.size || 0) > 0) return;

        try {
          const activeRide = await this.prisma.ride.findFirst({
            where: {
              driverId: driverProfileId,
              status: { in: ['DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'IN_PROGRESS'] },
            },
            select: { id: true },
          });
          if (activeRide) {
            this.logger.log(
              `Driver ${driverProfileId} disconnected during active ride ${activeRide.id}; keeping online for reconnect recovery.`
            );
            return;
          }
          await this.prisma.driverProfile.updateMany({
            where: { id: driverProfileId, isOnline: true },
            data: { isOnline: false },
          });
          this.logger.warn(
            `Driver ${driverProfileId} stayed disconnected for ${Math.round(DRIVER_DISCONNECT_GRACE_MS / 1000)}s with no active ride; switched OFFLINE.`
          );
        } catch (err: any) {
          this.logger.error(`Disconnect cleanup failed for driver ${driverProfileId}: ${err?.message}`);
        }
      }, DRIVER_DISCONNECT_GRACE_MS);

      this.disconnectTimers.set(driverProfileId, timer);
    }
  }

  @SubscribeMessage('joinDispatchMonitor')
  handleJoinDispatchMonitor(client: Socket): void {
    const role = String(client.data?.user?.role || '').toUpperCase();
    if (!['ADMIN', 'SUPER_ADMIN', 'DISPATCHER', 'OPERATIONS_MANAGER'].includes(role)) {
      this.logger.warn(`Blocked unauthorized joinDispatchMonitor from socket ${client.id} (${role || 'ANON'})`);
      return;
    }
    client.join('dispatch-monitors');
    this.logger.log(`Client ${client.id} joined dispatch-monitors room`);
  }

  @SubscribeMessage('joinTrip')
  async handleJoinTrip(client: Socket, tripId: string): Promise<void> {
    const user = client.data?.user;
    if (!user || !tripId || typeof tripId !== 'string') return;

    if (tripId === 'dispatch-monitors' || tripId.startsWith('driver:') || tripId.includes(':')) {
      this.logger.warn(`Blocked suspicious joinTrip room injection '${tripId}' by ${user.userId}`);
      return;
    }

    const isPrivileged = ['ADMIN', 'SUPER_ADMIN', 'DISPATCHER'].includes(String(user.role || '').toUpperCase());
    if (!isPrivileged) {
      const ride = await this.prisma.ride.findUnique({
        where: { id: tripId },
        select: { passengerId: true, driver: { select: { userId: true } } },
      });
      if (!ride || (ride.passengerId !== user.userId && ride.driver?.userId !== user.userId)) {
        this.logger.warn(`Rejected unauthorized joinTrip(${tripId}) by user ${user.userId}`);
        return;
      }
    }

    this.logger.log(`Client ${client.id} joining room for trip ${tripId}`);
    client.join(tripId);
  }

  @SubscribeMessage('updateDriverLocation')
  async handleUpdateLocation(
    client: Socket,
    payload: { driverId?: string; tripId?: string; lat: number; lng: number; heading?: number; speed?: number }
  ): Promise<void> {
    const driverProfileId = await this.resolveDriverProfileId(client, payload?.driverId);
    if (!driverProfileId) return;

    const lat = Number(payload?.lat);
    const lng = Number(payload?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

    const heading =
      typeof payload?.heading === 'number' && Number.isFinite(payload.heading) ? payload.heading : undefined;
    const speed =
      typeof payload?.speed === 'number' && Number.isFinite(payload.speed) ? payload.speed : undefined;
    const updatedAt = new Date().toISOString();

    try {
      await this.prisma.driverProfile.update({
        where: { id: driverProfileId },
        data: {
          currentLocation: {
            lat,
            lng,
            ...(heading !== undefined ? { heading } : {}),
            ...(speed !== undefined ? { speed } : {}),
            updatedAt,
          } as any,
        },
      });
    } catch (e: any) {
      this.logger.error(`Failed to update driver location: ${e.message}`);
    }

    const requestedTripId =
      payload?.tripId && !payload.tripId.includes(':') && payload.tripId !== 'dispatch-monitors'
        ? payload.tripId
        : undefined;

    try {
      const assignedRide = requestedTripId
        ? await this.prisma.ride.findFirst({
            where: { id: requestedTripId, driverId: driverProfileId },
            select: { id: true, status: true, pickupLocation: true, dropoffLocation: true },
          })
        : await this.prisma.ride.findFirst({
            where: {
              driverId: driverProfileId,
              status: { in: ['DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'IN_PROGRESS'] },
            },
            select: { id: true, status: true, pickupLocation: true, dropoffLocation: true },
            orderBy: { createdAt: 'desc' },
          });

      if (assignedRide) {
        const target =
          assignedRide.status === 'IN_PROGRESS'
            ? (assignedRide.dropoffLocation as any)
            : (assignedRide.pickupLocation as any);
        let etaMinutes: number | undefined;
        let distanceRemainingKm: number | undefined;
        if (target && typeof target.lat === 'number' && typeof target.lng === 'number') {
          distanceRemainingKm = Number(this.haversineKm(lat, lng, target.lat, target.lng).toFixed(2));
          etaMinutes = Math.max(1, Math.ceil((distanceRemainingKm / URBAN_SPEED_KMH) * 60));
        }

        this.server?.to(assignedRide.id).emit('locationUpdate', {
          tripId: assignedRide.id,
          driverId: driverProfileId,
          lat,
          lng,
          heading,
          speed,
          etaMinutes,
          distanceRemainingKm,
          updatedAt,
        });
      }
    } catch (e: any) {
      this.logger.warn(`Could not broadcast trip locationUpdate for ${driverProfileId}: ${e?.message}`);
    }

    this.server?.to('dispatch-monitors').emit('globalDriverUpdate', {
      driverId: driverProfileId,
      lat,
      lng,
      heading,
      speed,
      updatedAt,
    });
  }

  @SubscribeMessage('driverGoOnline')
  async handleDriverOnline(client: Socket, driverId?: string): Promise<void> {
    const driverProfileId = await this.resolveDriverProfileId(client, driverId);
    if (!driverProfileId) return;

    this.registerDriverSocket(driverProfileId, client.id);
    const existing = await this.prisma.driverProfile.findUnique({
      where: { id: driverProfileId },
      select: { currentLocation: true },
    });
    const loc =
      existing?.currentLocation && typeof existing.currentLocation === 'object'
        ? { ...(existing.currentLocation as Record<string, any>), updatedAt: new Date().toISOString() }
        : undefined;

    await this.prisma.driverProfile.update({
      where: { id: driverProfileId },
      data: {
        isOnline: true,
        ...(loc ? { currentLocation: loc as any } : {}),
      },
    });
    this.logger.log(`Driver ${driverProfileId} is now ONLINE`);
  }

  @SubscribeMessage('driverGoOffline')
  async handleDriverOffline(client: Socket, driverId?: string): Promise<void> {
    const driverProfileId = await this.resolveDriverProfileId(client, driverId);
    if (!driverProfileId) return;

    const pendingTimer = this.disconnectTimers.get(driverProfileId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.disconnectTimers.delete(driverProfileId);
    }

    await this.prisma.driverProfile.update({
      where: { id: driverProfileId },
      data: { isOnline: false },
    });
    this.logger.log(`Driver ${driverProfileId} is now OFFLINE`);
  }

  /**
   * Broadcast a ride request to a specific driver
   */
  broadcastRideRequest(driverId: string, ride: any) {
    if (!this.server) return;
    this.logger.log(`Broadcasting ride ${ride.id} to driver ${driverId}`);
    this.server.to(`driver:${driverId}`).emit('newRideRequest', ride);
    this.server.to(`driver:${driverId}`).emit(`driver:${driverId}:rideRequest`, ride);
  }

  emitTripStatus(tripId: string, status: string, ride: any, driverId?: string | null) {
    if (!this.server) return;
    const payload = { tripId, status, ride, updatedAt: new Date().toISOString() };
    this.server.to(tripId).emit('statusUpdate', payload);
    if (driverId) {
      this.server.to(`driver:${driverId}`).emit('statusUpdate', payload);
    }
    this.server.to('dispatch-monitors').emit('tripUpdate', ride);
  }

  emitRideCancelled(
    tripId: string,
    ride: any,
    reason: string,
    cancelledBy: 'PASSENGER' | 'DRIVER' | 'SYSTEM',
    driverId?: string | null,
    waitFee = 0,
  ) {
    if (!this.server) return;
    const payload = {
      tripId,
      status: 'CANCELLED',
      ride,
      reason,
      cancelledBy,
      assessedWaitFee: waitFee,
      updatedAt: new Date().toISOString(),
    };
    this.server.to(tripId).emit('rideCancelled', payload);
    this.server.to(tripId).emit('statusUpdate', payload);
    if (driverId) {
      this.server.to(`driver:${driverId}`).emit('rideCancelled', payload);
      this.server.to(`driver:${driverId}`).emit('statusUpdate', payload);
    }
    this.server.to('dispatch-monitors').emit('tripUpdate', ride);
  }

  @SubscribeMessage('driverJoinRoom')
  async handleDriverJoinRoom(client: Socket, driverId?: string) {
    const driverProfileId = await this.resolveDriverProfileId(client, driverId);
    if (!driverProfileId) return;
    this.registerDriverSocket(driverProfileId, client.id);
    client.join(`driver:${driverProfileId}`);
    if (client.data?.user?.userId) {
      client.join(`driver:${client.data.user.userId}`);
    }
    this.logger.log(`Driver ${driverProfileId} joined personal room`);
  }
}
