import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { maskEmail, maskPhone } from '@/lib/registrationSecurity';

export interface SearchableDriverResult {
    driverProfileId: string;
    userId: string;
    fullName: string;
    licenseNumber: string;
    maskedEmail: string;
    maskedPhone: string;
    alreadyInGroup: boolean;
    currentGroupName?: string;
}

export interface ResolvedDriverRecord {
    driverProfileId: string;
    userId: string;
    fullName: string;
    email: string;
    phone: string;
    licenseNumber: string;
    driverGroupId: string | null;
    currentGroupName?: string;
}

export interface DriverGroupInvite {
    id: string;
    token: string;
    groupId: string;
    groupName: string;
    organizationType: string;
    invitedByName: string;
    invitedByEmail: string;
    driverProfileId: string;
    driverUserId: string;
    driverName: string;
    driverEmail: string;
    status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
    createdAt: string;
    expiresAt: string;
    respondedAt?: string;
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface DevDriverRecord extends ResolvedDriverRecord {
    groupName?: string;
}

const devSampleDrivers: DevDriverRecord[] = [
    {
        driverProfileId: 'drv-prof-101',
        userId: 'usr-drv-101',
        fullName: 'Samuel Kamau',
        email: 'samuel.kamau@drivers.cabi.africa',
        phone: '+254712111222',
        licenseNumber: 'DL-KE-884101',
        driverGroupId: null,
    },
    {
        driverProfileId: 'drv-prof-102',
        userId: 'usr-drv-102',
        fullName: 'Beatrice Wanjiru',
        email: 'beatrice.wanjiru@drivers.cabi.africa',
        phone: '+254722333444',
        licenseNumber: 'DL-KE-884102',
        driverGroupId: null,
    },
    {
        driverProfileId: 'drv-prof-103',
        userId: 'usr-drv-103',
        fullName: 'Peter Otieno',
        email: 'peter.otieno@drivers.cabi.africa',
        phone: '+254733555666',
        licenseNumber: 'DL-KE-884103',
        driverGroupId: 'grp-existing-westlands',
        currentGroupName: 'Westlands Executive Fleet',
    },
];

declare global {
    // eslint-disable-next-line no-var
    var driverGroupInviteMemStore: Map<string, DriverGroupInvite> | undefined;
    // eslint-disable-next-line no-var
    var driverGroupMemGroups: Map<string, { id: string; name: string; description: string }> | undefined;
}

const inviteMemStore = global.driverGroupInviteMemStore || new Map<string, DriverGroupInvite>();
const groupMemStore = global.driverGroupMemGroups || new Map<string, { id: string; name: string; description: string }>();

if (process.env.NODE_ENV !== 'production') {
    global.driverGroupInviteMemStore = inviteMemStore;
    global.driverGroupMemGroups = groupMemStore;
}

export function resetDriverGroupMemoryForTest(): void {
    inviteMemStore.clear();
    groupMemStore.clear();
    devSampleDrivers[0].driverGroupId = null;
    devSampleDrivers[1].driverGroupId = null;
    devSampleDrivers[2].driverGroupId = 'grp-existing-westlands';
}

function allowMemoryFallback(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.ALLOW_MEMORY_OTP_FALLBACK === 'true';
}

export async function searchRegisteredDrivers(rawQuery: string): Promise<SearchableDriverResult[]> {
    const query = rawQuery.trim();
    if (query.length < 2) return [];

    try {
        if (prisma?.driverProfile?.findMany) {
            const profiles = await prisma.driverProfile.findMany({
                where: {
                    OR: [
                        { id: { contains: query, mode: 'insensitive' } },
                        { userId: { contains: query, mode: 'insensitive' } },
                        { licenseNumber: { contains: query, mode: 'insensitive' } },
                        {
                            user: {
                                OR: [
                                    { email: { contains: query, mode: 'insensitive' } },
                                    { phone: { contains: query, mode: 'insensitive' } },
                                    { fullName: { contains: query, mode: 'insensitive' } },
                                ],
                            },
                        },
                    ],
                },
                include: {
                    user: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                            phone: true,
                        },
                    },
                    driver_groups: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                },
                take: 10,
            });

            return profiles.map((p: any) => ({
                driverProfileId: p.id,
                userId: p.userId,
                fullName: p.user?.fullName || 'Registered Driver',
                licenseNumber: p.licenseNumber,
                maskedEmail: maskEmail(p.user?.email) || '***',
                maskedPhone: maskPhone(p.user?.phone) || '***',
                alreadyInGroup: Boolean(p.driverGroupId),
                currentGroupName: p.driver_groups?.name || undefined,
            }));
        }
    } catch (err) {
        if (!allowMemoryFallback()) {
            throw err;
        }
    }

    if (!allowMemoryFallback()) {
        return [];
    }

    const q = query.toLowerCase();
    return devSampleDrivers
        .filter(
            (d) =>
                d.driverProfileId.toLowerCase().includes(q) ||
                d.userId.toLowerCase().includes(q) ||
                d.licenseNumber.toLowerCase().includes(q) ||
                d.email.toLowerCase().includes(q) ||
                d.phone.toLowerCase().includes(q) ||
                d.fullName.toLowerCase().includes(q)
        )
        .slice(0, 10)
        .map((d) => ({
            driverProfileId: d.driverProfileId,
            userId: d.userId,
            fullName: d.fullName,
            licenseNumber: d.licenseNumber,
            maskedEmail: maskEmail(d.email) || '***',
            maskedPhone: maskPhone(d.phone) || '***',
            alreadyInGroup: Boolean(d.driverGroupId),
            currentGroupName: d.currentGroupName,
        }));
}

