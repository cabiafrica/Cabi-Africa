import crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { sendEmailMessage } from '@/lib/otpService';
import {
    corporateService,
    CorporateAccount,
    CorporateInvite,
    CorporateMember,
    CorporateRidePolicy,
    CorporateTransaction,
    CorporateTrip,
    CorporateWallet,
} from '@/lib/corporateService';

interface CorporateMeta {
    regNumber: string;
    industry?: string;
    city: string;
    country: string;
    adminUserId?: string;
}

interface PersistedInviteRecord {
    invite: CorporateInvite;
    account: CorporateAccount;
    memberId: string;
}

function hasDbCorporate(): boolean {
    const p = prisma as any;
    return Boolean(p?.corporateAccount?.findFirst && p?.corporateAccount?.create);
}

function hasDbSettings(): boolean {
    const p = prisma as any;
    return Boolean(p?.setting?.findUnique && p?.setting?.upsert);
}

async function readSettingJson<T>(key: string): Promise<T | null> {
    if (!hasDbSettings()) return null;
    try {
        const rec = await prisma.setting.findUnique({ where: { key } });
        if (!rec?.value) return null;
        return (typeof rec.value === 'string' ? JSON.parse(rec.value) : rec.value) as T;
    } catch {
        return null;
    }
}

async function writeSettingJson(key: string, value: unknown): Promise<void> {
    if (!hasDbSettings()) return;
    try {
        await prisma.setting.upsert({
            where: { key },
            update: { value: JSON.stringify(value) },
            create: { key, value: JSON.stringify(value) },
        });
    } catch (err: any) {
        console.warn(`Corporate setting write skipped (${key}):`, err?.message || err);
    }
}

function defaultWallet(corporateAccountId: string, creditLimit = 500000, creditUsed = 0): CorporateWallet {
    return {
        id: `wal-${corporateAccountId.slice(0, 8)}`,
        corporateAccountId,
        currency: 'KES',
        balance: Math.max(0, creditLimit - creditUsed),
        overdraftLimit: Math.round(creditLimit * 0.1),
        overdraftUsed: Math.max(0, creditUsed - creditLimit),
        status: creditUsed > creditLimit ? 'OVERDRAWN' : 'ACTIVE',
    };
}

function defaultPolicy(corporateAccountId: string): CorporateRidePolicy {
    return {
        id: `pol-${corporateAccountId.slice(0, 8)}`,
        corporateAccountId,
        maxFarePerTrip: 2500,
        dailyLimitPerEmployee: 6000,
        monthlyLimitPerEmployee: 45000,
        allowedHoursStart: '06:00',
        allowedHoursEnd: '21:30',
        allowedDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        allowedVehicleTypes: ['STANDARD', 'PREMIUM', 'XL', 'BODA'],
        graceWithJustification: true,
        safetyOverdraftBuffer: 50000,
        requireProjectCode: false,
        updatedAt: new Date().toISOString(),
    };
}

function mapDbAccount(row: any, meta?: CorporateMeta | null): CorporateAccount {
    return {
        id: row.id,
        companyName: row.companyName,
        businessEmail: row.billingEmail,
        phone: row.contactPhone || '',
        regNumber: meta?.regNumber || row.kraPin || '',
        kraPin: row.kraPin || undefined,
        industry: meta?.industry,
        city: meta?.city || 'Nairobi',
        country: meta?.country || 'Kenya',
        status: row.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
    };
}

function mapDbMember(emp: any, managerUserId?: string | null): CorporateMember {
    const isAccountAdmin = Boolean(managerUserId && emp.userId === managerUserId) || emp.employeeId === 'EMP-ADMIN-001';
    return {
        id: emp.id,
        corporateAccountId: emp.corporateAccountId,
        userId: emp.userId,
        fullName: emp.fullName,
        email: emp.email,
        phone: emp.phone || '',
        role: isAccountAdmin ? 'ADMIN' : 'EMPLOYEE',
        department: emp.costCenter?.name || 'General',
        employeeNumber: emp.employeeId,
        spendThisMonth: Number(emp.currentMonthSpent || 0),
        tripsThisMonth: 0,
        status: emp.status === 'INVITED' ? 'INVITED' : emp.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        invitedAt: emp.createdAt ? new Date(emp.createdAt).toISOString() : new Date().toISOString(),
        joinedAt: emp.status === 'ACTIVE' && emp.updatedAt ? new Date(emp.updatedAt).toISOString() : undefined,
    };
}

