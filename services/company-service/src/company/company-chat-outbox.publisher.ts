import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { Kafka, Producer } from 'kafkajs';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { enqueueCompanyChatSnapshot } from './company-chat-identity.service';

@Injectable()
export class CompanyChatOutboxPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CompanyChatOutboxPublisher.name);
  private producer?: Producer;
  private stopping = false;
  private bootstrapPublished = false;
  private lastFingerprintPollAt = 0;
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const brokers = (this.config.get<string>('KAFKA_BROKERS') ?? 'kafka:9092').split(',').map(v => v.trim()).filter(Boolean);
    if (!brokers.length) throw new Error('KAFKA_BROKERS must contain at least one broker');
    const kafka = new Kafka({ clientId: 'company-service', brokers });
    const admin = kafka.admin();
    await admin.connect();
    try {
      const topic = 'company.chat-identity.v1';
      const existing = await admin.listTopics();
      if (!existing.includes(topic)) {
        const replicationFactor = Number(this.config.get<string>('KAFKA_REPLICATION_FACTOR') ?? '1');
        if (!Number.isInteger(replicationFactor) || replicationFactor < 1) throw new Error('KAFKA_REPLICATION_FACTOR must be a positive integer');
        await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor }], waitForLeaders: true });
      }
      const metadata = await admin.fetchTopicMetadata({ topics: [topic] });
      if (metadata.topics[0]?.partitions.length !== 1) throw new Error(`${topic} must have exactly one partition to preserve snapshot/bootstrap order`);
    } finally { await admin.disconnect(); }
    this.producer = kafka.producer();
    await this.producer.connect();
    void this.run();
  }

  async onModuleDestroy(): Promise<void> { this.stopping = true; await this.producer?.disconnect(); }

  private async run(): Promise<void> {
    while (!this.stopping) {
      try {
        const worked = await this.prisma.$transaction(async tx => {
          // Serialize all publisher replicas through Kafka acknowledgement and DB marking.
          await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended('company-chat-outbox-publisher',0))::text AS lock`);
          const missing = await tx.company.findMany({ where: { chatProjectionVersion: 0 }, select: { id: true }, take: 50 });
          for (const company of missing) await enqueueCompanyChatSnapshot(tx, company.id);

          if (Date.now() - this.lastFingerprintPollAt >= 30_000) {
            const cursor = await tx.companyChatRefreshCursor.findUnique({ where: { id: true } });
            const page = await tx.company.findMany({
              where: cursor?.lastCompanyId ? { id: { gt: cursor.lastCompanyId } } : {},
              select: { id: true }, orderBy: { id: 'asc' }, take: 100,
            });
            if (page.length) {
              for (const company of page) await enqueueCompanyChatSnapshot(tx, company.id);
              await tx.companyChatRefreshCursor.upsert({ where: { id: true }, create: { id: true, lastCompanyId: page[page.length - 1].id }, update: { lastCompanyId: page[page.length - 1].id } });
            } else if (cursor?.lastCompanyId) {
              await tx.companyChatRefreshCursor.update({ where: { id: true }, data: { lastCompanyId: null } });
            }
            this.lastFingerprintPollAt = Date.now();
          }

          const batch = await tx.companyChatOutbox.findMany({ where: { publishedAt: null, nextAttemptAt: { lte: new Date() } }, orderBy: [{ createdAt: 'asc' }, { eventId: 'asc' }], take: 50 });
          if (batch.length) {
            for (const row of batch) {
              await this.producer!.send({ topic: 'company.chat-identity.v1', messages: [{ key: 'company-chat-projection-v1', value: JSON.stringify(row.payload), headers: { event_id: row.eventId, version: String(row.version), removed_user_ids: JSON.stringify(row.removedUserIds) } }] });
              await tx.companyChatOutbox.update({ where: { eventId: row.eventId }, data: { publishedAt: new Date() } });
            }
            return true;
          }

          const missingCount = await tx.company.count({ where: { chatProjectionVersion: 0 } });
          const pendingCount = await tx.companyChatOutbox.count({ where: { publishedAt: null } });
          if (!this.bootstrapPublished && missingCount === 0 && pendingCount === 0) {
            const watermark = await tx.company.aggregate({ _max: { chatProjectionVersion: true } });
            const event = { eventId: randomUUID(), type: 'company.chat-identity.bootstrap-complete', watermark: String(watermark._max.chatProjectionVersion ?? 0), occurredAt: new Date().toISOString() };
            await this.producer!.send({ topic: 'company.chat-identity.v1', messages: [{ key: 'company-chat-projection-v1', value: JSON.stringify(event) }] });
            this.bootstrapPublished = true;
            return true;
          }
          return false;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 30000 });
        if (!worked) await new Promise(resolve => setTimeout(resolve, 500));
      } catch (error) {
        this.logger.error('Company chat projection outbox delivery failed', error instanceof Error ? error.stack : String(error));
        await this.prisma.companyChatOutbox.updateMany({ where: { publishedAt: null }, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + 1000) } }).catch(() => undefined);
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
}
