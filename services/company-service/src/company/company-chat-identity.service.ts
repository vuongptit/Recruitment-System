import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CompanyChatIdentityDto } from './dto/chat-identity.dto';

export async function enqueueCompanyChatSnapshot(
  tx: Prisma.TransactionClient,
  companyId: string,
  removedUserIds: string[] = [],
): Promise<void> {
  const company = await tx.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { id: true, name: true, logoUrl: true },
  });
  const members = await tx.companyMember.findMany({
    where: { companyId }, orderBy: { userId: 'asc' },
    select: { userId: true, role: true },
  });
  const names = members.length ? await tx.$queryRaw<Array<{ id: string; name: string | null }>>(
    Prisma.sql`SELECT id, recruiter_full_name AS name FROM auth.users WHERE id = ANY(${members.map(m => m.userId)}::uuid[])`,
  ) : [];
  const byId = new Map(names.map(row => [row.id, row.name?.trim() || '']));
  const memberSnapshot = members.map(member => ({ userId: member.userId, role: member.role, name: byId.get(member.userId) ?? '' }));
  const fingerprint = createHash('sha256').update(JSON.stringify({ company: { name: company.name, avatarUrl: company.logoUrl ?? '' }, members: memberSnapshot })).digest('hex');
  const previous = await tx.companyChatSnapshotFingerprint.findUnique({ where: { companyId } });
  if (previous?.fingerprint === fingerprint) return;
  const versionedCompany = await tx.company.update({
    where: { id: companyId }, data: { chatProjectionVersion: { increment: 1 } },
    select: { chatProjectionVersion: true },
  });
  await tx.companyChatSnapshotFingerprint.upsert({
    where: { companyId }, create: { companyId, fingerprint }, update: { fingerprint },
  });
  const eventId = randomUUID();
  const revokedVersions: Record<string,string> = {};
  for (const userId of removedUserIds) {
    const updated = await tx.$queryRaw<Array<{ access_version: bigint }>>(
      Prisma.sql`UPDATE auth.users SET access_version=access_version+1, version=version+1 WHERE id=${userId}::uuid RETURNING access_version`,
    );
    if (!updated.length) throw new Error(`Cannot revoke missing auth user ${userId}`);
    revokedVersions[userId] = updated[0].access_version.toString();
    await tx.$executeRaw(Prisma.sql`INSERT INTO auth.access_version_outbox(id,user_id,access_version) VALUES(${randomUUID()}::uuid,${userId}::uuid,${updated[0].access_version})`);
  }
  await tx.companyChatOutbox.create({ data: {
    eventId, companyId, version: versionedCompany.chatProjectionVersion,
    removedUserIds,
    revokedVersions,
    payload: {
      eventId, aggregateId: companyId, version: versionedCompany.chatProjectionVersion,
      type: 'company.chat-identity.snapshot', occurredAt: new Date().toISOString(),
      payload: { companyId, version: versionedCompany.chatProjectionVersion,
        company: { name: company.name, avatarUrl: company.logoUrl ?? '' },
        members: memberSnapshot,
        removed_user_ids: removedUserIds,
        removed_versions: revokedVersions,
      },
    } as Prisma.InputJsonValue,
  } });
}

@Injectable()
export class CompanyChatIdentityService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(userIds: string[]): Promise<CompanyChatIdentityDto[]> {
    const memberships = await this.prisma.companyMember.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, company: { select: { id: true, name: true, logoUrl: true } } },
    });
    return memberships.map(member => ({ userId: member.userId, companyId: member.company.id, name: member.company.name, avatarUrl: member.company.logoUrl }));
  }


  async resolveAccess(userIds: string[], companyIds: string[]) {
    const users = userIds.length ? await this.prisma.companyMember.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, companyId: true },
    }) : [];
    const members = companyIds.length ? await this.prisma.companyMember.findMany({
      where: { companyId: { in: companyIds } },
      select: { userId: true, companyId: true },
    }) : [];
    const companies = companyIds.length ? await this.prisma.company.findMany({
      where: { id: { in: companyIds } },
      select: { id: true, name: true, logoUrl: true },
    }) : [];
    let names = new Map<string, string>();
    if (users.length && typeof this.prisma.$queryRaw === 'function') {
      const ids = users.map(user => user.userId);
      const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string | null }>>(Prisma.sql`SELECT id, recruiter_full_name AS name FROM auth.users WHERE id = ANY(${ids}::uuid[])`);
      names = new Map(rows.map(row => [row.id, row.name?.trim() || '']));
    }
    return { users: users.map(user => ({ ...user, ...(names.get(user.userId) ? { name: names.get(user.userId) } : {}) })), members, companies: companies.map(company => ({
      userId: company.id, companyId: company.id, name: company.name, avatarUrl: company.logoUrl,
    })) };
  }
}