export async function findCorporateAccountByIdOrEmail(idOrEmail: string): Promise<CorporateAccount | null> {
    const clean = (idOrEmail || '').trim();
    if (!clean) return null;

    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findFirst({
                where: {
                    OR: [
                        { id: clean },
                        { billingEmail: { equals: clean.toLowerCase(), mode: 'insensitive' } },
                    ],
                },
            });
            if (row) {
                const meta = await readSettingJson<CorporateMeta>(`corp:meta:${row.id}`);
                return mapDbAccount(row, meta);
            }
        } catch (err: any) {
            console.warn('Corporate DB lookup fallback:', err?.message || err);
        }
    }

    return corporateService.getAccount(clean) || null;
}

export async function findCorporateAccountForUser(
    userId: string,
    email?: string
): Promise<{ account: CorporateAccount; member?: CorporateMember } | null> {
    const cleanEmail = (email || '').trim().toLowerCase();

    if (hasDbCorporate()) {
        try {
            if (userId || cleanEmail) {
                const emp = await prisma.corporateEmployee.findFirst({
                    where: {
                        OR: [
                            ...(userId ? [{ userId }] : []),
                            ...(cleanEmail ? [{ email: { equals: cleanEmail, mode: 'insensitive' as const } }] : []),
                        ],
                    },
                    include: { account: true, costCenter: true },
                });
                if (emp?.account) {
                    const meta = await readSettingJson<CorporateMeta>(`corp:meta:${emp.account.id}`);
                    return {
                        account: mapDbAccount(emp.account, meta),
                        member: mapDbMember(emp, emp.costCenter?.managerUserId),
                    };
                }
            }

            if (cleanEmail) {
                const acct = await prisma.corporateAccount.findFirst({
                    where: { billingEmail: { equals: cleanEmail, mode: 'insensitive' } },
                });
                if (acct) {
                    const meta = await readSettingJson<CorporateMeta>(`corp:meta:${acct.id}`);
                    return { account: mapDbAccount(acct, meta) };
                }
            }
        } catch (err: any) {
            console.warn('Corporate user-account DB lookup fallback:', err?.message || err);
        }
    }

    if (cleanEmail) {
        const memAcct = corporateService.getAccount(cleanEmail);
        if (memAcct) {
            const members = corporateService.getMembers(memAcct.id);
            const member = members.find((m) => m.email.toLowerCase() === cleanEmail) || members[0];
            return { account: memAcct, member };
        }
    }
    return null;
}

