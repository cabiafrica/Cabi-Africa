import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '@cabi/backend/database';
import { RideService } from '../ride/ride.service';
import { SafetySmsService } from '../safety/safety-sms.service';
import {
  CorporateAccount,
  CostCenter,
  CorporateEmployee,
  CorporateTripAuthorization,
  CorporateInvoice,
  PolicyEvaluationResult,
} from './corporate.types';

@Injectable()
export class CorporateService {
  private readonly logger = new Logger(CorporateService.name);
  private authorizations = new Map<string, CorporateTripAuthorization>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly rideService: RideService,
    private readonly safetySmsService: SafetySmsService,
  ) {}

  private mapAccount(row: any): CorporateAccount {
    return {
      id: row.id,
      companyName: row.companyName,
      registrationNumber: row.kraPin || '',
      kraPin: row.kraPin || '',
      billingContactEmail: row.billingEmail || '',
      billingContactPhone: row.contactPhone || '',
      creditLimit: Number(row.creditLimit || 0),
      creditUsed: Number(row.creditUsed || 0),
      graceBufferPercent: Number(row.graceBufferPercent ?? 10),
      paymentTerms: (row.paymentTerms === 'NET_60' ? 'NET_60' : 'NET_30') as any,
      status: (row.status || 'ACTIVE') as any,
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
      updatedAt: row.updatedAt ? new Date(row.updatedAt) : new Date(),
    };
  }

  private mapCostCenter(row: any): CostCenter & { monthlyBudget: number; employeeCount?: number } {
    return {
      id: row.id,
      corporateAccountId: row.corporateAccountId,
      code: row.code,
      name: row.name,
      allocatedBudget: Number(row.monthlyBudget || 0),
      monthlyBudget: Number(row.monthlyBudget || 0),
      currentSpend: Number(row.currentSpend || 0),
      managerUserId: row.managerUserId || '',
      managerName: row.managerName || 'Department Manager',
      managerEmail: row.managerEmail || '',
      managerPhone: row.managerPhone || '',
      employeeCount: row._count?.employees ?? row.employees?.length ?? 0,
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
    };
  }

  private mapEmployee(row: any): CorporateEmployee {
    return {
      id: row.id,
      corporateAccountId: row.corporateAccountId,
      costCenterId: row.costCenterId,
      userId: row.userId,
      employeeId: row.employeeId,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone || '',
      monthlyAllowance: Number(row.monthlyAllowance || 25000),
      currentMonthSpent: Number(row.currentMonthSpent || 0),
      requiresApprovalAbove: Number(row.requiresApprovalAbove || 1500),
      allowAfterHours: Boolean(row.allowAfterHours),
      status: (row.status || 'ACTIVE') as any,
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
    };
  }

  private mapInvoice(row: any): CorporateInvoice {
    return {
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      corporateAccountId: row.corporateAccountId,
      companyName: row.companyName,
      kraPin: row.kraPin,
      billingMonth: row.billingMonth,
      totalTrips: Number(row.totalTrips || 0),
      subtotal: Number(row.subtotal || 0),
      vatRatePercent: Number(row.vatRatePercent ?? 16),
      vatAmount: Number(row.vatAmount || 0),
      totalAmount: Number(row.totalAmount || 0),
      costCenterBreakdown: Array.isArray(row.costCenterBreakdown) ? row.costCenterBreakdown : [],
      status: (row.status || 'ISSUED') as any,
      issuedAt: row.issuedAt ? new Date(row.issuedAt) : new Date(),
      dueDate: row.dueDate ? new Date(row.dueDate) : new Date(),
      paidAt: row.paidAt ? new Date(row.paidAt) : undefined,
      paymentReference: row.paymentRef || undefined,
    };
  }

  // --- Corporate Account Management (Prisma-backed) ---

  async createAccount(payload: Partial<CorporateAccount>): Promise<CorporateAccount> {
    if (!payload.companyName?.trim()) {
      throw new BadRequestException('companyName is required');
    }
    const kraPin = (payload.kraPin?.trim() || `KRA-${Date.now()}`).toUpperCase();
    const row = await this.prisma.corporateAccount.create({
      data: {
        companyName: payload.companyName.trim(),
        kraPin,
        billingEmail: (payload.billingContactEmail || 'billing@company.co.ke').trim().toLowerCase(),
        contactPhone: payload.billingContactPhone?.trim() || null,
        creditLimit: Number(payload.creditLimit ?? 500000),
        creditUsed: 0,
        graceBufferPercent: Number(payload.graceBufferPercent ?? 10),
        paymentTerms: payload.paymentTerms === 'NET_60' ? 'NET_60' : 'NET_30',
        status: 'ACTIVE',
      },
    });
    return this.mapAccount(row);
  }

  async getAccount(id: string): Promise<CorporateAccount> {
    const row = await this.prisma.corporateAccount.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Corporate account ${id} not found`);
    return this.mapAccount(row);
  }

  async listAccounts(): Promise<Array<CorporateAccount & { costCentersCount: number; employeesCount: number }>> {
    const rows = await this.prisma.corporateAccount.findMany({
      include: {
        _count: { select: { costCenters: true, employees: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row: any) => ({
      ...this.mapAccount(row),
      costCentersCount: row._count?.costCenters ?? 0,
      employeesCount: row._count?.employees ?? 0,
    }));
  }

  async getAccountsForUser(userId: string) {
    const enrollments = await this.prisma.corporateEmployee.findMany({
      where: { userId, status: 'ACTIVE' },
      include: {
        account: {
          include: {
            costCenters: {
              include: { _count: { select: { employees: true } } },
            },
          },
        },
        costCenter: true,
      },
    });
    return enrollments
      .filter((e: any) => e.account && e.account.status === 'ACTIVE')
      .map((e: any) => ({
        ...this.mapAccount(e.account),
        billingEmail: e.account.billingEmail,
        employeeId: e.id,
        assignedCostCenterId: e.costCenterId,
        costCenters: (e.account.costCenters || []).map((cc: any) => this.mapCostCenter(cc)),
      }));
  }

  // --- Cost Centers ---

  async createCostCenter(payload: Partial<CostCenter> & { monthlyBudget?: number }): Promise<CostCenter> {
    if (!payload.corporateAccountId) {
      throw new BadRequestException('Valid corporateAccountId required');
    }
    await this.getAccount(payload.corporateAccountId);

    const row = await this.prisma.corporateCostCenter.create({
      data: {
        corporateAccountId: payload.corporateAccountId,
        code: (payload.code || `CC-${Date.now().toString().slice(-4)}`).toUpperCase(),
        name: payload.name?.trim() || 'General Operations',
        monthlyBudget: Number(payload.monthlyBudget ?? payload.allocatedBudget ?? 100000),
        currentSpend: 0,
        managerUserId: payload.managerUserId || null,
      },
    });
    return this.mapCostCenter(row);
  }

  async listCostCenters(corporateAccountId: string): Promise<Array<CostCenter & { monthlyBudget: number; employeeCount?: number }>> {
    const rows = await this.prisma.corporateCostCenter.findMany({
      where: { corporateAccountId },
      include: { _count: { select: { employees: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r: any) => this.mapCostCenter(r));
  }

  async getCostCenterById(id: string) {
    const row = await this.prisma.corporateCostCenter.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Cost center ${id} not found`);
    return row;
  }

  async updateCostCenterBudget(id: string, monthlyBudget: number) {
    if (!Number.isFinite(monthlyBudget) || monthlyBudget <= 0) {
      throw new BadRequestException('monthlyBudget must be a positive number');
    }
    const updated = await this.prisma.corporateCostCenter.update({
      where: { id },
      data: { monthlyBudget },
      include: { _count: { select: { employees: true } } },
    });
    return this.mapCostCenter(updated);
  }

  // --- Employee Enrolment ---

  async enrolEmployee(payload: Partial<CorporateEmployee>): Promise<CorporateEmployee> {
    if (!payload.corporateAccountId || !payload.costCenterId) {
      throw new BadRequestException('corporateAccountId and costCenterId are required');
    }
    const row = await this.prisma.corporateEmployee.create({
      data: {
        corporateAccountId: payload.corporateAccountId,
        costCenterId: payload.costCenterId,
        userId: payload.userId || `user_${Date.now()}`,
        employeeId: (payload.employeeId || `EMP-${Date.now().toString().slice(-4)}`).toUpperCase(),
        fullName: payload.fullName || 'Corporate Employee',
        email: (payload.email || 'employee@corp.com').trim().toLowerCase(),
        phone: payload.phone || null,
        monthlyAllowance: Number(payload.monthlyAllowance ?? 25000),
        currentMonthSpent: 0,
        requiresApprovalAbove: Number(payload.requiresApprovalAbove ?? 1500),
        allowAfterHours: Boolean(payload.allowAfterHours),
        status: 'ACTIVE',
      },
    });
    return this.mapEmployee(row);
  }

  async getEmployeeByUserId(userId: string): Promise<CorporateEmployee | undefined> {
    if (!this.prisma?.corporateEmployee?.findFirst) return undefined;
    const row = await this.prisma.corporateEmployee.findFirst({
      where: { userId, status: 'ACTIVE' },
    });
    return row ? this.mapEmployee(row) : undefined;
  }

  // --- Travel Policy Engine ---

  async evaluateTripPolicy(
    employee: CorporateEmployee,
    estimatedFare: number,
    requestTime = new Date(),
  ): Promise<PolicyEvaluationResult> {
    const account = await this.getAccount(employee.corporateAccountId);
    const costCenterRow = await this.prisma.corporateCostCenter.findUnique({
      where: { id: employee.costCenterId },
    });
    const costCenter = costCenterRow ? this.mapCostCenter(costCenterRow) : undefined;

    if (account.status !== 'ACTIVE') {
      throw new ForbiddenException(
        `Corporate account is currently ${account.status}. Corporate travel suspended.`,
      );
    }

    const breaches: string[] = [];

    const maxCredit = account.creditLimit * (1 + account.graceBufferPercent / 100);
    if (account.creditUsed + estimatedFare > maxCredit) {
      return {
        canProceedAutomatically: false,
        status: 'REJECTED_CREDIT_LIMIT',
        policyBreaches: [
          `Corporate monthly credit limit (KES ${account.creditLimit.toLocaleString()}) exceeded including ${account.graceBufferPercent}% emergency buffer.`,
        ],
        estimatedFare,
        employeeRemainingAllowance: Math.max(0, employee.monthlyAllowance - employee.currentMonthSpent),
        costCenterAvailableBudget: costCenter ? costCenter.allocatedBudget - costCenter.currentSpend : 0,
        graceBufferApplied: false,
      };
    }

    const graceBufferApplied = account.creditUsed + estimatedFare > account.creditLimit;

    if (costCenter && costCenter.currentSpend + estimatedFare > costCenter.allocatedBudget) {
      breaches.push(
        `Cost-center ${costCenter.code} has exhausted its monthly budget of KES ${costCenter.allocatedBudget.toLocaleString()}.`,
      );
    }

    if (employee.currentMonthSpent + estimatedFare > employee.monthlyAllowance) {
      breaches.push(
        `Trip fare exceeds your remaining monthly allowance of KES ${Math.max(0, employee.monthlyAllowance - employee.currentMonthSpent).toLocaleString()}.`,
      );
    }

    if (estimatedFare > employee.requiresApprovalAbove) {
      breaches.push(
        `Trip fare (KES ${estimatedFare.toLocaleString()}) exceeds your auto-approval ceiling of KES ${employee.requiresApprovalAbove.toLocaleString()}.`,
      );
    }

    // Africa/Nairobi (UTC+3) after-hours window: 20:00 - 06:00 EAT
    const eatDate = new Date(requestTime.getTime() + 3 * 60 * 60 * 1000);
    const hour = eatDate.getUTCHours();
    const isAfterHours = hour >= 20 || hour < 6;
    if (isAfterHours && !employee.allowAfterHours) {
      breaches.push('After-hours corporate travel (20:00 - 06:00 EAT) requires manager pre-trip sign-off.');
    }

    const canProceedAutomatically = breaches.length === 0;

    return {
      canProceedAutomatically,
      status: canProceedAutomatically ? 'AUTO_APPROVED' : 'REQUIRES_APPROVAL',
      policyBreaches: breaches,
      estimatedFare,
      employeeRemainingAllowance: Math.max(0, employee.monthlyAllowance - employee.currentMonthSpent),
      costCenterAvailableBudget: costCenter ? costCenter.allocatedBudget - costCenter.currentSpend : 0,
      graceBufferApplied,
    };
  }

  // --- Pre-Trip Authorization Flow ---

  async requestTripAuthorization(payload: {
    userId: string;
    pickup: { address: string; latitude: number; longitude: number };
    dropoff: { address: string; latitude: number; longitude: number };
    estimatedFare: number;
    vehicleType?: string;
    purpose?: string;
  }): Promise<{
    authorization: CorporateTripAuthorization;
    autoApproved: boolean;
    ride?: any;
    message: string;
  }> {
    const employee = await this.getEmployeeByUserId(payload.userId);
    if (!employee) {
      throw new ForbiddenException(
        'You are not enrolled in an active corporate travel account. Please accept your company invite first.',
      );
    }

    const evaluation = await this.evaluateTripPolicy(employee, payload.estimatedFare);

    if (evaluation.status === 'REJECTED_CREDIT_LIMIT') {
      throw new ForbiddenException(evaluation.policyBreaches.join('; '));
    }

    const now = new Date();
    const timeoutAt = new Date(now.getTime() + 15 * 60 * 1000);
    const authId = `auth_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;

    const authorization: CorporateTripAuthorization = {
      id: authId,
      corporateAccountId: employee.corporateAccountId,
      costCenterId: employee.costCenterId,
      employeeId: employee.employeeId,
      employeeUserId: payload.userId,
      employeeName: employee.fullName,
      employeePhone: employee.phone,
      pickup: payload.pickup,
      dropoff: payload.dropoff,
      estimatedFare: payload.estimatedFare,
      vehicleType: payload.vehicleType || 'STANDARD',
      purpose: payload.purpose || 'Official Business Travel',
      status: evaluation.canProceedAutomatically ? 'AUTO_APPROVED' : 'PENDING_APPROVAL',
      policyBreachReasons: evaluation.policyBreaches,
      timeoutAt,
      createdAt: now,
    };

    if (evaluation.canProceedAutomatically) {
      const ride = await this.rideService.createRide(
        payload.userId,
        payload.pickup,
        payload.dropoff,
        payload.estimatedFare,
        payload.vehicleType || 'STANDARD',
        true,
        'CORPORATE_POLICY_AUTO_APPROVED',
        undefined,
        'CORPORATE',
      );

      authorization.rideId = ride.id;
      this.authorizations.set(authId, authorization);

      return {
        authorization,
        autoApproved: true,
        ride,
        message: 'Trip auto-approved within corporate travel policy and dispatched to matching.',
      };
    }

    this.authorizations.set(authId, authorization);

    return {
      authorization,
      autoApproved: false,
      message:
        'Trip requires manager pre-authorization. Request dispatched to your department head (15-min SLA).',
    };
  }

  getAuthorization(authId: string): CorporateTripAuthorization {
    const auth = this.authorizations.get(authId);
    if (!auth) throw new NotFoundException(`Authorization ${authId} not found`);
    return auth;
  }

  async approveTrip(
    authId: string,
    managerUserId: string,
  ): Promise<{ authorization: CorporateTripAuthorization; ride: any }> {
    const auth = this.authorizations.get(authId);
    if (!auth) throw new NotFoundException(`Authorization ${authId} not found`);

    if (auth.status !== 'PENDING_APPROVAL' && auth.status !== 'TIMEOUT_ESCALATED') {
      throw new BadRequestException(`Cannot approve authorization with status: ${auth.status}`);
    }

    const ride = await this.rideService.createRide(
      auth.employeeUserId,
      auth.pickup,
      auth.dropoff,
      auth.estimatedFare,
      auth.vehicleType,
      true,
      'CORPORATE_MANAGER_APPROVED',
      undefined,
      'CORPORATE',
    );

    auth.status = 'APPROVED';
    auth.approvedByUserId = managerUserId;
    auth.approvedByName = 'Department Manager';
    auth.approvedAt = new Date();
    auth.rideId = ride.id;
    this.authorizations.set(authId, auth);

    if (auth.employeePhone) {
      this.safetySmsService
        .sendSms(
          auth.employeePhone,
          `Cabi Africa: Your corporate ride to ${auth.dropoff.address} has been APPROVED by your manager. Trip Code: ${ride.tripCode}. Matching Captain...`,
        )
        .catch(() => {});
    }

    return { authorization: auth, ride };
  }

  rejectTrip(
    authId: string,
    managerUserId: string,
    reason: string,
  ): CorporateTripAuthorization {
    const auth = this.authorizations.get(authId);
    if (!auth) throw new NotFoundException(`Authorization ${authId} not found`);

    auth.status = 'REJECTED';
    auth.approvedByUserId = managerUserId;
    auth.rejectionReason = reason || 'Trip not aligned with corporate travel policy';
    this.authorizations.set(authId, auth);

    if (auth.employeePhone) {
      this.safetySmsService
        .sendSms(
          auth.employeePhone,
          `Cabi Africa: Your corporate trip request to ${auth.dropoff.address} was declined by management. Reason: ${auth.rejectionReason}.`,
        )
        .catch(() => {});
    }

    return auth;
  }

  async switchToPersonalPayment(
    authId: string,
    userId: string,
  ): Promise<{ authorization: CorporateTripAuthorization; voucherCode: string; ride: any }> {
    const auth = this.authorizations.get(authId);
    if (!auth) throw new NotFoundException(`Authorization ${authId} not found`);
    if (auth.employeeUserId !== userId) {
      throw new ForbiddenException('Access denied: you can only switch your own trip authorization to personal payment.');
    }

    const voucherCode = `EXP-CABI-${Date.now().toString().slice(-6)}`;
    auth.status = 'SWITCHED_TO_PERSONAL';
    auth.expenseVoucherCode = voucherCode;

    const ride = await this.rideService.createRide(
      userId,
      auth.pickup,
      auth.dropoff,
      auth.estimatedFare,
      auth.vehicleType,
      true,
      'PERSONAL_EXPENSE_CLAIM_SWITCH',
      undefined,
      'CASH',
    );

    auth.rideId = ride.id;
    this.authorizations.set(authId, auth);

    return { authorization: auth, voucherCode, ride };
  }

  // --- Monthly Consolidated Invoicing (Prisma-backed) ---

  async generateMonthlyInvoice(
    corporateAccountId: string,
    billingMonth: string,
  ): Promise<CorporateInvoice> {
    const account = await this.getAccount(corporateAccountId);
    const costCenters = await this.listCostCenters(corporateAccountId);

    const breakdown = costCenters.map((cc) => ({
      costCenterCode: cc.code,
      costCenterName: cc.name,
      tripsCount: cc.currentSpend > 0 ? Math.max(1, Math.round(cc.currentSpend / 650)) : 0,
      subtotal: Number(cc.currentSpend || 0),
    }));

    const subtotal = breakdown.reduce((sum, line) => sum + line.subtotal, 0);
    const vatRatePercent = 16;
    const vatAmount = Math.round(subtotal * (vatRatePercent / 100));
    const totalAmount = subtotal + vatAmount;

    const now = new Date();
    const daysToAdd = account.paymentTerms === 'NET_60' ? 60 : 30;
    const dueDate = new Date(now.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
    const prefix = account.companyName.replace(/[^A-Za-z0-9]/g, '').substring(0, 4).toUpperCase() || 'CORP';
    const invoiceNumber = `INV-${billingMonth.replace('-', '')}-${prefix}-${Math.floor(100 + Math.random() * 900)}`;

    const row = await this.prisma.corporateInvoice.create({
      data: {
        invoiceNumber,
        corporateAccountId,
        companyName: account.companyName,
        kraPin: account.kraPin,
        billingMonth,
        totalTrips: breakdown.reduce((sum, line) => sum + line.tripsCount, 0),
        subtotal,
        vatRatePercent,
        vatAmount,
        totalAmount,
        costCenterBreakdown: breakdown as any,
        status: 'ISSUED',
        issuedAt: now,
        dueDate,
      },
    });

    this.logger.log(`Issued consolidated invoice ${invoiceNumber} for ${account.companyName}: KES ${totalAmount}`);
    return this.mapInvoice(row);
  }

  async listInvoices(corporateAccountId: string): Promise<CorporateInvoice[]> {
    const rows = await this.prisma.corporateInvoice.findMany({
      where: { corporateAccountId },
      orderBy: { issuedAt: 'desc' },
    });
    return rows.map((r: any) => this.mapInvoice(r));
  }

  async recordInvoicePayment(invoiceId: string, paymentRef: string): Promise<CorporateInvoice> {
    const existing = await this.prisma.corporateInvoice.findUnique({ where: { id: invoiceId } });
    if (!existing) throw new NotFoundException(`Invoice ${invoiceId} not found`);

    const updated = await this.prisma.$transaction(async (tx) => {
      const paid = await tx.corporateInvoice.update({
        where: { id: invoiceId },
        data: {
          status: 'PAID',
          paidAt: new Date(),
          paymentRef,
        },
      });

      if (existing.status !== 'PAID' && existing.subtotal > 0) {
        const acct = await tx.corporateAccount.findUnique({ where: { id: existing.corporateAccountId } });
        if (acct) {
          await tx.corporateAccount.update({
            where: { id: existing.corporateAccountId },
            data: { creditUsed: Math.max(0, Number(acct.creditUsed || 0) - Number(existing.subtotal || 0)) },
          });
        }
      }

      return paid;
    });

    return this.mapInvoice(updated);
  }
}
