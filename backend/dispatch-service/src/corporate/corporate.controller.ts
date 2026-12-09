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
import { CorporateService } from './corporate.service';
import {
  CorporateAccount,
  CostCenter,
  CorporateEmployee,
  CorporateTripAuthorization,
  CorporateInvoice,
} from './corporate.types';

@Controller('corporate')
export class CorporateController {
  constructor(private readonly corporateService: CorporateService) {}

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
      const devUserId = req?.headers?.['x-user-id'] || 'dev-corp-user';
      const devUserRole = (req?.headers?.['x-user-role'] as string) || 'PASSENGER';
      return { id: devUserId, role: devUserRole.toUpperCase(), fullName: 'Corporate User' };
    }

    return user;
  }

  private isPlatformAdminUser(user: any): boolean {
    const role = String(user?.role || '').toUpperCase();
    const perms: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
    return (
      role === 'ADMIN' ||
      role === 'SUPER_ADMIN' ||
      perms.some((p) => p.startsWith('FINANCE_') || p.startsWith('ORGANIZATION_') || p === 'SUPER_ADMIN')
    );
  }

  private assertPlatformAdmin(req: any): any {
    const user = this.assertAuthenticated(req);
    if (!this.isPlatformAdminUser(user)) {
      throw new ForbiddenException('Platform Administrator privileges required.');
    }
    return user;
  }

  private assertCorporateAccountAdmin(req: any, accountId?: string): any {
    const user = this.assertAuthenticated(req);
    if (this.isPlatformAdminUser(user)) return user;

    const role = String(user.role || '').toUpperCase();
    const callerOrgId = user.orgId || user.organizationId || user.corporateAccountId;
    if (role === 'CORPORATE_ADMIN' && accountId && callerOrgId && callerOrgId === accountId) {
      return user;
    }

    throw new ForbiddenException('Access denied: Corporate Administrator privileges for this organization required.');
  }

  private assertAuthenticated(req: any): any {
    const user = this.extractUser(req);
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return user;
  }

  private assertAccountAccess(req: any, accountId: string): any {
    const user = this.assertAuthenticated(req);
    const role = String(user.role || '').toUpperCase();
    const perms: string[] = Array.isArray(user.permissions) ? user.permissions : [];
    const isAdmin =
      role === 'ADMIN' ||
      role === 'SUPER_ADMIN' ||
      role === 'DISPATCHER' ||
      perms.some((p) => p.startsWith('FINANCE_') || p.startsWith('ORGANIZATION_') || p === 'SUPER_ADMIN');
    if (isAdmin) return user;

    const callerOrgId = user.orgId || user.organizationId || user.corporateAccountId;
    if (callerOrgId && callerOrgId === accountId) {
      return user;
    }

    throw new ForbiddenException('Access denied: you are not authorized to view this corporate account.');
  }

  // --- Corporate Accounts ---

  @Get('accounts')
  listAccounts(@Req() req: any) {
    this.assertPlatformAdmin(req);
    return {
      success: true,
      accounts: this.corporateService.listAccounts(),
    };
  }

  @Post('accounts')
  createAccount(@Req() req: any, @Body() body: Partial<CorporateAccount>) {
    this.assertPlatformAdmin(req);
    if (!body?.companyName) {
      throw new BadRequestException('companyName is required');
    }
    const account = this.corporateService.createAccount(body);
    return {
      success: true,
      account,
      message: 'Corporate account established successfully.',
    };
  }

  @Get('accounts/:id')
  getAccount(@Req() req: any, @Param('id') id: string) {
    this.assertAccountAccess(req, id);
    const account = this.corporateService.getAccount(id);
    const costCenters = this.corporateService.listCostCenters(id);
    return {
      success: true,
      account,
      costCenters,
      availableCredit: account.creditLimit * (1 + account.graceBufferPercent / 100) - account.creditUsed,
    };
  }

  // --- Cost Centers ---

  @Post('cost-centers')
  createCostCenter(@Req() req: any, @Body() body: Partial<CostCenter>) {
    if (!body?.corporateAccountId) {
      throw new BadRequestException('corporateAccountId is required');
    }
    this.assertCorporateAccountAdmin(req, body.corporateAccountId);
    const cc = this.corporateService.createCostCenter(body);
    return {
      success: true,
      costCenter: cc,
    };
  }

  @Get('cost-centers/:accountId')
  listCostCenters(@Req() req: any, @Param('accountId') accountId: string) {
    this.assertAccountAccess(req, accountId);
    return {
      success: true,
      costCenters: this.corporateService.listCostCenters(accountId),
    };
  }

  // --- Employee Enrolment ---

  @Post('employees')
  enrolEmployee(@Req() req: any, @Body() body: Partial<CorporateEmployee>) {
    if (!body?.corporateAccountId) {
      throw new BadRequestException('corporateAccountId is required');
    }
    this.assertCorporateAccountAdmin(req, body.corporateAccountId);
    const emp = this.corporateService.enrolEmployee(body);
    return {
      success: true,
      employee: emp,
      message: 'Employee enrolled in corporate cost center successfully.',
    };
  }

  // --- Pre-Trip Authorization Flow ---

  @Post('authorize-trip')
  @HttpCode(HttpStatus.OK)
  async requestTripAuthorization(
    @Body()
    body: {
      pickup: { address: string; latitude: number; longitude: number };
      dropoff: { address: string; latitude: number; longitude: number };
      estimatedFare: number;
      vehicleType?: string;
      purpose?: string;
    },
    @Req() req: any,
  ) {
    const user = this.extractUser(req);
    if (!user) throw new UnauthorizedException('Valid authentication credentials required');

    return this.corporateService.requestTripAuthorization({
      userId: user.id || user.sub,
      pickup: body.pickup,
      dropoff: body.dropoff,
      estimatedFare: Number(body.estimatedFare || 300),
      vehicleType: body.vehicleType || 'STANDARD',
      purpose: body.purpose,
    });
  }

  // --- Manager Sign-off ---

  @Post('approvals/:id/approve')
  async approveTrip(@Param('id') id: string, @Req() req: any) {
    const authRecord = this.corporateService.getAuthorization(id);
    const user = this.assertCorporateAccountAdmin(req, authRecord.corporateAccountId);
    const result = await this.corporateService.approveTrip(id, user.id || user.sub);
    return {
      success: true,
      ...result,
      message: 'Trip approved and dispatched to matching queue.',
    };
  }

  @Post('approvals/:id/reject')
  rejectTrip(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Req() req: any,
  ) {
    const authRecord = this.corporateService.getAuthorization(id);
    const user = this.assertCorporateAccountAdmin(req, authRecord.corporateAccountId);
    const auth = this.corporateService.rejectTrip(id, user.id || user.sub, body?.reason);
    return {
      success: true,
      authorization: auth,
      message: 'Corporate trip request rejected.',
    };
  }

  @Post('approvals/:id/switch-personal')
  async switchPersonal(@Param('id') id: string, @Req() req: any) {
    const user = this.assertAuthenticated(req);
    const result = await this.corporateService.switchToPersonalPayment(
      id,
      user.id || user.sub,
    );
    return {
      success: true,
      ...result,
      message: 'Trip switched to personal payment. Expense voucher generated.',
    };
  }

  // --- Monthly Consolidated Invoices ---

  @Post('invoices/:accountId/generate')
  generateInvoice(
    @Param('accountId') accountId: string,
    @Body() body: { billingMonth?: string },
    @Req() req: any,
  ) {
    this.assertCorporateAccountAdmin(req, accountId);
    const month = body?.billingMonth || new Date().toISOString().substring(0, 7);
    const invoice = this.corporateService.generateMonthlyInvoice(accountId, month);
    return {
      success: true,
      invoice,
      message: `Consolidated tax invoice issued for billing period ${month}.`,
    };
  }

  @Get('invoices/:accountId')
  listInvoices(@Param('accountId') accountId: string, @Req() req: any) {
    this.assertCorporateAccountAdmin(req, accountId);
    return {
      success: true,
      invoices: this.corporateService.listInvoices(accountId),
    };
  }

  @Post('invoices/:invoiceId/pay')
  payInvoice(
    @Param('invoiceId') invoiceId: string,
    @Body() body: { paymentReference: string },
    @Req() req: any,
  ) {
    this.assertPlatformAdmin(req);
    const invoice = this.corporateService.recordInvoicePayment(
      invoiceId,
      body?.paymentReference || `EFT_${Date.now()}`,
    );
    return {
      success: true,
      invoice,
      message: 'Invoice marked as settled. Corporate credit limit updated.',
    };
  }
}