export async function createPersistedCorporateAccount(params: {
    companyName: string;
    businessEmail: string;
    phone: string;
    regNumber: string;
    kraPin?: string;
    industry?: string;
    city: string;
    country: string;
    adminName: string;
    hashedPassword: string;
    rawPassword?: string;
}): Promise<{
    conflict?: string;
    account: CorporateAccount;
    wallet: CorporateWallet;
    policy: CorporateRidePolicy;
    adminMember: CorporateMember;
    authUserId: string;
}> {
    const cleanEmail = params.businessEmail.trim().toLowerCase();
    const resolvedKraPin = (params.kraPin?.trim().toUpperCase() || `REG-${params.regNumber.trim().toUpperCase()}`).slice(0, 64);

    if (hasDbCorporate()) {
        const existingCorp = await prisma.corporateAccount.findFirst({
            where: {
                OR: [
                    { billingEmail: { equals: cleanEmail, mode: 'insensitive' } },
                    { kraPin: resolvedKraPin },
                ],
            },
            select: { id: true, billingEmail: true },
        });
        if (existingCorp) {
            return {
                conflict:
                    existingCorp.billingEmail.toLowerCase() === cleanEmail
                        ? 'A corporate account with this business email already exists'
                        : 'A corporate account with this KRA PIN or registration number already exists',
            } as any;
        }

        // Ensure or create User record for Corporate Admin login & password reset
        let userId: string;
        const existingUser = await prisma.user.findFirst({
            where: { OR: [{ email: { equals: cleanEmail, mode: 'insensitive' } }, { phone: params.phone }] },
            select: { id: true, password: true },
        });
        if (existingUser) {
            const passwordMatches =
                Boolean(params.rawPassword && existingUser.password) &&
                (await bcrypt.compare(params.rawPassword!, existingUser.password!));
            if (!passwordMatches) {
                return {
                    conflict:
                        'An account with this email or phone already exists. Please sign in with your existing password or use a different corporate email.',
                } as any;
            }
            userId = existingUser.id;
        } else {
            const createdUser = await prisma.user.create({
                data: {
                    email: cleanEmail,
                    phone: params.phone,
                    password: params.hashedPassword,
                    fullName: params.adminName,
                    role: 'PASSENGER',
                    status: 'ACTIVE',
                    city: params.city,
                },
                select: { id: true },
            });
            userId = createdUser.id;
        }

        const createdCorp = await prisma.corporateAccount.create({
            data: {
                companyName: params.companyName,
                kraPin: resolvedKraPin,
                billingEmail: cleanEmail,
                contactPhone: params.phone,
                creditLimit: 500000,
                creditUsed: 0,
                status: 'ACTIVE',
            },
        });

        const costCenter = await prisma.corporateCostCenter.create({
            data: {
                corporateAccountId: createdCorp.id,
                code: 'GEN',
                name: 'Executive',
                monthlyBudget: 250000,
                managerUserId: userId,
            },
        });

        const adminEmp = await prisma.corporateEmployee.create({
            data: {
                corporateAccountId: createdCorp.id,
                costCenterId: costCenter.id,
                userId,
                employeeId: 'EMP-ADMIN-001',
                fullName: params.adminName,
                email: cleanEmail,
                phone: params.phone,
                monthlyAllowance: 45000,
                status: 'ACTIVE',
            },
            include: { costCenter: true },
        });

        const meta: CorporateMeta = {
            regNumber: params.regNumber,
            industry: params.industry,
            city: params.city,
            country: params.country,
            adminUserId: userId,
        };
        const wallet = defaultWallet(createdCorp.id, 0, 0);
        wallet.balance = 0;
        wallet.overdraftLimit = 50000;
        const policy = defaultPolicy(createdCorp.id);

        await Promise.all([
            writeSettingJson(`corp:meta:${createdCorp.id}`, meta),
            writeSettingJson(`corp:wallet:${createdCorp.id}`, wallet),
            writeSettingJson(`corp:policy:${createdCorp.id}`, policy),
            writeSettingJson(`corp:tx:${createdCorp.id}`, []),
        ]);

        const account = mapDbAccount(createdCorp, meta);
        const adminMember = mapDbMember(adminEmp, userId);

        // Mirror password hash in memory for immediate in-process fallback resilience
        corporateService.setAdminPasswordHash(account.id, params.hashedPassword);

        return {
            account,
            wallet,
            policy,
            adminMember,
            authUserId: userId,
        };
    }

    // Fallback when running in mocked unit tests without Prisma corporate tables
    const existing = corporateService.getAccount(cleanEmail);
    if (existing) {
        return { conflict: 'A corporate account with this business email already exists' } as any;
    }

    const { account, wallet, policy, adminMember } = corporateService.createAccount({
        companyName: params.companyName,
        businessEmail: cleanEmail,
        phone: params.phone,
        regNumber: params.regNumber,
        kraPin: params.kraPin,
        industry: params.industry,
        city: params.city,
        country: params.country,
        adminName: params.adminName,
    });
    corporateService.setAdminPasswordHash(account.id, params.hashedPassword);

    let authUserId = adminMember.id;
    try {
        if ((prisma as any)?.user?.findFirst && (prisma as any)?.user?.create) {
            const existingUser = await prisma.user.findFirst({
                where: { OR: [{ email: cleanEmail }, { phone: params.phone }] },
                select: { id: true },
            });
            if (!existingUser) {
                const createdUser = await prisma.user.create({
                    data: {
                        email: cleanEmail,
                        phone: params.phone,
                        password: params.hashedPassword,
                        fullName: params.adminName,
                        role: 'PASSENGER',
                        city: params.city,
                    },
                });
                authUserId = createdUser.id;
                corporateService.updateMember(adminMember.id, { userId: createdUser.id });
            }
        }
    } catch {
        // Ignore in mocked test environments
    }

    return { account, wallet, policy, adminMember, authUserId };
}

