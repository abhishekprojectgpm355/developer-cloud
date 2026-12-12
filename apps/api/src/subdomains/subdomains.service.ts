import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED = new Set(['admin', 'api', 'auth', 'billing', 'console', 'docs', 'mail', 'status', 'support', 'www']);
const MAX_PER_WORKSPACE = 10;

function dnsName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().toLowerCase().replace(/\.$/, '');
  const labels = name.split('.');
  return name.length <= 253 && labels.length > 1 && labels.every((label) => LABEL.test(label)) &&
    /^[a-z]{2,63}$/.test(labels.at(-1)!) ? name : null;
}

function dnsSettings() {
  const isProd = process.env.NODE_ENV === 'production';
  const suffix =
    dnsName(process.env.SUBDOMAIN_DNS_SUFFIX) ??
    (!isProd ? dnsName(process.env.STATIC_HOSTING_BASE_DOMAIN || 'devcloud.test') : null);
  const zone = process.env.SUBDOMAIN_CLOUDFLARE_ZONE_ID?.trim();
  const token = process.env.SUBDOMAIN_CLOUDFLARE_TOKEN?.trim();
  const validZone = zone && /^[a-f0-9]{32}$/i.test(zone) ? zone : null;
  const provider: 'CLOUDFLARE' | 'LOCAL_COREDNS' | 'UNCONFIGURED' =
    suffix && validZone && token
      ? 'CLOUDFLARE'
      : suffix && !isProd
        ? 'LOCAL_COREDNS'
        : 'UNCONFIGURED';
  return { suffix, zone: validZone, token, provider };
}

type DnsRecord = { id: string; type: string; name: string; content: string; comment?: string | null; proxied?: boolean };

async function cloudflare<T>(zone: string, token: string, route: string, method = 'GET', body?: object): Promise<T> {
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/dns_records${route}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(4_000),
    });
    const result = await response.json() as { success: boolean; result: T };
    if (response.ok && result.success) return result.result;
  } catch {
    // Provider details and credentials are kept out of client responses.
  }
  throw new ServiceUnavailableException('DNS provider did not confirm the change. Retry to reconcile.');
}

@Injectable()
export class SubdomainsService {
  constructor(private readonly db: DatabaseService, private readonly authz: WorkspaceAuthzService) {}

