import { Controller, Get, Header, Headers, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';

@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly valkeyService: ValkeyService,
  ) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async getPrometheusMetrics(@Headers('authorization') authHeader?: string): Promise<string> {
    const requiredToken = process.env.METRICS_BEARER_TOKEN?.trim();
    if (requiredToken) {
      const provided = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const a = Buffer.from(provided, 'utf8');
      const b = Buffer.from(requiredToken, 'utf8');
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        throw new UnauthorizedException('Metrics endpoint requires bearer token.');
      }
    }

    let dbUp = 0;
    let valkeyUp = 0;
    const lines: string[] = [];

    try {
      await this.valkeyService.ping();
      valkeyUp = 1;
    } catch {
      valkeyUp = 0;
    }

    try {
      const prisma = await this.databaseService.getVerifiedClient();
      await prisma.$queryRaw`SELECT 1`;
      dbUp = 1;

      const [resGroups, failedOps, buildGroups, lastMeter, waitingJobs, failedJobs, lastBackup, failedBackups, webhookFailures, openAlerts] = await Promise.all([
        prisma.resource.groupBy({ by: ['type', 'status'], _count: { _all: true } }),
        prisma.resourceOperation.count({ where: { status: 'FAILED' } }),
        prisma.containerBuild.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.meteringRunRecord.findFirst({
          where: { status: { in: ['SUCCEEDED', 'PARTIAL'] } },
          orderBy: { completedAt: 'desc' },
        }),
        prisma.queueJob.count({ where: { status: 'WAITING' } }),
        prisma.queueJob.count({ where: { status: 'FAILED' } }),
        prisma.platformBackupExecution.findFirst({
          where: { restoreEligible: true, status: { in: ['SUCCEEDED', 'VERIFIED'] } },
          orderBy: { completedAt: 'desc' },
        }),
        prisma.platformBackupExecution.count({ where: { status: 'FAILED' } }),
        prisma.paymentWebhookEvent.count({ where: { status: 'FAILED' } }),
        prisma.platformOperationalAlert.count({ where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } } }),
      ]);

      lines.push('# HELP devcloud_resources_total Total resources by type and status');
      lines.push('# TYPE devcloud_resources_total gauge');
      for (const g of resGroups) {
        lines.push(`devcloud_resources_total{type="${g.type}",status="${g.status}"} ${g._count._all}`);
      }

      lines.push('# HELP devcloud_operations_failed_total Total failed provisioning operations');
      lines.push('# TYPE devcloud_operations_failed_total gauge');
      lines.push(`devcloud_operations_failed_total ${failedOps}`);

      lines.push('# HELP devcloud_builds_total Total container builds by status');
      lines.push('# TYPE devcloud_builds_total gauge');
      for (const b of buildGroups) {
        lines.push(`devcloud_builds_total{status="${b.status}"} ${b._count._all}`);
      }

      const lastTs = lastMeter?.completedAt ? Math.floor(lastMeter.completedAt.getTime() / 1000) : 0;
      lines.push('# HELP devcloud_metering_last_run_timestamp_seconds Unix timestamp of last completed metering run');
      lines.push('# TYPE devcloud_metering_last_run_timestamp_seconds gauge');
      lines.push(`devcloud_metering_last_run_timestamp_seconds ${lastTs}`);

      const backupAgeSec = lastBackup?.completedAt
        ? Math.max(0, Math.floor((Date.now() - lastBackup.completedAt.getTime()) / 1000))
        : -1;
      lines.push('# HELP devcloud_queue_waiting_jobs Total waiting queue jobs');
      lines.push('# TYPE devcloud_queue_waiting_jobs gauge');
      lines.push(`devcloud_queue_waiting_jobs ${waitingJobs}`);
      lines.push('# HELP devcloud_queue_failed_jobs Total failed queue jobs');
      lines.push('# TYPE devcloud_queue_failed_jobs gauge');
      lines.push(`devcloud_queue_failed_jobs ${failedJobs}`);
      lines.push('# HELP devcloud_backup_latest_age_seconds Age in seconds of latest verified platform backup (-1 if none)');
      lines.push('# TYPE devcloud_backup_latest_age_seconds gauge');
      lines.push(`devcloud_backup_latest_age_seconds ${backupAgeSec}`);
      lines.push('# HELP devcloud_backup_failures_total Total failed platform backup executions');
      lines.push('# TYPE devcloud_backup_failures_total gauge');
      lines.push(`devcloud_backup_failures_total ${failedBackups}`);
      lines.push('# HELP devcloud_billing_webhook_failures_total Total failed payment webhook events');
      lines.push('# TYPE devcloud_billing_webhook_failures_total gauge');
      lines.push(`devcloud_billing_webhook_failures_total ${webhookFailures}`);
      lines.push('# HELP devcloud_operational_alerts_active Active open/acknowledged platform operational alerts');
      lines.push('# TYPE devcloud_operational_alerts_active gauge');
      lines.push(`devcloud_operational_alerts_active ${openAlerts}`);
    } catch {
      dbUp = 0;
    }

    const mem = process.memoryUsage();
    return [
      '# HELP devcloud_db_up Platform PostgreSQL connectivity (1=up, 0=down)',
      '# TYPE devcloud_db_up gauge',
      `devcloud_db_up ${dbUp}`,
      '# HELP devcloud_valkey_up Valkey connectivity (1=up, 0=down)',
      '# TYPE devcloud_valkey_up gauge',
      `devcloud_valkey_up ${valkeyUp}`,
      '# HELP devcloud_process_resident_memory_bytes API process RSS in bytes',
      '# TYPE devcloud_process_resident_memory_bytes gauge',
      `devcloud_process_resident_memory_bytes ${mem.rss}`,
      ...lines,
      '',
    ].join('\n');
  }
}