export async function getPersistedOverview(orgId: string) {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({
                where: { id: orgId },
                include: {
                    employees: { include: { costCenter: true } },
                },
            });
            if (row) {
                const [meta, walletSetting, policySetting, trips] = await Promise.all([
                    readSettingJson<CorporateMeta>(`corp:meta:${row.id}`),
                    readSettingJson<CorporateWallet>(`corp:wallet:${row.id}`),
                    readSettingJson<CorporateRidePolicy>(`corp:policy:${row.id}`),
                    getPersistedTrips(row.id),
                ]);
                const account = mapDbAccount(row, meta);
                const wallet = walletSetting || defaultWallet(row.id, row.creditLimit, row.creditUsed);
                const policy = policySetting || defaultPolicy(row.id);
                const members = row.employees.map((e: any) => mapDbMember(e, meta?.adminUserId));
                const activeMembersCount = members.filter((m) => m.status === 'ACTIVE').length;
                const totalSpendMonth = trips.reduce((sum, t) => sum + t.fare, 0);
                const pendingJustifications = trips.filter((t) => t.isOutOfPolicy && t.reviewStatus === 'PENDING_REVIEW').length;

                return {
                    account,
                    wallet,
                    policy,
                    metrics: {
                        totalSpendMonth,
                        totalTripsMonth: trips.length,
                        activeMembersCount,
                        totalMembersCount: members.length,
                        pendingJustifications,
                        availableBuffer: Math.max(0, wallet.overdraftLimit - wallet.overdraftUsed),
                        walletBalance: wallet.balance,
                    },
                    recentTrips: trips.slice(0, 5),
                    recentMembers: members.slice(0, 5),
                };
            }
        } catch (err: any) {
            console.warn('Corporate overview DB fallback:', err?.message || err);
        }
    }

    return corporateService.getOverviewStats(orgId);
}

export async function updatePersistedCorporateAccount(
    orgId: string,
    updates: Partial<Pick<CorporateAccount, 'companyName' | 'businessEmail' | 'phone' | 'kraPin' | 'industry' | 'city' | 'country'>>
): Promise<CorporateAccount | null> {
    if (hasDbCorporate()) {
        try {
            const existing = await prisma.corporateAccount.findUnique({ where: { id: orgId } });
            if (existing) {
                const updated = await prisma.corporateAccount.update({
                    where: { id: orgId },
                    data: {
                        ...(updates.companyName ? { companyName: updates.companyName.trim().slice(0, 120) } : {}),
                        ...(updates.businessEmail ? { billingEmail: updates.businessEmail.trim().toLowerCase() } : {}),
                        ...(updates.phone !== undefined ? { contactPhone: updates.phone.trim().slice(0, 32) } : {}),
                        ...(updates.kraPin ? { kraPin: updates.kraPin.trim().toUpperCase().slice(0, 64) } : {}),
                    },
                });
                const prevMeta = (await readSettingJson<CorporateMeta>(`corp:meta:${orgId}`)) || {
                    regNumber: updated.kraPin,
                    city: 'Nairobi',
                    country: 'Kenya',
                };
                const nextMeta: CorporateMeta = {
                    ...prevMeta,
                    ...(updates.industry !== undefined ? { industry: updates.industry } : {}),
                    ...(updates.city ? { city: updates.city } : {}),
                    ...(updates.country ? { country: updates.country } : {}),
                };
                await writeSettingJson(`corp:meta:${orgId}`, nextMeta);
                return mapDbAccount(updated, nextMeta);
            }
        } catch (err: any) {
            console.warn('Corporate update DB fallback:', err?.message || err);
        }
    }

    return corporateService.updateAccount(orgId, updates);
}