  async list(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.db.getVerifiedClient();
    const { suffix, provider } = dnsSettings();
    return {
      suffix,
      dnsProvider: provider,
      dnsAvailable: provider !== 'UNCONFIGURED',
      limit: MAX_PER_WORKSPACE,
      subdomains: await prisma.managedSubdomain.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } }),
    };
  }

  async reserve(userId: string, workspaceId: string, rawLabel: unknown) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (membership.workspace.status !== 'ACTIVE') throw new ForbiddenException('Workspace is archived.');
    const { suffix } = dnsSettings();
    if (!suffix) throw new ServiceUnavailableException('The platform subdomain suffix is not configured.');
    const label = typeof rawLabel === 'string' ? rawLabel.trim().toLowerCase() : '';
    const hostname = `${label}.${suffix}`;
    if (!LABEL.test(label) || RESERVED.has(label) || hostname.length > 253) {
      throw new BadRequestException('Choose an available DNS label of 1 to 63 letters, digits, or hyphens.');
    }
    const prisma = await this.db.getVerifiedClient();
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;
        const existing = await tx.managedSubdomain.findUnique({ where: { hostname } });
        if (existing?.workspaceId === workspaceId) return existing;
        if (existing) throw new ConflictException('This subdomain is already reserved.');
        const count = await tx.managedSubdomain.count({ where: { workspaceId } });
        if (count >= MAX_PER_WORKSPACE) throw new ConflictException('Workspace subdomain limit reached.');
        return tx.managedSubdomain.create({ data: { workspaceId, hostname } });
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') throw new ConflictException('This subdomain is already reserved.');
      throw error;
    }
  }

  async configure(userId: string, workspaceId: string, id: string, rawTarget: unknown) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (membership.workspace.status !== 'ACTIVE') throw new ForbiddenException('Workspace is archived.');
    const { suffix, zone, token, provider } = dnsSettings();
    if (!suffix || provider === 'UNCONFIGURED') throw new ServiceUnavailableException('DNS publishing is not configured.');
    const target = rawTarget === null ? null : dnsName(rawTarget);
    if (rawTarget !== null && (!target || target === suffix || target.endsWith(`.${suffix}`))) {
      throw new BadRequestException('Enter a fully qualified destination hostname outside the managed subdomain zone.');
    }
    const prisma = await this.db.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM managed_subdomain WHERE id = ${id} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
      const subdomain = await tx.managedSubdomain.findFirst({ where: { id, workspaceId } });
      if (!subdomain) throw new NotFoundException('Subdomain not found.');
      if (!subdomain.hostname.endsWith(`.${suffix}`)) throw new ConflictException('This hostname belongs to a different DNS configuration.');

      if (provider === 'CLOUDFLARE' && zone && token) {
        const comment = `developer-cloud-subdomain:${id}`;
        const records = await cloudflare<DnsRecord[]>(zone, token, `?name.exact=${encodeURIComponent(subdomain.hostname)}`);
        const record = records.find((item) => item.type === 'CNAME' && item.name === subdomain.hostname && item.comment === comment);
        if (records.length !== (record ? 1 : 0)) throw new ConflictException('A DNS record outside this reservation already uses the hostname.');
        if (target === null) {
          if (record) await cloudflare(zone, token, `/${encodeURIComponent(record.id)}`, 'DELETE');
        } else if (!record || record.content !== target || record.proxied !== false) {
          const body = { type: 'CNAME', name: subdomain.hostname, content: target, comment, proxied: false, ttl: 300 };
          await cloudflare(zone, token, record ? `/${encodeURIComponent(record.id)}` : '', record ? 'PATCH' : 'POST', body);
        }
      }
      return tx.managedSubdomain.update({ where: { id }, data: { target } });
    }, { timeout: 12_000, isolationLevel: 'ReadCommitted' });
  }

  async configureVerification(userId: string, workspaceId: string, id: string, rawLabel: unknown, value: unknown) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (membership.workspace.status !== 'ACTIVE') throw new ForbiddenException('Workspace is archived.');
    const { suffix, zone, token, provider } = dnsSettings();
    if (!suffix || provider === 'UNCONFIGURED') throw new ServiceUnavailableException('DNS publishing is not configured.');
    const label = typeof rawLabel === 'string' ? rawLabel.trim().toLowerCase() : '';
    if (value !== null && (!/^_[a-z0-9][a-z0-9_-]{0,61}$/.test(label) || typeof value !== 'string' ||
      !/^[\x20-\x7e]{1,255}$/.test(value) || /["\\]/.test(value))) {
      throw new BadRequestException('Enter a verification label beginning with an underscore and its TXT value.');
    }
    const prisma = await this.db.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM managed_subdomain WHERE id = ${id} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
      const subdomain = await tx.managedSubdomain.findFirst({ where: { id, workspaceId } });
      if (!subdomain) throw new NotFoundException('Subdomain not found.');
      if (!subdomain.hostname.endsWith(`.${suffix}`)) throw new ConflictException('This hostname belongs to a different DNS configuration.');
      if (value !== null && subdomain.verificationLabel && subdomain.verificationLabel !== label) {
        throw new ConflictException('Remove the existing verification record before changing its label.');
      }
      const recordLabel = value === null ? subdomain.verificationLabel : label;
      if (!recordLabel) return subdomain;
      const name = `${recordLabel}.${subdomain.hostname}`;
      if (name.length > 253) throw new BadRequestException('Verification hostname is too long.');
      if (provider === 'CLOUDFLARE' && zone && token) {
        const comment = `developer-cloud-verification:${id}`;
        const records = await cloudflare<DnsRecord[]>(zone, token, `?type=TXT&name.exact=${encodeURIComponent(name)}`);
        const record = records.find((item) => item.type === 'TXT' && item.name === name && item.comment === comment);
        if (records.length !== (record ? 1 : 0)) throw new ConflictException('A DNS record outside this reservation already uses the verification label.');
        if (value === null) {
          if (record) await cloudflare(zone, token, `/${encodeURIComponent(record.id)}`, 'DELETE');
        } else {
          const body = { type: 'TXT', name, content: value, comment, ttl: 300 };
          await cloudflare(zone, token, record ? `/${encodeURIComponent(record.id)}` : '', record ? 'PATCH' : 'POST', body);
        }
      }
      return tx.managedSubdomain.update({ where: { id }, data: {
        verificationLabel: value === null ? null : label,
        verificationValue: typeof value === 'string' ? value : null,
      } });
    }, { timeout: 12_000, isolationLevel: 'ReadCommitted' });
  }

  async remove(userId: string, workspaceId: string, id: string) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (membership.workspace.status !== 'ACTIVE') throw new ForbiddenException('Workspace is archived.');
    const { zone, token, provider } = dnsSettings();
    const prisma = await this.db.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM managed_subdomain WHERE id = ${id} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
      const subdomain = await tx.managedSubdomain.findFirst({ where: { id, workspaceId } });
      if (!subdomain) throw new NotFoundException('Subdomain not found.');

      if (provider === 'CLOUDFLARE' && zone && token) {
        const cnameComment = `developer-cloud-subdomain:${id}`;
        const cnameRecords = await cloudflare<DnsRecord[]>(zone, token, `?name.exact=${encodeURIComponent(subdomain.hostname)}`);
        const cname = cnameRecords.find((item) => item.type === 'CNAME' && item.comment === cnameComment);
        if (cname) await cloudflare(zone, token, `/${encodeURIComponent(cname.id)}`, 'DELETE');

        if (subdomain.verificationLabel) {
          const txtName = `${subdomain.verificationLabel}.${subdomain.hostname}`;
          const txtComment = `developer-cloud-verification:${id}`;
          const txtRecords = await cloudflare<DnsRecord[]>(zone, token, `?type=TXT&name.exact=${encodeURIComponent(txtName)}`);
          const txt = txtRecords.find((item) => item.type === 'TXT' && item.comment === txtComment);
          if (txt) await cloudflare(zone, token, `/${encodeURIComponent(txt.id)}`, 'DELETE');
        }
      }

      await tx.managedSubdomain.delete({ where: { id } });
      return { deleted: true, id, hostname: subdomain.hostname };
    }, { timeout: 12_000, isolationLevel: 'ReadCommitted' });
  }
}
