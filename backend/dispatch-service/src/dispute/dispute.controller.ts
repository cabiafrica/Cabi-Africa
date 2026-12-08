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
import { DisputeService } from './dispute.service';
import {
  FileDisputeDto,
  DriverAppealDto,
  AdjudicateDisputeDto,
} from './dispute.types';

@Controller('disputes')
export class DisputeController {
  constructor(private readonly disputeService: DisputeService) {}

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
    const perms: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
    return (
      role === 'ADMIN' ||
      role === 'SUPER_ADMIN' ||
      role === 'DISPATCHER' ||
      perms.some((p) => p.startsWith('OCCURRENCE_') || p.startsWith('DISPATCH_') || p === 'SUPER_ADMIN')
    );
  }

  private assertAdmin(req: any): any {
    const user = this.assertAuthenticated(req);
    if (!this.isAdmin(user)) {
      throw new ForbiddenException('Administrator privileges required.');
    }
    return user;
  }

  /**
   * Pre-check trajectory detour and fair recalculated fare
   */
  @Get('assess/:tripId')
  async assessTrip(@Param('tripId') tripId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const assessment = await this.disputeService.assessTripTrajectory(
      tripId,
      user.id || user.sub,
    );
    return {
      success: true,
      assessment,
    };
  }

  /**
   * Passenger files a fare dispute
   */
  @Post('file')
  @HttpCode(HttpStatus.OK)
  async fileDispute(@Body() body: FileDisputeDto, @Req() req: any) {
    const user = this.extractUser(req);
    if (!user) throw new UnauthorizedException('Valid authentication credentials required');

    const result = await this.disputeService.fileDispute(
      user.id || user.sub,
      body,
    );

    return {
      success: true,
      ...result,
      message:
        result.claim.status === 'AUTO_RESOLVED_VOUCHER'
          ? `Fare adjustment auto-approved! KES ${result.claim.awardedVoucherAmount} voucher issued: ${result.claim.voucherCode}`
          : 'Dispute submitted. Queued for Senior Adjudication review.',
    };
  }

  /**
   * Driver submits appeal within 48h
   */
  @Post(':id/appeal')
  submitAppeal(
    @Param('id') id: string,
    @Body() body: DriverAppealDto,
    @Req() req: any,
  ) {
    const user = this.extractUser(req);
    if (!user) throw new UnauthorizedException('Authentication required');

    const claim = this.disputeService.driverSubmitAppeal(
      id,
      user.id || user.sub,
      body,
    );

    return {
      success: true,
      claim,
      message: 'Appeal submitted successfully. Hearing desk notified.',
    };
  }

  /**
   * Admin adjudicates dispute
   */
  @Post(':id/adjudicate')
  adjudicate(
    @Param('id') id: string,
    @Body() body: AdjudicateDisputeDto,
    @Req() req: any,
  ) {
    const user = this.assertAdmin(req);
    const claim = this.disputeService.adjudicateDispute(
      id,
      user.id || user.sub,
      body,
    );

    return {
      success: true,
      claim,
      message: `Dispute adjudicated: ${claim.status}.`,
    };
  }

  /**
   * Get dispute details
   */
  @Get(':id')
  getDispute(@Param('id') id: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const claim = this.disputeService.getClaim(id);
    const callerId = user.id || user.sub;
    if (
      !this.isAdmin(user) &&
      claim.passengerId !== callerId &&
      claim.driverId !== callerId &&
      claim.driverId !== user.driverProfileId
    ) {
      throw new ForbiddenException('Not authorized to view this dispute.');
    }
    return {
      success: true,
      claim,
    };
  }

  /**
   * List disputes for current user
   */
  @Get('user/:userId')
  listUserDisputes(@Param('userId') userId: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const callerId = user.id || user.sub;
    if (!this.isAdmin(user) && callerId !== userId && user.driverProfileId !== userId) {
      throw new ForbiddenException('Not authorized to view disputes for another user.');
    }
    return {
      success: true,
      claims: this.disputeService.listUserDisputes(userId),
    };
  }

  /**
   * List all disputes for admin panel
   */
  @Get()
  listAll(@Req() req: any) {
    this.assertAdmin(req);
    return {
      success: true,
      claims: this.disputeService.listAllDisputes(),
    };
  }
}
