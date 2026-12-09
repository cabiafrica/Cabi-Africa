import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '@cabi/backend/database';
import { PayoutStatus, WalletTransactionType } from '@prisma/client';

export interface WalletView {
  id?: string;
  userId: string;
  balance: number;
  currency: string;
  transactions: Array<{
    id: string;
    type: string;
    amount: number;
    balanceAfter: number;
    currency: string;
    paymentMethod: string | null;
    rideId: string | null;
    referenceId: string | null;
    description: string | null;
    date: string;
    createdAt: string;
  }>;
  payoutMethod: {
    id?: string;
    type?: string;
    bankName: string;
    accountName?: string;
    accountNumber: string;
    display?: string;
    isDefault?: boolean;
  };
}

export interface PaymentResult {
  status: 'SUCCESS' | 'FAILED' | 'PENDING';
  transactionId?: string;
  message?: string;
  checkoutRequestId?: string;
  provider?: string;
  duplicate?: boolean;
}

export type MobileMoneyProvider = 'MPESA' | 'AIRTEL' | 'TKASH' | 'MTN_MOMO' | 'PESALINK' | 'CASH';

export function detectMobileMoneyProvider(phone: string): MobileMoneyProvider {
  const clean = (phone || '').replace(/[^0-9]/g, '');
  const local = clean.startsWith('254') ? clean.slice(3) : clean.startsWith('0') ? clean.slice(1) : clean;
  const prefix2 = local.slice(0, 2);

  if (['73', '75', '78', '10'].includes(prefix2)) return 'AIRTEL';
  if (prefix2 === '77') return 'TKASH';
  if (clean.startsWith('256') || clean.startsWith('250') || clean.startsWith('233')) return 'MTN_MOMO';
  return 'MPESA';
}

