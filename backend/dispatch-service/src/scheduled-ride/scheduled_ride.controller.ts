import {
  Controller,
  Delete,
  Get,
  Param,
  Body,
  Query,
  Req,
  HttpCode,
  Post,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import { ScheduledRideService, CreateScheduledRideInput } from './scheduled_ride.service';

const ADMIN_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'DISPATCHER', 'OPERATIONS_MANAGER']);

@Controller('scheduled-rides')
export class ScheduledRideController {
  constructor(private readonly scheduledRideService: ScheduledRideService) {}

  private extractUser(req: any): any {
    if (req?.user) return req.user;
    const internalKey = process.env.INTERNAL_API_KEY;
    const providedKey = req?.headers?.['x-internal-api-key'];
    if (internalKey && providedKey && typeof providedKey === 'string') {
      try {
        const a = Buffer.from(internalKey);
        const b = Buffer.from(providedKey);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return { id: 'system-internal', role: 'SUPER_ADMIN', permissions: ['SUPER_ADMIN'] };
        }
      } catch {
        // continue
      }
    }
    let user = req?.user;
    if (!user && req?.headers?.authorization?.startsWith('Bearer ')) {
      const token = req.headers.authorization.substring(7);
      const secret =
        process.env.JWT_SECRET ||
        (process.env.NODE_ENV !== 'production' ? 'dev-only-jwt-secret-do-not-use-in-prod' : '');
      if (secret) {
        try {
          user = jwt.verify(token, secret) as any;
        } catch {
          user = null;
        }
      }
    }
    return user;
  }

  private assertAuthenticated(req: any): any {
    const user = this.extractUser(req);
    if (!user || (!user.id && !user.userId && !user.sub)) {
      throw new UnauthorizedException('Authentication required');
    }
    return user;
  }

  private resolveUserId(user: any): string {
    return (user.id || user.userId || user.sub).toString();
  }

  private isAdmin(user: any): boolean {
    const role = (user.role || '').toString().toUpperCase();
    return ADMIN_ROLES.has(role);
  }

  @Post()
  async createScheduledRide(@Body() body: Record<string, any>, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.createScheduledRide(
      this.resolveUserId(user),
      body as CreateScheduledRideInput,
    );
  }

  @Get('my')
  async getPassengerScheduledRides(@Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.getPassengerRides(this.resolveUserId(user));
  }

  @Get('available')
  async getAvailableScheduledRides(@Req() req: any) {
    this.assertAuthenticated(req);
    return this.scheduledRideService.getAvailableRides();
  }

  @Get('driver/my')
  async getDriverAssignedRides(@Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.getAssignedRides(this.resolveUserId(user));
  }

  // Legacy alias preserved for backward compatibility
  @Get('my-rides')
  async getAssignedRidesLegacy(@Req() req: any) {
    const user = this.assertAuthenticated(req);
    const role = (user.role || '').toString().toUpperCase();
    if (role === 'DRIVER') {
      return this.scheduledRideService.getAssignedRides(this.resolveUserId(user));
    }
    return this.scheduledRideService.getPassengerRides(this.resolveUserId(user));
  }

  @Get('admin')
  async getAdminScheduledRides(@Query('status') status: string | undefined, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    if (!this.isAdmin(user)) {
      throw new ForbiddenException('Admin or Dispatcher access required');
    }
    return this.scheduledRideService.getAdminScheduledRides(status);
  }

  @Post(':id/accept')
  async acceptScheduledRide(@Param('id') rideId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.acceptScheduledRide(rideId, this.resolveUserId(user));
  }

  @Delete(':id')
  @HttpCode(200)
  async deleteScheduledRide(@Param('id') rideId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.cancelScheduledRide(
      rideId,
      this.resolveUserId(user),
      this.isAdmin(user),
    );
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancelScheduledRide(@Param('id') rideId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.cancelScheduledRide(
      rideId,
      this.resolveUserId(user),
      this.isAdmin(user),
    );
  }

  @Post(':id/cancel-by-driver')
  @HttpCode(200)
  async cancelByDriver(@Param('id') rideId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    return this.scheduledRideService.cancelByDriver(rideId, this.resolveUserId(user));
  }
}
