import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { enqueueCompanyChatSnapshot } from './company-chat-identity.service';

const COMPANY='90eec7f1-fb6e-49d0-89ff-7d65d2438ff7';
const STAFF='35ed14a5-b031-4789-bec5-a80a1c19d60b';

function transaction(existingFingerprint: string | null = null) {
  const tx: any = {
    company: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: COMPANY, name: 'Acme', logoUrl: null }),
      update: jest.fn().mockResolvedValue({ chatProjectionVersion: 8 }),
    },
    companyMember: { findMany: jest.fn().mockResolvedValue([{ userId: STAFF, role: 'MEMBER' }]) },
    $queryRaw: jest.fn().mockImplementation((query: Prisma.Sql) => query.sql.startsWith('SELECT id')
      ? [{ id: STAFF, name: 'Staff Name' }]
      : [{ access_version: 9n }]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    companyChatSnapshotFingerprint: {
      findUnique: jest.fn().mockResolvedValue(existingFingerprint ? { companyId: COMPANY, fingerprint: existingFingerprint } : null),
      upsert: jest.fn(),
    },
    companyChatOutbox: { create: jest.fn() },
  };
  return tx as Prisma.TransactionClient;
}

describe('company chat snapshot outbox', () => {
  it('does not emit a new version when the durable identity fingerprint is unchanged', async () => {
    const fingerprint = createHash('sha256').update(JSON.stringify({
      company: { name: 'Acme', avatarUrl: '' },
      members: [{ userId: STAFF, role: 'MEMBER', name: 'Staff Name' }],
    })).digest('hex');
    const tx = transaction(fingerprint) as any;
    await enqueueCompanyChatSnapshot(tx, COMPANY);
    expect(tx.company.update).not.toHaveBeenCalled();
    expect(tx.companyChatOutbox.create).not.toHaveBeenCalled();
  });

  it('stores the exact durable auth version with removal snapshots', async () => {
    const tx = transaction() as any;
    await enqueueCompanyChatSnapshot(tx, COMPANY, [STAFF]);
    const record = tx.companyChatOutbox.create.mock.calls[0][0].data;
    expect(record.revokedVersions).toEqual({ [STAFF]: '9' });
    expect(record.payload.payload.removed_versions).toEqual({ [STAFF]: '9' });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
