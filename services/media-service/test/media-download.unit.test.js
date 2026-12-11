'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSync } = require('class-validator');
const { MediaService } = require('../dist/media/media.service');
const { InternalDownloadUrlDto } = require('../dist/media/dto/media-input.dto');

const file = {
  id: '10000000-0000-4000-8000-000000000001',
  ownerId: '20000000-0000-4000-8000-000000000002',
  ownerType: 'USER', mediaType: 'CHAT_ATTACHMENT', status: 'ACTIVE',
  canonicalUrl: 'https://res.cloudinary.com/fixture/raw/authenticated/file.pdf',
  originalFilename: 'file.pdf', publicId: 'chat/file.pdf',
  storageResourceType: 'RAW', storageDeliveryType: 'AUTHENTICATED', expectedFormat: 'pdf',
};
const expected = { fileId: file.id, expectedOwnerId: file.ownerId, expectedOwnerType: 'USER', expectedType: 'CHAT_ATTACHMENT' };
function fixture() {
  const calls = [];
  const service = new MediaService(
    { fileMeta: { findUnique: async () => file } },
    { createDownloadUrl: (...args) => { calls.push(args); return 'https://api.cloudinary.com/signed'; } },
    () => new Date('2026-12-11T00:00:00Z'),
  );
  return { service, calls };
}

test('chat URL metadata requests inline delivery only when explicitly enabled', async () => {
  for (const inline of [undefined, false, true]) {
    const { service, calls } = fixture();
    const result = await service.createInternalDownloadUrl({ service: 'chat-service' }, { ...expected, inline });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][4], inline !== true);
    assert.equal(calls[0][0].publicId, file.publicId);
    assert.equal(result.url, 'https://api.cloudinary.com/signed');
    assert.equal(result.expiresAt, calls[0][2].toISOString());
    assert.ok(calls[0][2] > new Date('2026-12-11T00:00:00Z'));
  }
});

test('inline requests retain consumer and owner checks before signing', async () => {
  const { service, calls } = fixture();
  await assert.rejects(service.createInternalDownloadUrl({ service: 'application-service' }, { ...expected, inline: true }));
  await assert.rejects(service.createInternalDownloadUrl({ service: 'chat-service' }, { ...expected, expectedOwnerId: 'another-user', inline: true }));
  assert.equal(calls.length, 0);
});

test('public download URLs keep attachment delivery', async () => {
  const { service, calls } = fixture();
  await service.createPublicDownloadUrl({ id: file.ownerId }, file.id);
  assert.equal(calls[0][4], true);
});

test('internal URL DTO accepts boolean inline flags and rejects string flags', () => {
  for (const inline of [undefined, false, true]) {
    assert.deepEqual(validateSync(Object.assign(new InternalDownloadUrlDto(), expected, { inline })), []);
  }
  assert.ok(validateSync(Object.assign(new InternalDownloadUrlDto(), expected, { inline: 'true' })).some(error => error.property === 'inline'));
});