export async function resolveRegisteredDriver(driverProfileId: string): Promise<ResolvedDriverRecord | null> {
    try {
        if (prisma?.driverProfile?.findUnique) {
            const p: any = await prisma.driverProfile.findUnique({
                where: { id: driverProfileId },
                include: {
                    user: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                            phone: true,
                        },
                    },
                    driver_groups: {
                        select: {
                            name: true,
                        },
                    },
                },
            });
            if (p) {
                return {
                    driverProfileId: p.id,
                    userId: p.userId,
                    fullName: p.user?.fullName || 'Registered Driver',
                    email: p.user?.email || '',
                    phone: p.user?.phone || '',
                    licenseNumber: p.licenseNumber,
                    driverGroupId: p.driverGroupId || null,
                    currentGroupName: p.driver_groups?.name || undefined,
                };
            }
            return null;
        }
    } catch (err) {
        if (!allowMemoryFallback()) {
            throw err;
        }
    }

    if (allowMemoryFallback()) {
        const found = devSampleDrivers.find((d) => d.driverProfileId === driverProfileId);
        return found ? { ...found } : null;
    }

    return null;
}

export async function createDriverGroupRecord(params: {
    name: string;
    description: string;
}): Promise<{ id: string; name: string }> {
    const id = `grp-${crypto.randomUUID().slice(0, 12)}`;
    try {
        if (prisma?.driver_groups?.create) {
            const created = await prisma.driver_groups.create({
                data: {
                    id,
                    name: params.name,
                    description: params.description,
                    updatedAt: new Date(),
                },
            });
            return { id: created.id, name: created.name };
        }
    } catch (err) {
        if (!allowMemoryFallback()) {
            throw err;
        }
    }

    groupMemStore.set(id, { id, name: params.name, description: params.description });
    return { id, name: params.name };
}

export async function createDriverGroupInvitation(params: {
    groupId: string;
    groupName: string;
    organizationType: string;
    invitedByName: string;
    invitedByEmail: string;
    driver: ResolvedDriverRecord;
}): Promise<DriverGroupInvite> {
    const token = `dgi_${crypto.randomBytes(24).toString('hex')}`;
    const now = Date.now();
    const invite: DriverGroupInvite = {
        id: `dginv-${crypto.randomUUID().slice(0, 10)}`,
        token,
        groupId: params.groupId,
        groupName: params.groupName,
        organizationType: params.organizationType,
        invitedByName: params.invitedByName,
        invitedByEmail: params.invitedByEmail,
        driverProfileId: params.driver.driverProfileId,
        driverUserId: params.driver.userId,
        driverName: params.driver.fullName,
        driverEmail: params.driver.email,
        status: 'PENDING',
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + INVITE_TTL_MS).toISOString(),
    };

    const key = `driver_group_invite:${token}`;
    try {
        if (prisma?.setting?.upsert) {
            await prisma.setting.upsert({
                where: { key },
                update: { value: JSON.stringify(invite) },
                create: { key, value: JSON.stringify(invite) },
            });
            return invite;
        }
    } catch (err) {
        if (!allowMemoryFallback()) {
            throw err;
        }
    }

    inviteMemStore.set(token, invite);
    return invite;
}