export async function getPersistedMembers(orgId: string): Promise<CorporateMember[]> {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({
                where: { id: orgId },
                include: { employees: { include: { costCenter: true } } },
            });
            if (row) {
                const meta = await readSettingJson<CorporateMeta>(`corp:meta:${orgId}`);
                return row.employees.map((e: any) => mapDbMember(e, meta?.adminUserId));
            }
        } catch (err: any) {
            console.warn('Corporate members DB fallback:', err?.message || err);
        }
    }

    return corporateService.getMembers(orgId);
}

export async function invitePersistedMember(params: {
    corporateAccountId: string;
    fullName: string;
    email: string;
    phone: string;
    role: 'ADMIN' | 'BILLING_LEAD' | 'EMPLOYEE';
    department: string;
    invitedBy: string;
    inviteOrigin?: string;
}): Promise<{ member: CorporateMember; invite: CorporateInvite }> {
    const cleanEmail = params.email.trim().toLowerCase();

    if (hasDbCorporate()) {
        try {
            const acct = await prisma.corporateAccount.findUnique({
                where: { id: params.corporateAccountId },
                include: { costCenters: true },
            });
            if (acct) {
                const meta = await readSettingJson<CorporateMeta>(`corp:meta:${acct.id}`);
                const deptName = (params.department || 'General').trim().slice(0, 80) || 'General';
                let costCenter = acct.costCenters.find(
                    (c: any) => c.name.trim().toLowerCase() === deptName.toLowerCase()
                );

                if (!costCenter) {
                    const existingCodes = new Set(
                        acct.costCenters.map((c: any) => String(c.code || '').toUpperCase())
                    );
                    const baseCode =
                        deptName
                            .toUpperCase()
                            .replace(/[^A-Z0-9]+/g, '')
                            .slice(0, 6) || 'DEPT';
                    const uniqueCode = existingCodes.has(baseCode)
                        ? `${baseCode.slice(0, 4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
                        : baseCode;

                    costCenter = await prisma.corporateCostCenter.create({
                        data: {
                            corporateAccountId: acct.id,
                            code: uniqueCode,
                            name: deptName,
                            monthlyBudget: 250000,
                        },
                    });
                }

                const existingUser = await prisma.user.findFirst({
                    where: { email: { equals: cleanEmail, mode: 'insensitive' } },
                    select: { id: true },
                });
                const placeholderUserId = existingUser?.id || `invited:${crypto.randomUUID()}`;

                const emp = await prisma.corporateEmployee.create({
                    data: {
                        corporateAccountId: acct.id,
                        costCenterId: costCenter.id,
                        userId: placeholderUserId,
                        employeeId: `EMP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
                        fullName: params.fullName.trim().slice(0, 120),
                        email: cleanEmail,
                        phone: params.phone.trim().slice(0, 32),
                        status: 'INVITED',
                    },
                    include: { costCenter: true },
                });

                const token = `inv_${crypto.randomBytes(24).toString('hex')}`;
                const now = new Date();
                const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
                const invite: CorporateInvite = {
                    id: `inv-id-${crypto.randomBytes(6).toString('hex')}`,
                    token,
                    corporateAccountId: acct.id,
                    email: cleanEmail,
                    phone: params.phone.trim(),
                    role: params.role,
                    department: costCenter.name,
                    invitedBy: params.invitedBy,
                    createdAt: now.toISOString(),
                    expiresAt,
                    status: 'PENDING',
                };

                const accountObj = mapDbAccount(acct, meta);
                await writeSettingJson(`corp:invite:${token}`, {
                    invite,
                    account: accountObj,
                    memberId: emp.id,
                } as PersistedInviteRecord);

                const baseUrl = (params.inviteOrigin || process.env.NEXT_PUBLIC_SITE_URL || 'https://cabi.africa').replace(/\/+$/, '');
                const inviteUrl = `${baseUrl}/corporate/join?token=${token}`;
                // Dispatch invite email asynchronously so slow SMTP never blocks the API response
                void sendEmailMessage({
                    to: cleanEmail,
                    subject: `You're invited to join ${accountObj.companyName} on CABI for Business`,
                    text: `${params.invitedBy} invited you to join ${accountObj.companyName} on CABI for Business. Accept here: ${inviteUrl}`,
                    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#131313;color:#f4f2ec;border-radius:10px;border:1px solid rgba(212,175,55,0.35);"><h2 style="color:#D4AF37;margin:0 0 12px;">CABI for Business Invitation</h2><p style="color:#d0c5af;font-size:14px;">${params.invitedBy} invited you to join <strong>${accountObj.companyName}</strong> (${costCenter.name}).</p><p style="text-align:center;margin:20px 0;"><a href="${inviteUrl}" style="display:inline-block;background:#D4AF37;color:#141000;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:800;">Accept Invitation</a></p></div>`,
                }).catch((err: any) => {
                    console.warn('Corporate invite email delivery skipped:', err?.message || err);
                });

                return { member: mapDbMember(emp, meta?.adminUserId), invite };
            }
        } catch (err: any) {
            console.warn('Corporate invite DB fallback:', err?.message || err);
        }
    }

    return corporateService.inviteMember(params);
}

