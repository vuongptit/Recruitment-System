import { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { validateSync } from 'class-validator';
import { ChatInternalGuard } from '../common/auth/chat-internal.guard';
import { PrismaService } from '../prisma/prisma.service';
import { CompanyChatIdentityService } from './company-chat-identity.service';
import { CompanyChatAccessRequestDto, CompanyChatIdentityRequestDto } from './dto/chat-identity.dto';

const key = 'chat-to-company-test-key-0000000000000001';
const id = '1795c0de-7908-4ab5-9bed-4c4f1cf9c211';
const context = (provided: unknown, caller: unknown = 'chat-service') => ({ switchToHttp: () => ({ getRequest: () => ({ headers: { 'x-internal-api-key': provided, 'x-internal-service': caller } }) }) }) as unknown as ExecutionContext;
const guard = (configured: string | undefined = key) => new ChatInternalGuard({ get: (name: string) => name === 'INTERNAL_API_KEY_CHAT' ? configured : 'different-job-search-key-0000000000001' } as unknown as ConfigService);

describe('Company chat display identity', () => {
  it('returns employee names only for explicitly requested current members', async () => {
    const member = { userId: id, companyId: id };
    const findMany = jest.fn().mockResolvedValue([member]);
    const query = jest.fn().mockResolvedValue([{ id, name: 'Lan' }]);
    const service = new CompanyChatIdentityService({ companyMember: { findMany }, company: { findMany: jest.fn().mockResolvedValue([]) }, $queryRaw: query } as unknown as PrismaService);
    const result = await service.resolveAccess([id], []);
    expect(result.users).toEqual([{ ...member, name: 'Lan' }]);
    expect(result.members).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('requires the exact Chat service key and identity', () => {
    expect(guard().canActivate(context(key))).toBe(true);
    for (const [provided, caller] of [[undefined, 'chat-service'], [key + 'x', 'chat-service'], [[key], 'chat-service'], [key, 'job-search-service'], [key, undefined]]) {
      expect(() => guard().canActivate(context(provided, caller ?? null))).toThrow(expect.objectContaining({ code: 'INVALID_INTERNAL_API_KEY' }));
    }
    expect(() => guard('replace-with-a-distinct-chat-key-00000001').canActivate(context(key))).toThrow(expect.objectContaining({ code: 'INTERNAL_API_KEY_NOT_CONFIGURED' }));
  });

  it('bounds requests and rejects duplicate/invalid IDs', () => {
    for (const userIds of [[], [id, id], ['invalid'], Array.from({ length: 101 }, () => id)]) {
      expect(validateSync(Object.assign(new CompanyChatIdentityRequestDto(), { userIds })).length).toBeGreaterThan(0);
    }
    expect(validateSync(Object.assign(new CompanyChatIdentityRequestDto(), { userIds: [id] }))).toHaveLength(0);
  });

  it('projects only current company identification, without member/private company data', async () => {
    const findMany = jest.fn().mockResolvedValue([{ userId: id, role: 'OWNER', company: { id, name: 'Demo Company', logoUrl: 'https://example.test/logo.png', taxCode: 'private' } }]);
    const service = new CompanyChatIdentityService({ companyMember: { findMany } } as unknown as PrismaService);
    expect(await service.resolve([id])).toEqual([{ userId: id, companyId: id, name: 'Demo Company', avatarUrl: 'https://example.test/logo.png' }]);
    expect(findMany.mock.calls[0][0].where).toEqual({ userId: { in: [id] } });
  });

  it('returns current company members for chat access and rejects oversized access requests', async () => {
    expect(validateSync(Object.assign(new CompanyChatAccessRequestDto(), { userIds: [id], companyIds: [id] }))).toHaveLength(0);
    expect(validateSync(Object.assign(new CompanyChatAccessRequestDto(), { userIds: [id, id], companyIds: [] })).length).toBeGreaterThan(0);
    const member = { userId: id, companyId: id };
    const findMany = jest.fn().mockResolvedValue([member]);
    const companyFindMany = jest.fn().mockResolvedValue([{ id, name: 'Demo Company', logoUrl: null }]);
    const service = new CompanyChatIdentityService({ companyMember: { findMany }, company: { findMany: companyFindMany } } as unknown as PrismaService);
    expect(await service.resolveAccess([id], [id])).toEqual({
      users: [member], members: [member], companies: [{ userId: id, companyId: id, name: 'Demo Company', avatarUrl: null }],
    });
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(companyFindMany).toHaveBeenCalledWith({ where: { id: { in: [id] } }, select: { id: true, name: true, logoUrl: true } });
  });
});
