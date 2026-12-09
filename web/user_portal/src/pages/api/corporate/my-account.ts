import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { getPersistedPolicy, getPersistedWalletAndTransactions } from '@/lib/corporatePersistence';

function parseHourMinute(value?: string): number | null {
    if (!value || typeof value !== 'string') return null;
    const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const userId = String(caller.sub || caller.id || '').trim();

    try {
        const employee = await prisma.corporateEmployee.findFirst({
            where: { userId, status: 'ACTIVE' },
            include: {
                account: {
                    include: {
                        costCenters: true,
                    },
                },
                costCenter: true,
            },
        });

        if (!employee || !employee.account) {
            return res.status(200).json({
                success: true,
                enrolled: false,
                account: null,
                accounts: [],
            });
        }

        const [policy, walletBundle] = await Promise.all([
            getPersistedPolicy(employee.corporateAccountId),
            getPersistedWalletAndTransactions(employee.corporateAccountId),
        ]);
        const wallet = walletBundle?.wallet;

        const overdraftLimit = Number(policy?.safetyOverdraftBuffer ?? wallet?.overdraftLimit ?? 0);
        const prepaidBalance = Math.max(0, Number(wallet?.balance ?? 0));
        const overdraftUsed = Math.max(0, Number(wallet?.overdraftUsed ?? 0));
        const availableFunds = prepaidBalance + Math.max(0, overdraftLimit - overdraftUsed);

        // Evaluate current EAT (UTC+3) time & day against corporate policy for live UX warnings
        const eatNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const currentDay = dayNames[eatNow.getUTCDay()];
        const allowedDays = Array.isArray(policy?.allowedDays) ? policy!.allowedDays : [];
        const outsideAllowedDay = !employee.allowAfterHours && allowedDays.length > 0 && !allowedDays.includes(currentDay);

        let outsideAllowedHours = false;
        if (!employee.allowAfterHours && policy?.allowedHoursStart && policy?.allowedHoursEnd) {
            const startMin = parseHourMinute(policy.allowedHoursStart);
            const endMin = parseHourMinute(policy.allowedHoursEnd);
            if (startMin !== null && endMin !== null) {
                const nowMin = eatNow.getUTCHours() * 60 + eatNow.getUTCMinutes();
                const inWindow = startMin <= endMin ? nowMin >= startMin && nowMin <= endMin : nowMin >= startMin || nowMin <= endMin;
                outsideAllowedHours = !inWindow;
            }
        }

        const accountSummary = {
            id: employee.account.id,
            companyName: employee.account.companyName,
            billingEmail: employee.account.billingEmail,
            status: employee.account.status,
            costCenters: (employee.account.costCenters || []).map((cc) => ({
                id: cc.id,
                name: cc.name,
                code: cc.code,
                monthlyBudget: cc.monthlyBudget,
                currentSpent: cc.currentSpend,
            })),
        };

        return res.status(200).json({
            success: true,
            enrolled: true,
            account: accountSummary,
            accounts: [accountSummary],
            employee: {
                id: employee.id,
                employeeId: employee.employeeId,
                fullName: employee.fullName,
                monthlyAllowance: employee.monthlyAllowance,
                currentMonthSpent: employee.currentMonthSpent,
                allowAfterHours: employee.allowAfterHours,
                costCenter: employee.costCenter
                    ? {
                          id: employee.costCenter.id,
                          code: employee.costCenter.code,
                          name: employee.costCenter.name,
                          monthlyBudget: employee.costCenter.monthlyBudget,
                          currentSpend: employee.costCenter.currentSpend,
                      }
                    : null,
            },
            wallet: {
                balance: prepaidBalance,
                overdraftLimit,
                overdraftUsed,
                availableFunds,
                status: wallet?.status || 'ACTIVE',
            },
            policy: policy || null,
            liveChecks: {
                currentDayEat: currentDay,
                outsideAllowedDay,
                outsideAllowedHours,
            },
        });
    } catch (error: any) {
        console.error('Error fetching corporate my-account:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Failed to load corporate account status.' });
    }
}