export async function updatePersistedMember(
    orgId: string,
    memberId: string,
    updates: Partial<CorporateMember>
): Promise<CorporateMember | null> {
    if (hasDbCorporate()) {
        try {
            const existing = await prisma.corporateEmployee.findFirst({
                where: { id: memberId, corporateAccountId: orgId },
                include: { costCenter: true },
            });
            if (existing) {
                const updated = await prisma.corporateEmployee.update({
                    where: { id: memberId },
                    data: {
                        ...(updates.fullName ? { fullName: updates.fullName.trim().slice(0, 120) } : {}),
                        ...(updates.phone !== undefined ? { phone: updates.phone.trim().slice(0, 32) } : {}),
                        ...(updates.status ? { status: updates.status } : {}),
                    },
                    include: { costCenter: true },
                });
                const meta = await readSettingJson<CorporateMeta>(`corp:meta:${orgId}`);
                return mapDbMember(updated, meta?.adminUserId);
            }
        } catch (err: any) {
            console.warn('Corporate member update DB fallback:', err?.message || err);
        }
    }

    return corporateService.updateMember(memberId, updates);
}

export async function removePersistedMember(orgId: string, memberId: string): Promise<boolean> {
    if (hasDbCorporate()) {
        try {
            const existing = await prisma.corporateEmployee.findFirst({
                where: { id: memberId, corporateAccountId: orgId },
                select: { id: true },
            });
            if (existing) {
                await prisma.corporateEmployee.delete({ where: { id: memberId } });
                return true;
            }
        } catch (err: any) {
            console.warn('Corporate member delete DB fallback:', err?.message || err);
        }
    }

    return corporateService.removeMember(memberId);
}

export async function getPersistedInviteByToken(
    token: string
): Promise<{ invite: CorporateInvite; account: CorporateAccount; memberId?: string } | null> {
    const persisted = await readSettingJson<PersistedInviteRecord>(`corp:invite:${token}`);
    if (persisted?.invite) {
        if (persisted.invite.status !== 'PENDING') return null;
        if (new Date(persisted.invite.expiresAt) < new Date()) return null;
        return persisted;
    }

    return corporateService.getInviteByToken(token);
}

export async function acceptPersistedInvite(
    token: string,
    userId: string,
    callerEmail?: string
): Promise<CorporateMember | null> {
    const persisted = await readSettingJson<PersistedInviteRecord>(`corp:invite:${token}`);
    if (persisted?.invite) {
        if (persisted.invite.status !== 'PENDING' || new Date(persisted.invite.expiresAt) < new Date()) {
            return null;
        }
        if (callerEmail && persisted.invite.email.toLowerCase() !== callerEmail.toLowerCase()) {
            return null;
        }

        if (hasDbCorporate()) {
            const updated = await prisma.corporateEmployee.update({
                where: { id: persisted.memberId },
                data: { userId, status: 'ACTIVE' },
                include: { costCenter: true },
            });
            persisted.invite.status = 'ACCEPTED';
            await writeSettingJson(`corp:invite:${token}`, persisted);
            return mapDbMember(updated);
        }
    }

    return corporateService.acceptInvite(token, userId, callerEmail);
}