export async function getDriverGroupInvitation(token: string): Promise<DriverGroupInvite | null> {
    const key = `driver_group_invite:${token}`;
    let invite: DriverGroupInvite | null = null;

    try {
        if (prisma?.setting?.findUnique) {
            const record = await prisma.setting.findUnique({ where: { key } });
            if (record?.value) {
                invite = (typeof record.value === 'string' ? JSON.parse(record.value) : record.value) as DriverGroupInvite;
            }
        }
    } catch {
        invite = null;
    }

    if (!invite && allowMemoryFallback()) {
        invite = inviteMemStore.get(token) || null;
    }

    if (!invite) return null;

    if (invite.status === 'PENDING' && new Date(invite.expiresAt).getTime() <= Date.now()) {
        invite.status = 'EXPIRED';
        await persistInviteUpdate(invite);
    }

    return invite;
}

async function persistInviteUpdate(invite: DriverGroupInvite): Promise<void> {
    const key = `driver_group_invite:${invite.token}`;
    try {
        if (prisma?.setting?.upsert) {
            await prisma.setting.upsert({
                where: { key },
                update: { value: JSON.stringify(invite) },
                create: { key, value: JSON.stringify(invite) },
            });
            return;
        }
    } catch {
        // fallback below if allowed
    }
    if (allowMemoryFallback()) {
        inviteMemStore.set(invite.token, invite);
    }
}

export async function respondToDriverGroupInvitation(params: {
    token: string;
    callerUserId: string;
    callerEmail?: string;
    action: 'accept' | 'decline';
}): Promise<{ ok: boolean; status: number; message: string; invite?: DriverGroupInvite }> {
    const invite = await getDriverGroupInvitation(params.token);
    if (!invite) {
        return { ok: false, status: 404, message: 'Driver group invitation not found.' };
    }

    if (invite.status !== 'PENDING') {
        return {
            ok: false,
            status: 400,
            message: `This invitation is no longer active (status: ${invite.status}).`,
        };
    }

    const emailMatch =
        params.callerEmail &&
        invite.driverEmail &&
        params.callerEmail.trim().toLowerCase() === invite.driverEmail.trim().toLowerCase();
    const idMatch = params.callerUserId === invite.driverUserId;

    if (!idMatch && !emailMatch) {
        return {
            ok: false,
            status: 403,
            message: 'Forbidden: this group invitation belongs to a different driver account.',
        };
    }

    if (params.action === 'decline') {
        invite.status = 'DECLINED';
        invite.respondedAt = new Date().toISOString();
        await persistInviteUpdate(invite);
        return {
            ok: true,
            status: 200,
            message: `You have declined the invitation to join ${invite.groupName}.`,
            invite,
        };
    }

    // ACCEPT: Atomically enforce single-group exclusivity (driver cannot be in > 1 group)
    let assigned = false;
    try {
        if (prisma?.driverProfile?.updateMany) {
            const updateResult = await prisma.driverProfile.updateMany({
                where: {
                    id: invite.driverProfileId,
                    driverGroupId: null,
                },
                data: {
                    driverGroupId: invite.groupId,
                },
            });
            if (updateResult.count === 0) {
                return {
                    ok: false,
                    status: 409,
                    message:
                        'You already belong to another driver group. A driver cannot be in more than 1 group at a time.',
                };
            }
            assigned = true;
        }
    } catch (err) {
        if (!allowMemoryFallback()) {
            throw err;
        }
    }

    if (!assigned && allowMemoryFallback()) {
        const memDriver = devSampleDrivers.find((d) => d.driverProfileId === invite.driverProfileId);
        if (memDriver) {
            if (memDriver.driverGroupId) {
                return {
                    ok: false,
                    status: 409,
                    message:
                        'You already belong to another driver group. A driver cannot be in more than 1 group at a time.',
                };
            }
            memDriver.driverGroupId = invite.groupId;
            memDriver.currentGroupName = invite.groupName;
            assigned = true;
        }
    }

    if (!assigned) {
        return {
            ok: false,
            status: 404,
            message: 'Driver profile not found. Complete driver registration first.',
        };
    }

    invite.status = 'ACCEPTED';
    invite.respondedAt = new Date().toISOString();
    await persistInviteUpdate(invite);

    return {
        ok: true,
        status: 200,
        message: `You have joined ${invite.groupName}.`,
        invite,
    };
}

