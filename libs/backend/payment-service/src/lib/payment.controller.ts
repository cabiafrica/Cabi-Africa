import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PaymentService } from './payment.service';

function extractCallerId(req: any): string {
  const userId = req?.user?.sub || req?.user?.id || req?.user?.userId;
  if (!userId) {
    throw new UnauthorizedException('Could not extract user identity from token.');
  }
  return String(userId);
}

function isFinanceAdmin(req: any): boolean {
  const user = req?.user;
  if (!user) return false;
  const role = String(user.role || '').toUpperCase();
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
  const perms: string[] = Array.isArray(user.permissions) ? user.permissions : [];
  return perms.some((p) => p.startsWith('FINANCE_') || p === 'SUPER_ADMIN');
}

@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  private assertSelfOrAdmin(req: any, targetUserId: string): void {
    const callerId = extractCallerId(req);
    const callerDriverProfileId = req?.user?.driverProfile?.id || req?.user?.driverProfileId;
    if (callerId !== targetUserId && callerDriverProfileId !== targetUserId && !isFinanceAdmin(req)) {
      throw new ForbiddenException('You are not authorized to access or modify another user wallet.');
    }
  }

  /**
   * GET /api/payment/wallet
   * Returns persistent Postgres wallet, transactions, and default payout method for the authenticated user.
   */
  @Get('wallet')
  async getMyWallet(@Req() req: any) {
    const userId = extractCallerId(req);
    return this.paymentService.getWallet(userId);
  }

  @Get('wallet/:userId')
  getWallet(@Req() req: any, @Param('userId') userId: string) {
    this.assertSelfOrAdmin(req, userId);
    return this.paymentService.getWallet(userId);
  }

  @Post('wallet/:userId/topup')
  topUp(@Req() req: any, @Param('userId') userId: string, @Body() body: any) {
    if (!isFinanceAdmin(req)) {
      throw new ForbiddenException(
        'Direct wallet top-up requires administrative finance privileges or verified payment settlement.',
      );
    }
    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Top-up amount must be a positive number.');
    }
    return this.paymentService.topUpWallet(userId, amount, body?.referenceId, body?.description);
  }

  @Post('process')
  processPayment(@Req() req: any, @Body() body: any) {
    this.assertSelfOrAdmin(req, body?.payerId);
    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Payment amount must be a positive number.');
    }
    return this.paymentService.processPayment(
      body.rideId,
      amount,
      body.method,
      body.payerId,
      body.payeeId,
      body.idempotencyKey,
    );
  }

  @Post('tip')
  processTip(@Req() req: any, @Body() body: any) {
    this.assertSelfOrAdmin(req, body?.passengerId);
    const tipAmount = Number(body?.tipAmount);
    if (!Number.isFinite(tipAmount) || tipAmount <= 0) {
      throw new BadRequestException('Tip amount must be a positive number.');
    }
    return this.paymentService.processTip(
      body.rideId,
      tipAmount,
      body.passengerId,
      body.driverId,
      body.method,
    );
  }
}

@Controller('earnings')
export class EarningsController {
  constructor(private readonly paymentService: PaymentService) {}

  private resolveAuthorizedTarget(req: any, driverId?: string): string {
    const callerId = extractCallerId(req);
    const callerDriverProfileId = req?.user?.driverProfile?.id || req?.user?.driverProfileId;
    const targetId = driverId && driverId !== 'driver-default' ? driverId : callerId;
    if (targetId !== callerId && targetId !== callerDriverProfileId && !isFinanceAdmin(req)) {
      throw new ForbiddenException('You are not authorized to access another driver earnings balance.');
    }
    return targetId === callerDriverProfileId ? callerId : targetId;
  }

  @Get('balance')
  async getEarningsBalance(@Req() req: any, @Query('driverId') driverId?: string) {
    const lookupId = this.resolveAuthorizedTarget(req, driverId);
    const wallet = await this.paymentService.getWallet(lookupId);
    return {
      balance: Number(wallet?.balance ?? 0),
      currency: wallet?.currency || 'KES',
    };
  }