export async function getPersistedWalletAndTransactions(
    orgId: string
): Promise<{ wallet: CorporateWallet | undefined; transactions: CorporateTransaction[] }> {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({ where: { id: orgId } });
            if (row) {
                const [walletSetting, txSetting] = await Promise.all([
                    readSettingJson<CorporateWallet>(`corp:wallet:${orgId}`),
                    readSettingJson<CorporateTransaction[]>(`corp:tx:${orgId}`),
                ]);
                return {
                    wallet: walletSetting || defaultWallet(row.id, row.creditLimit, row.creditUsed),
                    transactions: Array.isArray(txSetting) ? txSetting : [],
                };
            }
        } catch (err: any) {
            console.warn('Corporate wallet DB fallback:', err?.message || err);
        }
    }

    return {
        wallet: corporateService.getWallet(orgId),
        transactions: corporateService.getTransactions(orgId),
    };
}

export async function topUpPersistedWallet(
    orgId: string,
    amount: number,
    paymentMethod: 'MPESA' | 'CARD' | 'BANK_TRANSFER',
    reference: string
): Promise<CorporateWallet> {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({ where: { id: orgId } });
            if (row) {
                const existingWallet =
                    (await readSettingJson<CorporateWallet>(`corp:wallet:${orgId}`)) ||
                    defaultWallet(row.id, row.creditLimit, row.creditUsed);
                const existingTx = (await readSettingJson<CorporateTransaction[]>(`corp:tx:${orgId}`)) || [];

                let remaining = amount;
                if (existingWallet.overdraftUsed > 0) {
                    const paidOff = Math.min(existingWallet.overdraftUsed, remaining);
                    existingWallet.overdraftUsed -= paidOff;
                    remaining -= paidOff;
                }
                existingWallet.balance += remaining;
                existingWallet.status = existingWallet.overdraftUsed > 0 ? 'OVERDRAWN' : 'ACTIVE';
                existingWallet.lastTopUpAt = new Date().toISOString();

                const tx: CorporateTransaction = {
                    id: `tx-${crypto.randomBytes(6).toString('hex')}`,
                    corporateAccountId: orgId,
                    type: 'TOP_UP',
                    amount,
                    paymentMethod,
                    reference,
                    balanceAfter: existingWallet.balance,
                    overdraftUsedAfter: existingWallet.overdraftUsed,
                    description: `Corporate wallet top-up via ${paymentMethod} (${reference})`,
                    createdAt: new Date().toISOString(),
                };

                await Promise.all([
                    prisma.corporateAccount.update({
                        where: { id: orgId },
                        data: { creditLimit: { increment: amount } },
                    }),
                    writeSettingJson(`corp:wallet:${orgId}`, existingWallet),
                    writeSettingJson(`corp:tx:${orgId}`, [tx, ...existingTx].slice(0, 200)),
                ]);
                return existingWallet;
            }
        } catch (err: any) {
            console.warn('Corporate top-up DB fallback:', err?.message || err);
        }
    }

    return corporateService.topUpWallet(orgId, amount, paymentMethod, reference);
}

export async function getPersistedPolicy(orgId: string): Promise<CorporateRidePolicy | undefined> {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({ where: { id: orgId }, select: { id: true } });
            if (row) {
                return (await readSettingJson<CorporateRidePolicy>(`corp:policy:${orgId}`)) || defaultPolicy(orgId);
            }
        } catch (err: any) {
            console.warn('Corporate policy DB fallback:', err?.message || err);
        }
    }

    return corporateService.getPolicy(orgId);
}

export async function updatePersistedPolicy(
    orgId: string,
    updates: Partial<CorporateRidePolicy>
): Promise<CorporateRidePolicy> {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({ where: { id: orgId }, select: { id: true } });
            if (row) {
                const current = (await readSettingJson<CorporateRidePolicy>(`corp:policy:${orgId}`)) || defaultPolicy(orgId);
                const next: CorporateRidePolicy = {
                    ...current,
                    ...updates,
                    id: current.id,
                    corporateAccountId: orgId,
                    updatedAt: new Date().toISOString(),
                };
                await writeSettingJson(`corp:policy:${orgId}`, next);
                return next;
            }
        } catch (err: any) {
            console.warn('Corporate policy update DB fallback:', err?.message || err);
        }
    }

    return corporateService.updatePolicy(orgId, updates);
}

