import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Req,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { LostAndFoundService } from './lost-and-found.service';
import {
  ReportLostItemDto,
  DriverConfirmCustodyDto,
  VerifyHandoverDto,
} from './lost-and-found.types';

@Controller('lost-and-found')
export class LostAndFoundController {
  constructor(private readonly lostAndFoundService: LostAndFoundService) {}

  private extractUser(req: any): any {
    if (req?.user) return req.user;
    let user = null;
    const authHeader = req?.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const secret =
        process.env.JWT_SECRET ||
        (process.env.NODE_ENV !== 'production'
          ? 'dev-only-jwt-secret-do-not-use-in-prod'
          : '');
      if (secret) {
        try {
          user = jwt.verify(token, secret) as any;
        } catch {
          user = null;
        }
      }
    }

    if (!user && process.env.NODE_ENV === 'development' && process.env.ALLOW_DEV_AUTH_BYPASS === 'true') {
      const devUserId = req?.headers?.['x-user-id'] || 'dev-user';
      const devUserRole = (req?.headers?.['x-user-role'] as string) || 'PASSENGER';
      return { id: devUserId, role: devUserRole.toUpperCase(), fullName: 'Dev User' };
    }

    return user;
  }

  private assertAuthenticated(req: any): any {
    const user = this.extractUser(req);
    if (!user) throw new UnauthorizedException('Authentication required.');
    return user;
  }

  private isAdmin(user: any): boolean {
    const role = String(user?.role || '').toUpperCase();
    return role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'DISPATCHER';
  }

  private sanitizeIncidentForCaller(incident: any, user: any): any {
    if (!incident) return incident;
    const callerId = user?.id || user?.sub;
    const canSeePin = this.isAdmin(user) || incident.passengerId === callerId;
    if (canSeePin) return incident;
    const { handoverPin: _redacted, ...rest } = incident;
    return rest;
  }

  /**
   * Driver App Legacy / Common POST endpoint compatibility
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  async handleDriverOfficeDropoff(
    @Body()
    body: {
      description: string;
      reporterRole?: string;
      tripCode: string;
      droppedAtOffice?: boolean;
    },
    @Req() req: any,
  ) {
    const user = this.assertAuthenticated(req);
    const callerId = user.id || user.sub;
    // Find or create incident for this trip
    let incident = this.lostAndFoundService.getIncidentByTrip(body.tripCode);
    if (!incident) {
      incident = await this.lostAndFoundService.reportLostItem(callerId, {
        tripId: body.tripCode,
        category: 'OTHER',
        description: body.description || 'Driver turned in left property',
      });
    }

    const updated = await this.lostAndFoundService.driverConfirmCustody(
      incident.id,
      callerId,
      {
        itemFound: true,
        droppedAtOffice: body.droppedAtOffice ?? true,
        officeLocation: 'Cabi Partner Hub (Westlands HQ)',
        driverNotes: body.description,
      },
    );

    return {
      success: true,
      incident: this.sanitizeIncidentForCaller(updated, user),
      message: 'Item recorded! Passenger notified to collect with Handover PIN.',
    };
  }

  /**
   * Passenger reports a lost item
   */
  @Post('report')
  async reportLostItem(@Body() body: ReportLostItemDto, @Req() req: any) {
    const user = this.extractUser(req);
    if (!user) throw new UnauthorizedException('Valid authentication credentials required');

    const incident = await this.lostAndFoundService.reportLostItem(
      user.id || user.sub,
      body,
    );

    return {
      success: true,
      incident,
      message: 'Lost item report registered with Police OB Number. Driver notified.',
    };
  }

  /**
   * Driver confirms finding item or reports office drop-off
   */
  @Post(':id/driver-confirm')
  async confirmCustody(
    @Param('id') id: string,
    @Body() body: DriverConfirmCustodyDto,
    @Req() req: any,
  ) {
    const user = this.assertAuthenticated(req);
    const incident = await this.lostAndFoundService.driverConfirmCustody(
      id,
      user.id || user.sub,
      body,
    );

    return {
      success: true,
      incident: this.sanitizeIncidentForCaller(incident, user),
      message: body.itemFound ? 'Custody confirmed. Passenger alerted.' : 'Item marked not found.',
    };
  }

  /**
   * Passenger adds an extra voluntary reward tip held in escrow
   */
  @Post(':id/escrow-reward')
  escrowReward(@Param('id') id: string, @Body() body: { amount: number }, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const numericAmount = Number(body?.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 50000) {
      throw new BadRequestException('Valid tip amount (1–50,000 KES) required');
    }

    const existing = this.lostAndFoundService.getIncident(id);
    if (!this.isAdmin(user) && existing.passengerId !== (user.id || user.sub)) {
      throw new ForbiddenException('Only the reporting passenger can add a reward escrow.');
    }

    const incident = this.lostAndFoundService.escrowVoluntaryReward(id, numericAmount);
    return {
      success: true,
      incident,
      message: `Voluntary tip of KES ${numericAmount} escrowed. Driver notified.`,
    };
  }

  /**
   * Driver submits 4-digit Handover PIN + photo proof to release return funds
   */
  @Post(':id/verify-handover')
  async verifyHandover(
    @Param('id') id: string,
    @Body() body: VerifyHandoverDto,
    @Req() req: any,
  ) {
    const user = this.assertAuthenticated(req);
    const result = await this.lostAndFoundService.verifyHandoverAndReleaseFunds(
      id,
      user.id || user.sub,
      body,
    );

    return {
      success: true,
      ...result,
      incident: this.sanitizeIncidentForCaller(result.incident, user),
      message: `Handover verified! KES ${result.disbursedAmount} credited to driver wallet. Case resolved.`,
    };
  }

  /**
   * Fetch incident details
   */
  @Get(':id')
  getIncident(@Param('id') id: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const incident = this.lostAndFoundService.getIncident(id);
    const callerId = user.id || user.sub;
    if (
      !this.isAdmin(user) &&
      incident.passengerId !== callerId &&
      incident.driverId !== callerId &&
      incident.driverId !== user.driverProfileId
    ) {
      throw new ForbiddenException('Not authorized to view this lost-item incident.');
    }
    return {
      success: true,
      incident: this.sanitizeIncidentForCaller(incident, user),
    };
  }

  /**
   * Fetch incident by Trip ID
   */
  @Get('trip/:tripId')
  getIncidentByTrip(@Param('tripId') tripId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const incident = this.lostAndFoundService.getIncidentByTrip(tripId);
    if (incident) {
      const callerId = user.id || user.sub;
      if (
        !this.isAdmin(user) &&
        incident.passengerId !== callerId &&
        incident.driverId !== callerId &&
        incident.driverId !== user.driverProfileId
      ) {
        throw new ForbiddenException('Not authorized to view this trip incident.');
      }
    }
    return {
      success: true,
      incident: incident ? this.sanitizeIncidentForCaller(incident, user) : null,
    };
  }

  /**
   * List all incidents (for admin/dispatch overview)
   */
  @Get()
  listIncidents(@Req() req: any) {
    const user = this.assertAuthenticated(req);
    if (!this.isAdmin(user)) {
      throw new ForbiddenException('Administrator or Dispatcher privileges required.');
    }
    return {
      success: true,
      incidents: this.lostAndFoundService.listIncidents(),
    };
  }
}
