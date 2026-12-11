import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import type { PlatformAdminRoleType } from '../admin/platform-admin.guard';

const ALLOWED_CATEGORIES = new Set([
  'GENERAL',
  'DATABASES',
  'STORAGE',
  'AUTHENTICATION',
  'HOSTING',
  'WORKERS_QUEUES',
  'BILLING',
  'SECURITY',
]);

@Injectable()
export class SupportService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly workspaceAuthz: WorkspaceAuthzService,
    private readonly valkeyService: ValkeyService,
  ) {}

  async listWorkspaceTickets(workspaceId: string, userId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
      'VIEWER',
    ]);
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.supportTicket.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async getWorkspaceTicket(workspaceId: string, userId: string, ticketId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
      'VIEWER',
    ]);
    const prisma = await this.databaseService.getVerifiedClient();
    const ticket = await prisma.supportTicket.findFirst({
      where: { id: ticketId, workspaceId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!ticket) throw new NotFoundException('Support ticket not found.');
    return ticket;
  }

  async createTicket(
    workspaceId: string,
    userId: string,
    input: {
      category: string;
      subject: string;
      description: string;
      relatedResourceId?: string;
    },
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
    ]);

    const rlKey = `support:rl:${userId}`;
    const count = Number((await this.valkeyService.get(rlKey).catch(() => null)) ?? '0');
    if (count >= 10) {
      throw new HttpException(
        'Support ticket rate limit exceeded. Please wait before submitting another request.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const category = (input.category?.trim() || 'GENERAL').toUpperCase();
    if (!ALLOWED_CATEGORIES.has(category)) {
      throw new BadRequestException('Invalid support ticket category.');
    }
    const subject = input.subject?.trim() ?? '';
    const description = input.description?.trim() ?? '';
    if (subject.length < 5 || subject.length > 140) {
      throw new BadRequestException('Subject must be between 5 and 140 characters.');
    }
    if (description.length < 10 || description.length > 4000) {
      throw new BadRequestException('Description must be between 10 and 4000 characters.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    let relatedResourceId: string | null = null;
    if (input.relatedResourceId?.trim()) {
      const res = await prisma.resource.findFirst({
        where: { id: input.relatedResourceId.trim(), workspaceId },
        select: { id: true },
      });
      if (!res) {
        throw new BadRequestException('Related resource was not found in this workspace.');
      }
      relatedResourceId = res.id;
    }

    const ticketNumber = `SUP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const created = await prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.create({
        data: {
          ticketNumber,
          workspaceId,
          createdByUserId: userId,
          category,
          subject,
          description,
          relatedResourceId,
          status: 'OPEN',
        },
      });
      await tx.supportTicketMessage.create({
        data: {
          ticketId: ticket.id,
          authorUserId: userId,
          authorRole: 'CUSTOMER',
          body: description,
        },
      });
      return tx.supportTicket.findUnique({
        where: { id: ticket.id },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
    });

    await this.valkeyService.set(rlKey, String(count + 1), 3600).catch(() => {});
    return created;
  }

  async addCustomerReply(
    workspaceId: string,
    userId: string,
    ticketId: string,
    bodyText: string,
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
    ]);
    const body = bodyText?.trim() ?? '';
    if (body.length < 2 || body.length > 4000) {
      throw new BadRequestException('Reply must be between 2 and 4000 characters.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const ticket = await prisma.supportTicket.findFirst({
      where: { id: ticketId, workspaceId },
    });
    if (!ticket) throw new NotFoundException('Support ticket not found.');

    return prisma.$transaction(async (tx) => {
      await tx.supportTicketMessage.create({
        data: {
          ticketId,
          authorUserId: userId,
          authorRole: 'CUSTOMER',
          body,
        },
      });
      return tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: ticket.status === 'RESOLVED' ? 'OPEN' : ticket.status },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
    });
  }

  async listAllTicketsAdmin() {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.supportTicket.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
      include: {
        workspace: { select: { id: true, name: true, slug: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async adminReplyAndUpdateStatus(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    ticketId: string,
    input: { body: string; status?: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' },
  ) {
    const body = input.body?.trim() ?? '';
    if (body.length < 2 || body.length > 4000) {
      throw new BadRequestException('Reply must be between 2 and 4000 characters.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Support ticket not found.');

    const nextStatus = input.status ?? 'IN_PROGRESS';
    return prisma.$transaction(async (tx) => {
      await tx.supportTicketMessage.create({
        data: {
          ticketId,
          authorUserId: actorUserId,
          authorRole: 'ADMIN',
          body,
        },
      });
      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: nextStatus,
          resolvedAt: nextStatus === 'RESOLVED' || nextStatus === 'CLOSED' ? new Date() : null,
        },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.support.reply',
          targetType: 'support_ticket',
          targetId: ticketId,
          reason: `Support ticket ${ticket.ticketNumber} updated to ${nextStatus}`,
          correlationId: randomUUID(),
          outcome: 'SUCCEEDED',
          metadata: { ticketNumber: ticket.ticketNumber, nextStatus },
        },
      });
      return updated;
    });
  }
}