const MIN_PAYOUT_AMOUNT_KES = 50;
const DRIVER_COMMISSION_RATE = 0.18; // NTSA Regulation 9 statutory cap
const DRIVER_SHARE_RATE = 0.82;
const DRIVER_DEBT_WARNING_THRESHOLD_KES = -5000;

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(private readonly prisma: PrismaService) {
    if (process.env.MPESA_ENABLED !== 'true') {
      this.logger.log('PaymentService initialized in Cash + Postgres Wallet mode (M-Pesa disabled).');
    } else {
      this.logger.log('PaymentService initialized with Postgres Wallets + M-Pesa flag enabled.');
    }
  }

  isMpesaEnabled(): boolean {
    return process.env.MPESA_ENABLED === 'true';
  }

  private maskAccountNumber(raw: string): string {
    const trimmed = String(raw || '').trim();
    if (trimmed.length <= 4) return trimmed || '—';
    return `****${trimmed.slice(-4)}`;
  }

  private formatPayoutDisplay(method: { type: string; bankName?: string | null; accountNumber: string }): string {
    const label = method.bankName?.trim() || (method.type.toUpperCase() === 'BANK' ? 'Bank' : method.type);
    return `${label}: ${this.maskAccountNumber(method.accountNumber)}`;
  }

  /**
   * Resolves either a User.id or DriverProfile.id to the canonical User.id and optional DriverProfile.id
   * so drivers never end up with split wallets across userId vs driverProfileId.
   */
  async resolveAccountIdentity(userOrDriverId: string): Promise<{ userId: string; driverProfileId: string | null }> {
    const cleanId = String(userOrDriverId || '').trim();
    if (!cleanId) {
      throw new BadRequestException('A valid user or driver identifier is required.');
    }

    const byDriverProfile = await this.prisma.driverProfile
      .findUnique({ where: { id: cleanId }, select: { id: true, userId: true } })
      .catch(() => null);
    if (byDriverProfile) {
      return { userId: byDriverProfile.userId, driverProfileId: byDriverProfile.id };
    }

    const byUserDriver = await this.prisma.driverProfile
      .findUnique({ where: { userId: cleanId }, select: { id: true, userId: true } })
      .catch(() => null);
    if (byUserDriver) {
      return { userId: byUserDriver.userId, driverProfileId: byUserDriver.id };
    }

    return { userId: cleanId, driverProfileId: null };
  }

  private async ensureWalletTx(tx: any, userId: string) {
    return tx.wallet.upsert({
      where: { userId },
      update: {},
      create: { userId, balance: 0, currency: 'KES' },
    });
  }

  async getWallet(userOrDriverId: string): Promise<WalletView> {
    const { userId } = await this.resolveAccountIdentity(userOrDriverId);

    const wallet = await this.prisma.wallet.upsert({
      where: { userId },
      update: {},
      create: { userId, balance: 0, currency: 'KES' },
    });

    const [transactions, payoutMethods] = await Promise.all([
      this.prisma.walletTransaction.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.payoutMethod.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        take: 1,
      }),
    ]);

    const defaultMethod = payoutMethods[0] || null;

    return {
      id: wallet.id,
      userId,
      balance: Number(wallet.balance),
      currency: wallet.currency || 'KES',
      transactions: transactions.map((t) => ({
        id: t.id,
        type: t.type,
        amount: Number(t.amount),
        balanceAfter: Number(t.balanceAfter),
        currency: t.currency,
        paymentMethod: t.paymentMethod,
        rideId: t.rideId,
        referenceId: t.referenceId,
        description: t.description,
        date: t.createdAt.toISOString(),
        createdAt: t.createdAt.toISOString(),
      })),
      payoutMethod: defaultMethod
        ? {
            id: defaultMethod.id,
            type: defaultMethod.type,
            bankName: defaultMethod.bankName || defaultMethod.type,
            accountName: defaultMethod.accountName || '',
            accountNumber: this.maskAccountNumber(defaultMethod.accountNumber),
            display: this.formatPayoutDisplay(defaultMethod),
            isDefault: defaultMethod.isDefault,
          }
        : {
            bankName: 'Not set',
            accountNumber: '—',
          },
    };
  }

  async topUpWallet(
    userOrDriverId: string,
    amount: number,
    referenceId?: string,
    description?: string,
  ): Promise<WalletView> {
    const cleanAmount = Number(Number(amount).toFixed(2));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new BadRequestException('Top-up amount must be a positive number.');
    }

    const { userId } = await this.resolveAccountIdentity(userOrDriverId);

    await this.prisma.$transaction(async (tx) => {
      if (referenceId) {
        const existing = await tx.walletTransaction.findUnique({ where: { referenceId } });
        if (existing) return;
      }

      const wallet = await this.ensureWalletTx(tx, userId);
      const updated = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: { increment: cleanAmount } },
      });

      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          userId,
          type: WalletTransactionType.TOPUP,
          amount: cleanAmount,
          balanceAfter: updated.balance,
          currency: 'KES',
          paymentMethod: 'ADMIN_CREDIT',
          referenceId: referenceId || undefined,
          description: description || `Wallet top-up of KES ${cleanAmount}`,
        },
      });
    });

    return this.getWallet(userId);
  }

  async processPayment(
    rideId: string,
    amount: number,
    method: 'CASH' | 'WALLET' | 'CARD' | 'MPESA',
    payerId: string,
    payeeId: string,
    idempotencyKey?: string,
  ): Promise<PaymentResult> {
    const cleanAmount = Number(Number(amount).toFixed(2));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new BadRequestException('Payment amount must be a positive number.');
    }
    if (!rideId || !payerId || !payeeId) {
      throw new BadRequestException('Valid rideId, payerId, and payeeId are required.');
    }

    const normalizedMethod = String(method || 'CASH').toUpperCase();
    if (normalizedMethod === 'MPESA' || normalizedMethod === 'CARD') {
      throw new ServiceUnavailableException(
        `${normalizedMethod} payments are currently disabled. Please settle using Cash or Wallet.`,
      );
    }
    if (normalizedMethod !== 'CASH' && normalizedMethod !== 'WALLET') {
      throw new BadRequestException(`Unsupported payment method: ${method}`);
    }

    const [{ userId: payerUserId }, { userId: payeeUserId }] = await Promise.all([
      this.resolveAccountIdentity(payerId),
      this.resolveAccountIdentity(payeeId),
    ]);

    if (payerUserId === payeeUserId) {
      throw new BadRequestException('Payer and payee must be distinct accounts.');
    }

    const referenceId = idempotencyKey || `ride_pay_${rideId}_${normalizedMethod}`;

    const txResult = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.walletTransaction.findUnique({ where: { referenceId } });
      if (existing) {
        return { transactionId: existing.id, duplicate: true };
      }

      if (normalizedMethod === 'WALLET') {
        const payerWallet = await this.ensureWalletTx(tx, payerUserId);
        const debited = await tx.wallet.updateMany({
          where: { id: payerWallet.id, balance: { gte: cleanAmount } },
          data: { balance: { decrement: cleanAmount } },
        });
        if (debited.count === 0) {
          throw new BadRequestException('Insufficient wallet balance.');
        }

        const updatedPayer = await tx.wallet.findUnique({ where: { id: payerWallet.id } });
        const payerTx = await tx.walletTransaction.create({
          data: {
            walletId: payerWallet.id,
            userId: payerUserId,
            type: WalletTransactionType.RIDE_FARE,
            amount: -cleanAmount,
            balanceAfter: updatedPayer!.balance,
            currency: 'KES',
            paymentMethod: 'WALLET',
            rideId,
            referenceId,
            description: `Ride fare payment for trip ${rideId}`,
          },
        });

        const driverShare = Number((cleanAmount * DRIVER_SHARE_RATE).toFixed(2));
        const payeeWallet = await this.ensureWalletTx(tx, payeeUserId);
        const updatedPayee = await tx.wallet.update({
          where: { id: payeeWallet.id },
          data: { balance: { increment: driverShare } },
        });

        await tx.walletTransaction.create({
          data: {
            walletId: payeeWallet.id,
            userId: payeeUserId,
            type: WalletTransactionType.RIDE_EARNING,
            amount: driverShare,
            balanceAfter: updatedPayee.balance,
            currency: 'KES',
            paymentMethod: 'WALLET',
            rideId,
            referenceId: `${referenceId}_driver`,
            description: `Driver net share (82%) for wallet trip ${rideId}`,
          },
        });

        await tx.ride
          .updateMany({
            where: { id: rideId },
            data: { paymentMethod: 'WALLET', paymentStatus: 'PAID' },
          })
          .catch(() => null);

        return { transactionId: payerTx.id, duplicate: false };
      }

      // CASH settlement: driver collected 100% cash; deduct 18% statutory platform commission from driver wallet
      const commission = Number((cleanAmount * DRIVER_COMMISSION_RATE).toFixed(2));
      const driverWallet = await this.ensureWalletTx(tx, payeeUserId);
      const updatedDriver = await tx.wallet.update({
        where: { id: driverWallet.id },
        data: { balance: { decrement: commission } },
      });

      const commTx = await tx.walletTransaction.create({
        data: {
          walletId: driverWallet.id,
          userId: payeeUserId,
          type: WalletTransactionType.COMMISSION,
          amount: -commission,
          balanceAfter: updatedDriver.balance,
          currency: 'KES',
          paymentMethod: 'CASH',
          rideId,
          referenceId,
          description: `18% platform commission on cash trip ${rideId} (fare KES ${cleanAmount})`,
        },
      });

      if (Number(updatedDriver.balance) < DRIVER_DEBT_WARNING_THRESHOLD_KES) {
        this.logger.warn(
          `Driver ${payeeUserId} wallet balance (KES ${updatedDriver.balance}) fell below debt threshold (KES ${DRIVER_DEBT_WARNING_THRESHOLD_KES}).`,
        );
      }

      await tx.ride
        .updateMany({
          where: { id: rideId },
          data: { paymentMethod: 'CASH', paymentStatus: 'PAID' },
        })
        .catch(() => null);

      return { transactionId: commTx.id, duplicate: false };
    });

    return {
      status: 'SUCCESS',
      transactionId: txResult.transactionId,
      provider: normalizedMethod,
      duplicate: txResult.duplicate,
      message: txResult.duplicate
        ? 'Payment already settled (idempotent).'
        : `${normalizedMethod} settlement completed.`,
    };
  }

  async processTip(
    rideId: string,
    tipAmount: number,
    passengerId: string,
    driverId: string,
    method: 'CARD' | 'WALLET' = 'WALLET',
  ): Promise<{ status: 'SUCCESS'; tipAmount: number; transactionId: string }> {
    const cleanTip = Number(Number(tipAmount).toFixed(2));
    if (!Number.isFinite(cleanTip) || cleanTip <= 0 || cleanTip > 50000) {
      throw new BadRequestException('Tip amount must be a positive number up to KES 50,000.');
    }
    if (!rideId || !passengerId || !driverId) {
      throw new BadRequestException('Valid rideId, passengerId, and driverId are required.');
    }
    if (String(method || 'WALLET').toUpperCase() !== 'WALLET') {
      throw new ServiceUnavailableException('Card tips are currently disabled. Please tip via Wallet.');
    }

    const [{ userId: payerUserId }, { userId: driverUserId }] = await Promise.all([
      this.resolveAccountIdentity(passengerId),
      this.resolveAccountIdentity(driverId),
    ]);
    if (payerUserId === driverUserId) {
      throw new BadRequestException('Passenger and driver must be distinct accounts.');
    }

    const tipRef = `tip_${rideId}_${payerUserId}_${Date.now()}`;

    const txId = await this.prisma.$transaction(async (tx) => {
      const payerWallet = await this.ensureWalletTx(tx, payerUserId);
      const debited = await tx.wallet.updateMany({
        where: { id: payerWallet.id, balance: { gte: cleanTip } },
        data: { balance: { decrement: cleanTip } },
      });
      if (debited.count === 0) {
        throw new BadRequestException('Insufficient wallet balance for tip.');
      }

      const updatedPayer = await tx.wallet.findUnique({ where: { id: payerWallet.id } });
      const payerTx = await tx.walletTransaction.create({
        data: {
          walletId: payerWallet.id,
          userId: payerUserId,
          type: WalletTransactionType.TIP,
          amount: -cleanTip,
          balanceAfter: updatedPayer!.balance,
          currency: 'KES',
          paymentMethod: 'WALLET',
          rideId,
          referenceId: tipRef,
          description: `Tip for ride ${rideId}`,
        },
      });

      const driverWallet = await this.ensureWalletTx(tx, driverUserId);
      const updatedDriver = await tx.wallet.update({
        where: { id: driverWallet.id },
        data: { balance: { increment: cleanTip } },
      });
      await tx.walletTransaction.create({
        data: {
          walletId: driverWallet.id,
          userId: driverUserId,
          type: WalletTransactionType.TIP,
          amount: cleanTip,
          balanceAfter: updatedDriver.balance,
          currency: 'KES',
          paymentMethod: 'WALLET',
          rideId,
          referenceId: `${tipRef}_driver`,
          description: `Passenger tip received for ride ${rideId}`,
        },
      });

      return payerTx.id;
    });

    return { status: 'SUCCESS', tipAmount: cleanTip, transactionId: txId };
  }

  // Mobile money rails are explicitly disabled while MPESA_ENABLED !== 'true'
  async initiateMpesaPayment(
    _phoneNumber: string,
    _amount: number,
    _accountReference: string,
    _transactionDescription: string,
  ): Promise<PaymentResult> {
    return {
      status: 'FAILED',
      provider: 'MPESA',
      message: 'M-Pesa payments are currently disabled. Please use Cash or Wallet.',
    };
  }

  async initiateMobilePayment(params: {
    phoneNumber: string;
    amount: number;
    provider?: MobileMoneyProvider;
    accountReference?: string;
    description?: string;
  }): Promise<PaymentResult> {
    const provider = params.provider || detectMobileMoneyProvider(params.phoneNumber);
    return {
      status: 'FAILED',
      provider,
      message: `${provider} mobile money is currently disabled. Please use Cash or Wallet.`,
    };
  }

  async initiateDriverPayout(): Promise<PaymentResult> {
    return {
      status: 'FAILED',
      provider: 'MPESA',
      message: 'Automated M-Pesa B2C disbursement is currently disabled. Payout requests are queued for Finance settlement.',
    };
  }

  // ─── Earnings & Ledger Queries ──────────────────────────────────────────────

  async getEarningsDashboard(driverUserOrProfileId: string) {
    const { userId, driverProfileId } = await this.resolveAccountIdentity(driverUserOrProfileId);
    const wallet = await this.getWallet(userId);

    const pendingPayoutAgg = await this.prisma.payoutRequest.aggregate({
      where: { userId, status: { in: [PayoutStatus.PENDING, PayoutStatus.PROCESSING] } },
      _sum: { amount: true },
    });

    const ledgerAgg = driverProfileId
      ? await this.prisma.transactionLedger.aggregate({
          where: { driverProfileId },
          _sum: { driverNetTakeHome: true, baseFare: true, platformCommission: true },
          _count: { id: true },
        })
      : null;

    return {
      availableBalance: wallet.balance,
      pendingPayouts: Number(pendingPayoutAgg._sum.amount ?? 0),
      lifetimeGrossFares: Number(ledgerAgg?._sum.baseFare ?? 0),
      lifetimeNetEarnings: Number(ledgerAgg?._sum.driverNetTakeHome ?? 0),
      totalSettledTrips: ledgerAgg?._count.id ?? 0,
      currency: 'KES',
      payoutEligible: wallet.balance >= MIN_PAYOUT_AMOUNT_KES,
      minimumPayoutKes: MIN_PAYOUT_AMOUNT_KES,
    };
  }

  async getEarningsHistory(driverUserOrProfileId: string, period: 'TODAY' | 'WEEK' | 'MONTH' = 'WEEK') {
    const { userId, driverProfileId } = await this.resolveAccountIdentity(driverUserOrProfileId);
    const now = new Date();
    const start = new Date(now);
    if (period === 'TODAY') {
      start.setHours(0, 0, 0, 0);
    } else if (period === 'MONTH') {
      start.setDate(start.getDate() - 30);
    } else {
      start.setDate(start.getDate() - 7);
    }

    const [walletTxs, ledgerRows] = await Promise.all([
      this.prisma.walletTransaction.findMany({
        where: { userId, createdAt: { gte: start } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      driverProfileId
        ? this.prisma.transactionLedger.findMany({
            where: { driverProfileId, createdAt: { gte: start } },
            orderBy: { createdAt: 'desc' },
            take: 100,
          })
        : Promise.resolve([]),
    ]);

    const totalLedgerEarnings = ledgerRows.reduce((acc, row) => acc + Number(row.driverNetTakeHome), 0);

    return {
      period,
      currency: 'KES',
      totalEarnings: Number(totalLedgerEarnings.toFixed(2)),
      tripCount: ledgerRows.length,
      transactions: walletTxs.map((t) => ({
        id: t.id,
        date: t.createdAt.toISOString(),
        type: t.type,
        amount: Number(t.amount),
        balanceAfter: Number(t.balanceAfter),
        description: t.description || t.type,
        rideId: t.rideId,
      })),
    };
  }

  // ─── Payout Methods CRUD ────────────────────────────────────────────────────

  async listPayoutMethods(userId: string) {
    const methods = await this.prisma.payoutMethod.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });

    return methods.map((m) => ({
      id: m.id,
      type: m.type,
      bankName: m.bankName,
      accountName: m.accountName,
      accountNumber: this.maskAccountNumber(m.accountNumber),
      display: this.formatPayoutDisplay(m),
      isDefault: m.isDefault,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  async addPayoutMethod(
    userId: string,
    input: { type?: string; bankName?: string; accountName?: string; accountNumber: string },
  ) {
    const accountNumber = String(input?.accountNumber || '').trim();
    if (accountNumber.length < 4 || accountNumber.length > 64) {
      throw new BadRequestException('A valid account number or payout destination is required.');
    }
    const type = String(input?.type || 'BANK').trim().toUpperCase();
    const bankName = input?.bankName?.trim() || (type === 'BANK' ? 'Bank Account' : type);
    const accountName = input?.accountName?.trim() || null;

    const created = await this.prisma.$transaction(async (tx) => {
      const existingCount = await tx.payoutMethod.count({ where: { userId } });
      return tx.payoutMethod.create({
        data: {
          userId,
          type,
          bankName,
          accountName,
          accountNumber,
          isDefault: existingCount === 0,
        },
      });
    });

    return {
      id: created.id,
      type: created.type,
      bankName: created.bankName,
      accountName: created.accountName,
      accountNumber: this.maskAccountNumber(created.accountNumber),
      display: this.formatPayoutDisplay(created),
      isDefault: created.isDefault,
    };
  }

  async setDefaultPayoutMethod(userId: string, methodId: string) {
    const method = await this.prisma.payoutMethod.findFirst({
      where: { id: methodId, userId },
    });
    if (!method) {
      throw new NotFoundException('Payout method not found.');
    }

    await this.prisma.$transaction([
      this.prisma.payoutMethod.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      }),
      this.prisma.payoutMethod.update({
        where: { id: methodId },
        data: { isDefault: true },
      }),
    ]);

    return { success: true, id: methodId, isDefault: true };
  }

  async deletePayoutMethod(userId: string, methodId: string) {
    const deleted = await this.prisma.payoutMethod.deleteMany({
      where: { id: methodId, userId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException('Payout method not found.');
    }
    return { success: true, id: methodId };
  }

  // ─── Payout Requests & Admin Finance Disbursement ───────────────────────────

  async requestPayout(
    userOrDriverId: string,
    input: { amount: number; paymentMethod?: string; payoutMethodId?: string },
  ) {
    const cleanAmount = Number(Number(input?.amount).toFixed(2));
    if (!Number.isFinite(cleanAmount) || cleanAmount < MIN_PAYOUT_AMOUNT_KES) {
      throw new BadRequestException(`Minimum payout request amount is KES ${MIN_PAYOUT_AMOUNT_KES}.`);
    }

    const { userId, driverProfileId } = await this.resolveAccountIdentity(userOrDriverId);

    const savedMethod = input?.payoutMethodId
      ? await this.prisma.payoutMethod.findFirst({ where: { id: input.payoutMethodId, userId } })
      : await this.prisma.payoutMethod.findFirst({
          where: { userId },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        });

    if (input?.payoutMethodId && !savedMethod) {
      throw new NotFoundException('Selected payout method was not found.');
    }

    const explicitMethod = input?.paymentMethod?.trim();
    if (!savedMethod && (!explicitMethod || explicitMethod.toLowerCase() === 'not set')) {
      throw new BadRequestException(
        'Please configure a payout method (bank or settlement account) before requesting a payout.',
      );
    }

    const methodLabel = savedMethod
      ? this.formatPayoutDisplay(savedMethod)
      : explicitMethod!;
    const destination = savedMethod
      ? this.maskAccountNumber(savedMethod.accountNumber)
      : explicitMethod!;

    const created = await this.prisma.$transaction(async (tx) => {
      const wallet = await this.ensureWalletTx(tx, userId);
      const debited = await tx.wallet.updateMany({
        where: { id: wallet.id, balance: { gte: cleanAmount } },
        data: { balance: { decrement: cleanAmount } },
      });
      if (debited.count === 0) {
        throw new BadRequestException('Insufficient funds in wallet for this payout request.');
      }

      const updatedWallet = await tx.wallet.findUnique({ where: { id: wallet.id } });
      const payout = await tx.payoutRequest.create({
        data: {
          userId,
          driverProfileId,
          payoutMethodId: savedMethod?.id || null,
          amount: cleanAmount,
          currency: 'KES',
          paymentMethod: methodLabel,
          destination,
          status: PayoutStatus.PENDING,
        },
      });

      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          userId,
          type: WalletTransactionType.PAYOUT,
          amount: -cleanAmount,
          balanceAfter: updatedWallet!.balance,
          currency: 'KES',
          paymentMethod: methodLabel,
          referenceId: `payout_req_${payout.id}`,
          description: `Payout request queued (${methodLabel})`,
        },
      });

      return payout;
    });

    return {
      id: created.id,
      amount: Number(created.amount),
      status: created.status,
      date: created.createdAt.toISOString(),
      paymentMethod: created.paymentMethod,
      destination: created.destination,
      currency: created.currency,
    };
  }

  async getPayoutHistory(userOrDriverId: string) {
    const { userId } = await this.resolveAccountIdentity(userOrDriverId);
    const rows = await this.prisma.payoutRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return rows.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      status: r.status,
      destination: r.destination || r.paymentMethod,
      paymentMethod: r.paymentMethod,
      receiptRef: r.receiptRef,
      date: r.createdAt.toISOString(),
      processedAt: r.processedAt ? r.processedAt.toISOString() : null,
      failureReason: r.failureReason,
      currency: r.currency,
    }));
  }

  async getAdminPayoutQueue(status: 'PENDING' | 'SETTLED' = 'PENDING') {
    const rows = await this.prisma.payoutRequest.findMany({
      where: { status: status === 'SETTLED' ? PayoutStatus.SETTLED : PayoutStatus.PENDING },
      orderBy: { createdAt: status === 'SETTLED' ? 'desc' : 'asc' },
      take: 100,
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            driverProfile: { select: { id: true, totalRidesCompleted: true } },
          },
        },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      payoutId: r.id,
      driverId: r.driverProfileId || r.user?.driverProfile?.id || r.userId,
      userId: r.userId,
      driverName: r.user?.fullName || 'Driver',
      phoneNumber: r.user?.phone || '',
      pendingBalance: Number(r.amount),
      amount: Number(r.amount),
      payoutMethod: r.paymentMethod,
      tripsCount: r.user?.driverProfile?.totalRidesCompleted ?? 0,
      requestedAt: r.createdAt.toISOString(),
      status: r.status,
      receiptRef: r.receiptRef || undefined,
      settledAt: r.processedAt ? r.processedAt.toISOString() : undefined,
    }));
  }

  async batchDisbursePayouts(
    adminUserId: string,
    input: { payoutIds?: string[]; driverIds?: string[] },
  ) {
    const payoutIds = Array.isArray(input?.payoutIds) ? input.payoutIds.filter(Boolean) : [];
    const driverIds = Array.isArray(input?.driverIds) ? input.driverIds.filter(Boolean) : [];
    if (payoutIds.length === 0 && driverIds.length === 0) {
      throw new BadRequestException('Provide payoutIds or driverIds to disburse.');
    }

    const whereClause: any = { status: PayoutStatus.PENDING };
    if (payoutIds.length > 0) {
      whereClause.id = { in: payoutIds };
    } else {
      whereClause.OR = [{ driverProfileId: { in: driverIds } }, { userId: { in: driverIds } }];
    }

    const settled = await this.prisma.$transaction(async (tx) => {
      const pending = await tx.payoutRequest.findMany({ where: whereClause });
      if (pending.length === 0) {
        throw new ConflictException('No pending payout requests matched for disbursement.');
      }

      const now = new Date();
      const results = [];
      for (let i = 0; i < pending.length; i++) {
        const item = pending[i];
        const receiptRef = `CAB-PAY-${Date.now().toString().slice(-6)}-${String(i + 1).padStart(2, '0')}`;
        const claimed = await tx.payoutRequest.updateMany({
          where: { id: item.id, status: PayoutStatus.PENDING },
          data: {
            status: PayoutStatus.SETTLED,
            receiptRef,
            processedById: adminUserId,
            processedAt: now,
          },
        });
        if (claimed.count === 1) {
          results.push({
            id: item.id,
            driverId: item.driverProfileId || item.userId,
            amount: Number(item.amount),
            receiptRef,
            settledAt: now.toISOString(),
            status: PayoutStatus.SETTLED,
          });
        }
      }
      return results;
    });

    return {
      success: true,
      disbursedCount: settled.length,
      totalAmount: Number(settled.reduce((sum, s) => sum + s.amount, 0).toFixed(2)),
      currency: 'KES',
      settled,
    };
  }

  async rejectPayout(adminUserId: string, payoutId: string, reason?: string) {
    const payout = await this.prisma.payoutRequest.findUnique({ where: { id: payoutId } });
    if (!payout) {
      throw new NotFoundException('Payout request not found.');
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payoutRequest.updateMany({
        where: { id: payoutId, status: PayoutStatus.PENDING },
        data: {
          status: PayoutStatus.REJECTED,
          processedById: adminUserId,
          processedAt: new Date(),
          failureReason: reason || 'Rejected by finance team',
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Payout request is no longer pending.');
      }

      const wallet = await this.ensureWalletTx(tx, payout.userId);
      const refundedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: { increment: payout.amount } },
      });

      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          userId: payout.userId,
          type: WalletTransactionType.PAYOUT_REVERSAL,
          amount: payout.amount,
          balanceAfter: refundedWallet.balance,
          currency: 'KES',
          paymentMethod: payout.paymentMethod,
          referenceId: `payout_rev_${payout.id}`,
          description: `Payout request rejected & refunded: ${reason || 'Finance review'}`,
        },
      });
    });

    return { success: true, id: payoutId, status: PayoutStatus.REJECTED };
  }
}