  @Get('dashboard')
  async getEarningsDashboard(@Req() req: any, @Query('driverId') driverId?: string) {
    const lookupId = this.resolveAuthorizedTarget(req, driverId);
    return this.paymentService.getEarningsDashboard(lookupId);
  }

  @Get('history')
  async getEarningsHistory(
    @Req() req: any,
    @Query('driverId') driverId?: string,
    @Query('period') period?: 'TODAY' | 'WEEK' | 'MONTH',
  ) {
    const lookupId = this.resolveAuthorizedTarget(req, driverId);
    const safePeriod = period === 'TODAY' || period === 'MONTH' ? period : 'WEEK';
    return this.paymentService.getEarningsHistory(lookupId, safePeriod);
  }
}

@Controller('payouts')
export class PayoutsController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post('request')
  async requestPayout(@Req() req: any, @Body() body: any) {
    const callerId = extractCallerId(req);
    return this.paymentService.requestPayout(callerId, {
      amount: Number(body?.amount),
      paymentMethod: body?.paymentMethod,
      payoutMethodId: body?.payoutMethodId,
    });
  }

  @Get('history')
  async getMyPayoutHistory(@Req() req: any) {
    const callerId = extractCallerId(req);
    return this.paymentService.getPayoutHistory(callerId);
  }

  @Get('pending')
  async getPendingPayouts(@Req() req: any) {
    if (!isFinanceAdmin(req)) {
      throw new ForbiddenException('Finance or Admin privileges required to view pending payouts.');
    }
    return this.paymentService.getAdminPayoutQueue('PENDING');
  }

  @Get('settled')
  async getSettledPayouts(@Req() req: any) {
    if (!isFinanceAdmin(req)) {
      throw new ForbiddenException('Finance or Admin privileges required to view settled payouts.');
    }
    return this.paymentService.getAdminPayoutQueue('SETTLED');
  }

  @Post('batch-disburse')
  async batchDisburse(@Req() req: any, @Body() body: any) {
    if (!isFinanceAdmin(req)) {
      throw new ForbiddenException('Finance or Admin privileges required to disburse payouts.');
    }
    const adminId = extractCallerId(req);
    return this.paymentService.batchDisbursePayouts(adminId, {
      payoutIds: body?.payoutIds,
      driverIds: body?.driverIds,
    });
  }

  @Post(':id/reject')
  async rejectPayout(@Req() req: any, @Param('id') payoutId: string, @Body() body: any) {
    if (!isFinanceAdmin(req)) {
      throw new ForbiddenException('Finance or Admin privileges required to reject payouts.');
    }
    const adminId = extractCallerId(req);
    return this.paymentService.rejectPayout(adminId, payoutId, body?.reason);
  }
}

@Controller('payout-methods')
export class PayoutMethodsController {
  constructor(private readonly paymentService: PaymentService) {}

  @Get()
  listMyPayoutMethods(@Req() req: any) {
    const callerId = extractCallerId(req);
    return this.paymentService.listPayoutMethods(callerId);
  }

  @Post()
  addMyPayoutMethod(@Req() req: any, @Body() body: any) {
    const callerId = extractCallerId(req);
    return this.paymentService.addPayoutMethod(callerId, {
      type: body?.type,
      bankName: body?.bankName,
      accountName: body?.accountName,
      accountNumber: body?.accountNumber || body?.details,
    });
  }

  @Patch(':id/default')
  setDefaultPayoutMethod(@Req() req: any, @Param('id') id: string) {
    const callerId = extractCallerId(req);
    return this.paymentService.setDefaultPayoutMethod(callerId, id);
  }

  @Delete(':id')
  deletePayoutMethod(@Req() req: any, @Param('id') id: string) {
    const callerId = extractCallerId(req);
    return this.paymentService.deletePayoutMethod(callerId, id);
  }
}
