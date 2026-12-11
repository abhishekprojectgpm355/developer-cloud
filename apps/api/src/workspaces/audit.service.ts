import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from './workspace-authz.service';

export interface AuditRecordInput {
  readonly workspaceId: string;
  readonly actorUserId: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly metadata?: Record<string, string | number | boolean | null>;
}

type PrismaLike = {
  auditEvent: {
    create: (args: { data: never }) => Promise<unknown>;
  };
};

@Injectable()
export class AuditService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
  ) {}

  async record(txOrPrisma: PrismaLike, input: AuditRecordInput): Promise<void> {
    await txOrPrisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: input.actorUserId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        ...(input.metadata ? { metadata: input.metadata } : {}),
      } as never,
    });
  }

  async listAuditEvents(userId: string, workspaceId: string, limit = 50, offset = 0) {
    await this.authz.requireMembership(userId, workspaceId);
    const boundedLimit = Math.min(Math.max(1, limit), 100);
    const boundedOffset = Math.max(0, offset);

    const prisma = await this.databaseService.getVerifiedClient();
    const [items, total] = await Promise.all([
      prisma.auditEvent.findMany({
        where: { workspaceId },
        include: {
          actor: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: boundedLimit,
        skip: boundedOffset,
      }),
      prisma.auditEvent.count({ where: { workspaceId } }),
    ]);

    const hiddenMetadataKeys = new Set([
      'provider',
      'backend',
      'runnerType',
      'storagePath',
      'realmName',
      'keycloakClientUuid',
    ]);
    const sanitizedItems = items.map((item) => {
      if (!item.metadata || typeof item.metadata !== 'object' || Array.isArray(item.metadata)) {
        return item;
      }
      const filtered = Object.fromEntries(
        Object.entries(item.metadata as Record<string, unknown>).filter(([k]) => !hiddenMetadataKeys.has(k)),
      );
      return {
        ...item,
        metadata: Object.keys(filtered).length > 0 ? filtered : null,
      };
    });

    return { items: sanitizedItems, total, limit: boundedLimit, offset: boundedOffset };
  }
}