export async function getDriverMembershipAndInvites(params: {
    userId: string;
    email?: string;
}): Promise<{
    currentGroup: { id: string; name: string } | null;
    pendingInvitations: DriverGroupInvite[];
}> {
    let currentGroup: { id: string; name: string } | null = null;
    let driverProfileId: string | null = null;
    const lowerEmail = (params.email || '').trim().toLowerCase();

    try {
        if (prisma?.driverProfile?.findFirst) {
            const profile: any = await prisma.driverProfile.findFirst({
                where: { userId: params.userId },
                include: {
                    driver_groups: { select: { id: true, name: true } },
                },
            });
            if (profile) {
                driverProfileId = profile.id;
                if (profile.driverGroupId) {
                    currentGroup = {
                        id: profile.driverGroupId,
                        name: profile.driver_groups?.name || 'Driver Group',
                    };
                }
            }
        }
    } catch {
        // fallback below if allowed
    }

    if (!driverProfileId && allowMemoryFallback()) {
        const mem = devSampleDrivers.find(
            (d) => d.userId === params.userId || (lowerEmail && d.email.toLowerCase() === lowerEmail)
        );
        if (mem) {
            driverProfileId = mem.driverProfileId;
            if (mem.driverGroupId) {
                currentGroup = {
                    id: mem.driverGroupId,
                    name: mem.currentGroupName || 'Driver Group',
                };
            }
        }
    }

    const pendingInvitations: DriverGroupInvite[] = [];
    const seenTokens = new Set<string>();
    const now = Date.now();

    try {
        if (prisma?.setting?.findMany) {
            const rows: any[] = await prisma.setting.findMany({
                where: { key: { startsWith: 'driver_group_invite:' } },
                take: 200,
            });
            for (const row of rows) {
                try {
                    const inv = (typeof row.value === 'string' ? JSON.parse(row.value) : row.value) as DriverGroupInvite;
                    if (!inv || inv.status !== 'PENDING') continue;
                    if (new Date(inv.expiresAt).getTime() <= now) continue;
                    const matches =
                        inv.driverUserId === params.userId ||
                        (driverProfileId && inv.driverProfileId === driverProfileId) ||
                        (lowerEmail && inv.driverEmail?.toLowerCase() === lowerEmail);
                    if (matches && !seenTokens.has(inv.token)) {
                        seenTokens.add(inv.token);
                        pendingInvitations.push(inv);
                    }
                } catch {
                    // ignore malformed entry
                }
            }
        }
    } catch {
        // fallback below if allowed
    }

    if (allowMemoryFallback()) {
        for (const inv of inviteMemStore.values()) {
            if (inv.status !== 'PENDING' || new Date(inv.expiresAt).getTime() <= now) continue;
            const matches =
                inv.driverUserId === params.userId ||
                (driverProfileId && inv.driverProfileId === driverProfileId) ||
                (lowerEmail && inv.driverEmail?.toLowerCase() === lowerEmail);
            if (matches && !seenTokens.has(inv.token)) {
                seenTokens.add(inv.token);
                pendingInvitations.push(inv);
            }
        }
    }

    return { currentGroup, pendingInvitations };
}

export async function leaveCurrentDriverGroup(params: {
    userId: string;
    email?: string;
}): Promise<{ ok: boolean; status: number; message: string }> {
    const lowerEmail = (params.email || '').trim().toLowerCase();

    try {
        if (prisma?.driverProfile?.updateMany) {
            const res = await prisma.driverProfile.updateMany({
                where: {
                    userId: params.userId,
                    driverGroupId: { not: null },
                },
                data: {
                    driverGroupId: null,
                },
            });
            if (res.count > 0) {
                return {
                    ok: true,
                    status: 200,
                    message: 'You have left your current driver group. You are now eligible to accept a new group invitation.',
                };
            }
            if (!allowMemoryFallback()) {
                return { ok: false, status: 404, message: 'You are not currently assigned to any driver group.' };
            }
        }
    } catch (err) {
        if (!allowMemoryFallback()) {
            throw err;
        }
    }

    if (allowMemoryFallback()) {
        const mem = devSampleDrivers.find(
            (d) => d.userId === params.userId || (lowerEmail && d.email.toLowerCase() === lowerEmail)
        );
        if (mem && mem.driverGroupId) {
            mem.driverGroupId = null;
            mem.currentGroupName = undefined;
            return {
                ok: true,
                status: 200,
                message: 'You have left your current driver group. You are now eligible to accept a new group invitation.',
            };
        }
    }

    return { ok: false, status: 404, message: 'You are not currently assigned to any driver group.' };
}