export async function getPersistedTrips(orgId: string): Promise<CorporateTrip[]> {
    if (hasDbCorporate()) {
        try {
            const row = await prisma.corporateAccount.findUnique({
                where: { id: orgId },
                include: { employees: { include: { costCenter: true } } },
            });
            if (row) {
                const realUserIds = row.employees
                    .map((e: any) => e.userId)
                    .filter((uid: string) => uid && !uid.startsWith('invited:'));
                if (realUserIds.length === 0) return [];

                const [rides, reviews] = await Promise.all([
                    (prisma.ride.findMany as any)({
                        where: {
                            passengerId: { in: realUserIds },
                            paymentMethod: 'CORPORATE',
                        },
                        orderBy: { createdAt: 'desc' },
                        take: 100,
                    }),
                    readSettingJson<Record<string, { status: 'APPROVED' | 'FLAGGED'; reviewedBy: string }>>(
                        `corp:trip-reviews:${orgId}`
                    ),
                ]);

                const empByUserId = new Map<string, any>();
                row.employees.forEach((e: any) => empByUserId.set(e.userId, e));

                return rides
                    .filter((r: any) => {
                        const pickupMeta =
                            typeof r.pickupLocation === 'object' && r.pickupLocation !== null
                                ? (r.pickupLocation as Record<string, any>)
                                : {};
                        return !pickupMeta.corporateAccountId || pickupMeta.corporateAccountId === orgId;
                    })
                    .map((r: any) => {
                        const emp = empByUserId.get(r.passengerId);
                        const review = reviews?.[r.id];
                        const pickupMeta =
                            typeof r.pickupLocation === 'object' && r.pickupLocation !== null
                                ? (r.pickupLocation as Record<string, any>)
                                : {};
                        const dropoffMeta =
                            typeof r.dropoffLocation === 'object' && r.dropoffLocation !== null
                                ? (r.dropoffLocation as Record<string, any>)
                                : {};
                        const isOutOfPolicy = Boolean(pickupMeta.isOutOfPolicy);
                        return {
                            id: r.id,
                            corporateAccountId: orgId,
                            memberId: emp?.id || r.passengerId,
                            memberName: emp?.fullName || 'Team Member',
                            department: emp?.costCenter?.name || 'General',
                            pickupLocation:
                                typeof r.pickupLocation === 'string'
                                    ? r.pickupLocation
                                    : pickupMeta.address || 'Nairobi',
                            dropoffLocation:
                                typeof r.dropoffLocation === 'string'
                                    ? r.dropoffLocation
                                    : dropoffMeta.address || 'Nairobi',
                            vehicleType: r.requestedVehicleType || 'STANDARD',
                            fare: Number(r.fare || 0),
                            date: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
                            isOutOfPolicy,
                            reviewStatus: review?.status || (isOutOfPolicy ? 'FLAGGED' : 'APPROVED'),
                            reviewedBy: review?.reviewedBy,
                            receiptNumber: r.tripCode || `CABI-${String(r.id).slice(0, 8).toUpperCase()}`,
                        };
                    });
            }
        } catch (err: any) {
            console.warn('Corporate trips DB fallback:', err?.message || err);
        }
    }

    return corporateService.getTrips(orgId);
}

export async function updatePersistedTripReview(
    orgId: string,
    tripId: string,
    status: 'APPROVED' | 'FLAGGED',
    reviewedBy: string
): Promise<CorporateTrip | null> {
    if (hasDbCorporate()) {
        try {
            const trips = await getPersistedTrips(orgId);
            const target = trips.find((t) => t.id === tripId);
            if (target) {
                const reviews =
                    (await readSettingJson<Record<string, { status: 'APPROVED' | 'FLAGGED'; reviewedBy: string }>>(
                        `corp:trip-reviews:${orgId}`
                    )) || {};
                reviews[tripId] = { status, reviewedBy };
                await writeSettingJson(`corp:trip-reviews:${orgId}`, reviews);
                return { ...target, reviewStatus: status, reviewedBy };
            }
        } catch (err: any) {
            console.warn('Corporate trip review DB fallback:', err?.message || err);
        }
    }

    return corporateService.updateTripReview(tripId, status, reviewedBy);
}
