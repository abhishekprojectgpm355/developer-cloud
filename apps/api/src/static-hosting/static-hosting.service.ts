import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  DEFAULT_STATIC_HOSTING_CONFIG,
  MAX_COMPRESSED_ARCHIVE_BYTES,
  ProvisioningError,
  StaticHostingProviderAdapter,
  buildPreviewHostname,
  computeDirectoryFileManifest,
  deriveSitePaths,
  extractAndValidateStaticZip,
  loadStaticHostingConfigFromEnv,
  triggerCaddyReload,
  validateCustomDomainHostname,
  validateStaticHostingConfig,
  validateSubdomainLabel,
  getLocalStaticHostname,
  getStaticSiteLiveUrls,
} from '@cloud/provisioning';
import { createHash, randomBytes } from 'crypto';
import { promises as dnsPromises } from 'dns';
import { createWriteStream } from 'fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'fs/promises';
import { join } from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

export const WORKSPACE_MAX_RETAINED_BYTES = 450 * 1024 * 1024; // 450 MiB

@Injectable()
export class StaticHostingService implements OnModuleInit {
  private readonly adapter = new StaticHostingProviderAdapter();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  async onModuleInit() {
    await this.regenerateAllBackendRoutes().catch(() => undefined);
  }

  async regenerateAllBackendRoutes(): Promise<number> {
    const prisma = await this.databaseService.getVerifiedClient();
    const sites = await prisma.staticSite.findMany({
      include: { resource: { select: { id: true, status: true, isSimulation: true } } },
    });
    const cfg = loadStaticHostingConfigFromEnv();
    const overridesDir = join(cfg.rootDir, 'caddy-config', 'sites', 'overrides');
    const traefikHttpPort = Number(process.env.CONTAINER_HOSTING_HTTP_PORT || '8090');
    let count = 0;
    for (const s of sites) {
      if (s.resource.status !== 'READY' || s.resource.isSimulation) continue;
      const rawCfg = (s.configJson && typeof s.configJson === 'object' ? s.configJson : {}) as Record<string, unknown>;
      const routes = rawCfg.backendRoutes as { targetHostname?: unknown; pathPrefixes?: unknown } | undefined;
      if (!routes || typeof routes.targetHostname !== 'string' || !Array.isArray(routes.pathPrefixes) || routes.pathPrefixes.length === 0) {
        continue;
      }
      await mkdir(overridesDir, { recursive: true });
      const safeId = s.resource.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const overrideFile = join(overridesDir, `${safeId}.routes.caddy`);
      const snippet = [
        `@site_backend path ${routes.pathPrefixes.map(String).join(' ')}`,
        `handle @site_backend {`,
        `  reverse_proxy host.docker.internal:${traefikHttpPort} {`,
        `    header_up Host ${routes.targetHostname}`,
        `  }`,
        `}`,
        '',
      ].join('\n');
      await writeFile(overrideFile, snippet, 'utf8');
      count += 1;
    }
    if (count > 0) {
      await triggerCaddyReload(join(cfg.rootDir, 'caddy-config', 'reload.seq')).catch(() => undefined);
    }
    return count;
  }

  private async resolveAuthorizedSite(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const site = await prisma.staticSite.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrResourceId }, { resourceId: idOrResourceId }],
      },
      include: {
        domains: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        deployments: { orderBy: { versionNumber: 'desc' }, take: 20 },
        resource: {
          include: {
            environment: {
              select: {
                id: true,
                name: true,
                slug: true,
                project: { select: { id: true, name: true, slug: true } },
              },
            },
            operations: { orderBy: { createdAt: 'desc' }, take: 15 },
          },
        },
      },
    });

    if (site) {
      return { site, resource: site.resource };
    }

    const resource = await prisma.resource.findFirst({
      where: { workspaceId, id: idOrResourceId, type: 'STATIC_SITE' },
      include: {
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
        operations: { orderBy: { createdAt: 'desc' }, take: 15 },
      },
    });

    if (!resource) {
      throw new NotFoundException('Static website not found');
    }

    return { site: null, resource };
  }

  private serializeSite(
    resource: {
      id: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      name: string;
      slug: string;
      provider: string;
      isSimulation: boolean;
      status: string;
      errorCode: string | null;
      errorMessage: string | null;
      createdAt: Date;
      updatedAt: Date;
      environment?: unknown;
      operations?: unknown[];
    },
    site: {
      id: string;
      subdomainLabel: string;
      defaultHostname: string;
      spaMode: boolean;
      configJson?: unknown;
      activeDeploymentId: string | null;
      retainedBytes: bigint;
      maxRetainedDeployments: number;
      domains?: Array<{
        id: string;
        hostname: string;
        isPrimary: boolean;
        isCustom: boolean;
        status: string;
        verificationTxtName: string | null;
        verificationTxtValue: string | null;
        verifiedAt: Date | null;
      }>;
      deployments?: Array<{
        id: string;
        versionNumber: number;
        status: string;
        compressedBytes: bigint;
        extractedBytes: bigint;
        fileCount: number;
        artifactSha256: string | null;
        errorCode: string | null;
        errorMessage: string | null;
        previewEnabled?: boolean;
        previewHostname?: string | null;
        previewExpiresAt?: Date | null;
        publishedAt: Date | null;
        createdAt: Date;
      }>;
    } | null,
  ) {
    const cfg = loadStaticHostingConfigFromEnv();
    return {
      id: site?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      projectId: resource.projectId,
      environmentId: resource.environmentId,
      name: resource.name,
      slug: resource.slug,
      provider: resource.provider,
      isSimulation: resource.isSimulation,
      status: resource.status,
      subdomainLabel: site?.subdomainLabel ?? resource.slug,
      defaultHostname: site?.defaultHostname ?? `${resource.slug}.${cfg.baseDomain}`,
      spaMode: site?.spaMode ?? true,
      config: site ? validateStaticHostingConfig(site.configJson) : DEFAULT_STATIC_HOSTING_CONFIG,
      activeDeploymentId: site?.activeDeploymentId ?? null,
      retainedBytes: site ? Number(site.retainedBytes) : 0,
      maxRetainedDeployments: site?.maxRetainedDeployments ?? 3,
      domains: site?.domains ?? [],
      deployments: (site?.deployments ?? []).map((d) => ({
        ...d,
        compressedBytes: Number(d.compressedBytes),
        extractedBytes: Number(d.extractedBytes),
        previewUrl:
          d.previewEnabled && d.previewHostname
            ? `http://${getLocalStaticHostname(d.previewHostname, cfg.baseDomain) ?? d.previewHostname}:${cfg.httpPort}/`
            : null,
      })),
      hostingEndpoints: {
        baseDomain: cfg.baseDomain,
        httpPort: cfg.httpPort,
        httpsPort: cfg.httpsPort,
        dnsPort: cfg.dnsPort,
        ...getStaticSiteLiveUrls(site, resource, cfg),
        httpsMode: 'LOCAL_INTERNAL_CA',
        httpsNotice:
          'Local HTTPS uses an internal self-signed certificate (browsers warn unless explicitly trusted).',
      },
      environment: resource.environment ?? null,
      operations: resource.operations ?? [],
      errorCode: resource.errorCode,
      errorMessage: resource.errorMessage,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt,
    };
  }

  async listSites(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: { workspaceId, type: 'STATIC_SITE', status: { not: 'DELETED' } },
      include: {
        staticSite: {
          include: {
            domains: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
            deployments: { orderBy: { versionNumber: 'desc' }, take: 5 },
          },
        },
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return resources.map((r) => this.serializeSite(r, r.staticSite));
  }

  async createSite(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      subdomain?: unknown;
      provider?: unknown;
    },
    idempotencyKey?: string,
  ) {
    if (typeof body.projectId !== 'string' || !body.projectId.trim()) {
      throw new BadRequestException('projectId is required');
    }
    if (typeof body.environmentId !== 'string' || !body.environmentId.trim()) {
      throw new BadRequestException('environmentId is required');
    }

    const rawSubdomain =
      typeof body.subdomain === 'string' && body.subdomain.trim()
        ? body.subdomain
        : typeof body.name === 'string'
          ? body.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
          : '';

    let label: string;
    try {
      label = validateSubdomainLabel(rawSubdomain);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid subdomain');
    }

    const cfg = loadStaticHostingConfigFromEnv();
    const hostname = `${label}.${cfg.baseDomain}`;
    const prisma = await this.databaseService.getVerifiedClient();
    const existingDomain = await prisma.siteDomain.findUnique({ where: { hostname } });
    if (existingDomain) {
      throw new ConflictException(`Subdomain "${hostname}" is already claimed`);
    }

    const provider =
      typeof body.provider === 'string' && body.provider.trim()
        ? body.provider.trim().toUpperCase()
        : 'STATIC_HOSTING';

    return this.resourcesService.createResource(
      userId,
      workspaceId,
      body.projectId.trim(),
      body.environmentId.trim(),
      {
        name: body.name,
        slug: label,
        type: 'STATIC_SITE',
        provider,
        spec: {},
      },
      idempotencyKey,
    );
  }

  async getSite(userId: string, workspaceId: string, siteId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    return this.serializeSite(resource, site);
  }

  private async syncSiteCaddyRouting(
    siteId: string,
    resourceId: string,
    activeDeploymentIdOverride?: string,
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const site = await prisma.staticSite.findUnique({
      where: { id: siteId },
      include: {
        domains: true,
        deployments: {
          where: {
            previewEnabled: true,
            previewHostname: { not: null },
            status: { in: ['READY', 'SUPERSEDED'] },
          },
        },
      },
    });
    if (!site) return;

    const now = new Date();
    const activeHosts = site.domains
      .filter((d) => d.status === 'ACTIVE')
      .map((d) => d.hostname);
    const previewBindings = site.deployments
      .filter((d) => d.previewHostname && (!d.previewExpiresAt || d.previewExpiresAt > now))
      .map((d) => ({
        hostname: d.previewHostname!,
        deploymentId: d.id,
      }));

    await this.adapter.switchActiveDeployment({
      resourceId,
      deploymentId: activeDeploymentIdOverride ?? site.activeDeploymentId,
      hostnames: activeHosts.length > 0 ? activeHosts : [site.defaultHostname],
      spaMode: site.spaMode,
      previewBindings,
      config: validateStaticHostingConfig(site.configJson),
    });
  }

  async updateSiteSettings(
    userId: string,
    workspaceId: string,
    siteId: string,
    body: { spaMode?: unknown; config?: unknown },
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Static site is not ready (${resource.status})`);
    }
    if (body.spaMode !== undefined && typeof body.spaMode !== 'boolean') {
      throw new BadRequestException('spaMode must be a boolean');
    }

    const nextSpaMode = typeof body.spaMode === 'boolean' ? body.spaMode : site.spaMode;
    let nextConfig = validateStaticHostingConfig(site.configJson);
    if (body.config !== undefined) {
      try {
        nextConfig = validateStaticHostingConfig(body.config);
      } catch (err) {
        if (err instanceof ProvisioningError) {
          throw new BadRequestException(err.message);
        }
        throw err;
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.staticSite.update({
      where: { id: site.id },
      data: {
        spaMode: nextSpaMode,
        configJson: nextConfig as unknown as object,
      },
    });

    await this.syncSiteCaddyRouting(site.id, resource.id);
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'static_site.config_updated',
      targetType: 'resource',
      targetId: resource.id,
      metadata: {
        spaMode: updated.spaMode,
        indexDocument: nextConfig.indexDocument,
        redirectCount: nextConfig.redirects.length,
        responseHeadersPreset: nextConfig.responseHeadersPreset,
        cacheControlPreset: nextConfig.cacheControlPreset,
      },
    });

    return { id: updated.id, spaMode: updated.spaMode, config: nextConfig };
  }

  async uploadDeploymentStream(
    userId: string,
    workspaceId: string,
    siteId: string,
    stream: Readable,
    contentLengthHeader?: string,
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Static site is not ready (${resource.status})`);
    }

    let declaredLength: number | null = null;
    if (contentLengthHeader !== undefined) {
      const parsed = Number(contentLengthHeader);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new BadRequestException('Invalid Content-Length header');
      }
      declaredLength = Math.floor(parsed);
      if (declaredLength > MAX_COMPRESSED_ARCHIVE_BYTES) {
        throw new PayloadTooLargeException(
          `Archive exceeds 25 MiB limit (${declaredLength} > ${MAX_COMPRESSED_ARCHIVE_BYTES})`,
        );
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const reserveBytes = BigInt(declaredLength ?? MAX_COMPRESSED_ARCHIVE_BYTES);

    const { deployment, reservation } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;

      const sites = await tx.staticSite.findMany({
        where: { workspaceId },
        select: { retainedBytes: true },
      });
      const pendingRes = await tx.deploymentUploadReservation.findMany({
        where: { workspaceId, status: 'PENDING', expiresAt: { gt: new Date() } },
        select: { reservedBytes: true },
      });

      const used = sites.reduce((acc, s) => acc + s.retainedBytes, 0n);
      const pending = pendingRes.reduce((acc, r) => acc + r.reservedBytes, 0n);
      if (used + pending + reserveBytes > BigInt(WORKSPACE_MAX_RETAINED_BYTES)) {
        throw new ConflictException('Workspace static hosting storage quota (450 MiB) exceeded');
      }

      const lastDep = await tx.siteDeployment.findFirst({
        where: { siteId: site.id },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });

      const dep = await tx.siteDeployment.create({
        data: {
          workspaceId,
          siteId: site.id,
          versionNumber: (lastDep?.versionNumber ?? 0) + 1,
          status: 'UPLOADING',
          createdByUserId: userId,
        },
      });

      const resv = await tx.deploymentUploadReservation.create({
        data: {
          workspaceId,
          siteId: site.id,
          reservedBytes: reserveBytes,
          status: 'PENDING',
          requestedByUserId: userId,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      return { deployment: dep, reservation: resv };
    });

    const cfg = loadStaticHostingConfigFromEnv();
    const paths = deriveSitePaths(cfg.rootDir, resource.id);
    const archivePath = join(paths.stagingRoot, `${deployment.id}.zip`);
    const stagingDir = join(paths.stagingRoot, deployment.id);
    await mkdir(paths.stagingRoot, { recursive: true });

    let compressedBytes = 0;
    const hash = createHash('sha256');
    const maxAllowed = Number(reserveBytes);

    try {
      const meter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          compressedBytes += chunk.length;
          if (compressedBytes > MAX_COMPRESSED_ARCHIVE_BYTES || compressedBytes > maxAllowed) {
            cb(new PayloadTooLargeException('Uploaded ZIP archive exceeded size limit'));
            return;
          }
          hash.update(chunk);
          cb(null, chunk);
        },
      });

      await pipeline(stream, meter, createWriteStream(archivePath));
      const sha256 = hash.digest('hex');

      await prisma.siteDeployment.update({
        where: { id: deployment.id },
        data: {
          status: 'VALIDATING',
          compressedBytes: BigInt(compressedBytes),
          artifactSha256: sha256,
        },
      });

      const extracted = await extractAndValidateStaticZip(archivePath, stagingDir);

      await prisma.siteDeployment.update({
        where: { id: deployment.id },
        data: {
          status: 'DEPLOYING',
          extractedBytes: BigInt(extracted.extractedBytes),
          fileCount: extracted.fileCount,
        },
      });

      const activeHosts = site.domains
        .filter((d) => d.status === 'ACTIVE')
        .map((d) => d.hostname);

      const publishedPath = await this.adapter.publishDeployment({
        resourceId: resource.id,
        deploymentId: deployment.id,
        stagedDir: stagingDir,
        hostnames: activeHosts.length > 0 ? activeHosts : [site.defaultHostname],
        spaMode: site.spaMode,
        config: validateStaticHostingConfig(site.configJson),
      });
      const manifest = await computeDirectoryFileManifest(publishedPath);

      const finalized = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;

        if (site.activeDeploymentId) {
          await tx.siteDeployment.updateMany({
            where: { id: site.activeDeploymentId, status: 'READY' },
            data: { status: 'SUPERSEDED' },
          });
        }

        const readyDep = await tx.siteDeployment.update({
          where: { id: deployment.id },
          data: {
            status: 'READY',
            publishedPath,
            manifestSha256: manifest.manifestSha256,
            fileManifestJson: manifest.files as never,
            publishedAt: new Date(),
          },
        });

        await tx.deploymentArtifact.create({
          data: {
            workspaceId,
            deploymentId: deployment.id,
            archivePath,
            sha256,
            compressedBytes: BigInt(compressedBytes),
            extractedBytes: BigInt(extracted.extractedBytes),
            fileCount: extracted.fileCount,
          },
        });

        await tx.deploymentUploadReservation.update({
          where: { id: reservation.id },
          data: { status: 'COMMITTED', actualBytes: BigInt(compressedBytes) },
        });

        const totalSiteBytes = await tx.siteDeployment.aggregate({
          where: { siteId: site.id, status: { in: ['READY', 'SUPERSEDED'] } },
          _sum: { extractedBytes: true },
        });

        await tx.staticSite.update({
          where: { id: site.id },
          data: {
            activeDeploymentId: readyDep.id,
            retainedBytes: totalSiteBytes._sum.extractedBytes ?? 0n,
          },
        });

        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'static_site.deployed',
          targetType: 'static_site',
          targetId: site.id,
          metadata: {
            deploymentId: readyDep.id,
            versionNumber: readyDep.versionNumber,
            fileCount: extracted.fileCount,
            extractedBytes: extracted.extractedBytes,
          },
        });

        return readyDep;
      });

      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);

      return {
        ...finalized,
        compressedBytes: Number(finalized.compressedBytes),
        extractedBytes: Number(finalized.extractedBytes),
      };
    } catch (err) {
      const errorCode = err instanceof ProvisioningError ? err.code : 'DEPLOYMENT_FAILED';
      const errorMessage = err instanceof Error ? err.message : String(err);

      await prisma.$transaction(async (tx) => {
        await tx.siteDeployment.update({
          where: { id: deployment.id },
          data: { status: 'FAILED', errorCode, errorMessage },
        });
        await tx.deploymentUploadReservation.update({
          where: { id: reservation.id },
          data: { status: 'ABORTED', actualBytes: BigInt(compressedBytes) },
        });
      });

      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      await rm(archivePath, { force: true }).catch(() => undefined);

      if (err instanceof PayloadTooLargeException) throw err;
      throw new BadRequestException(errorMessage);
    }
  }

  async listDeployments(userId: string, workspaceId: string, siteId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { site } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) return [];
    return site.deployments.map((d) => ({
      ...d,
      compressedBytes: Number(d.compressedBytes),
      extractedBytes: Number(d.extractedBytes),
    }));
  }

  async activateDeployment(
    userId: string,
    workspaceId: string,
    siteId: string,
    deploymentId: string,
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site || resource.status !== 'READY') {
      throw new ConflictException(`Static site is not ready (${resource.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const target = await prisma.siteDeployment.findFirst({
      where: { id: deploymentId, workspaceId, siteId: site.id },
    });
    if (!target || (target.status !== 'READY' && target.status !== 'SUPERSEDED')) {
      throw new ConflictException('Target deployment is not eligible for activation/rollback');
    }

    if (target.publishedPath) {
      await stat(join(target.publishedPath, 'index.html')).catch(() => {
        throw new ConflictException('Deployment files are missing on disk');
      });
      if (!target.manifestSha256) {
        throw new ConflictException(
          'Target deployment lacks a verified file manifest and is excluded from verified rollback targets.',
        );
      }
      const currentManifest = await computeDirectoryFileManifest(target.publishedPath);
      if (currentManifest.manifestSha256 !== target.manifestSha256) {
        throw new ConflictException(
          'Target deployment failed artifact integrity verification (manifest mismatch) and cannot be rolled back to.',
        );
      }
    }

    await this.syncSiteCaddyRouting(site.id, resource.id, target.id);

    const updated = await prisma.$transaction(async (tx) => {
      if (site.activeDeploymentId && site.activeDeploymentId !== target.id) {
        await tx.siteDeployment.updateMany({
          where: { id: site.activeDeploymentId, status: 'READY' },
          data: { status: 'SUPERSEDED' },
        });
      }
      const next = await tx.siteDeployment.update({
        where: { id: target.id },
        data: { status: 'READY', publishedAt: new Date() },
      });
      await tx.staticSite.update({
        where: { id: site.id },
        data: { activeDeploymentId: next.id },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'static_site.deployment_activated',
        targetType: 'static_site',
        targetId: site.id,
        metadata: { deploymentId: next.id, versionNumber: next.versionNumber },
      });
      return next;
    });

    return {
      ...updated,
      compressedBytes: Number(updated.compressedBytes),
      extractedBytes: Number(updated.extractedBytes),
    };
  }

  async deleteDeployment(
    userId: string,
    workspaceId: string,
    siteId: string,
    deploymentId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { site } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) throw new NotFoundException('Static site not found');
    if (site.activeDeploymentId === deploymentId) {
      throw new ConflictException('Cannot delete the currently active deployment');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const dep = await prisma.siteDeployment.findFirst({
      where: { id: deploymentId, workspaceId, siteId: site.id },
      include: { artifact: true },
    });
    if (!dep) throw new NotFoundException('Deployment not found');

    if (dep.publishedPath) {
      await rm(dep.publishedPath, { recursive: true, force: true }).catch(() => undefined);
    }
    if (dep.artifact?.archivePath) {
      await rm(dep.artifact.archivePath, { force: true }).catch(() => undefined);
    }

    await prisma.$transaction(async (tx) => {
      await tx.siteDeployment.delete({ where: { id: dep.id } });
      const sum = await tx.siteDeployment.aggregate({
        where: { siteId: site.id, status: { in: ['READY', 'SUPERSEDED'] } },
        _sum: { extractedBytes: true },
      });
      await tx.staticSite.update({
        where: { id: site.id },
        data: { retainedBytes: sum._sum.extractedBytes ?? 0n },
      });
    });

    return { deleted: true, deploymentId };
  }

  async requestCustomDomain(
    userId: string,
    workspaceId: string,
    siteId: string,
    hostnameRaw: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { site } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) throw new NotFoundException('Static site not found');

    const cfg = loadStaticHostingConfigFromEnv();
    let hostname: string;
    try {
      hostname = validateCustomDomainHostname(String(hostnameRaw ?? ''), cfg.baseDomain);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid domain');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.siteDomain.findUnique({ where: { hostname } });
    if (existing) {
      throw new ConflictException(`Domain "${hostname}" is already registered`);
    }

    const token = `devcloud-verify=${randomBytes(16).toString('hex')}`;
    const txtName = `_devcloud-verify.${hostname}`;

    const domain = await prisma.$transaction(async (tx) => {
      const d = await tx.siteDomain.create({
        data: {
          workspaceId,
          siteId: site.id,
          hostname,
          isPrimary: false,
          isCustom: true,
          status: 'PENDING_VERIFICATION',
          verificationTxtName: txtName,
          verificationTxtValue: token,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'static_site.custom_domain_requested',
        targetType: 'site_domain',
        targetId: d.id,
        metadata: { hostname },
      });
      return d;
    });

    return domain;
  }

  async verifyCustomDomain(
    userId: string,
    workspaceId: string,
    siteId: string,
    domainId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) throw new NotFoundException('Static site not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const domain = await prisma.siteDomain.findFirst({
      where: { id: domainId, workspaceId, siteId: site.id },
    });
    if (!domain || !domain.isCustom) {
      throw new NotFoundException('Custom domain not found');
    }

    let verified = false;
    const isLocalFixtureAllowed =
      process.env.PLATFORM_RELEASE_MODE !== 'production' &&
      process.env.LOCAL_DNS_TXT_FIXTURES;
    if (isLocalFixtureAllowed) {
      try {
        const fixtures = JSON.parse(process.env.LOCAL_DNS_TXT_FIXTURES!) as Record<string, string>;
        if (domain.verificationTxtName && fixtures[domain.verificationTxtName] === domain.verificationTxtValue) {
          verified = true;
        }
      } catch {
        // ignore invalid fixture JSON
      }
    }
    if (!verified) {
      try {
        const records = await Promise.race([
          dnsPromises.resolveTxt(domain.verificationTxtName!),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS lookup timeout')), 4000)),
        ]);
        const flat = records.flat();
        verified = flat.includes(domain.verificationTxtValue!);
      } catch {
        verified = false;
      }
    }

    if (!verified) {
      await prisma.siteDomain.update({
        where: { id: domain.id },
        data: { status: 'FAILED' },
      });
      throw new ConflictException(
        `DNS TXT record not found for ${domain.verificationTxtName}. Expected "${domain.verificationTxtValue}".`,
      );
    }

    const updated = await prisma.siteDomain.update({
      where: { id: domain.id },
      data: { status: 'ACTIVE', verifiedAt: new Date() },
    });

    await this.syncSiteCaddyRouting(site.id, resource.id);

    return updated;
  }

  async removeCustomDomain(
    userId: string,
    workspaceId: string,
    siteId: string,
    domainId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) throw new NotFoundException('Static site not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const domain = await prisma.siteDomain.findFirst({
      where: { id: domainId, workspaceId, siteId: site.id },
    });
    if (!domain) throw new NotFoundException('Domain not found');
    if (domain.isPrimary || !domain.isCustom) {
      throw new BadRequestException('Cannot remove primary platform subdomain');
    }

    await prisma.siteDomain.delete({ where: { id: domain.id } });
    await this.syncSiteCaddyRouting(site.id, resource.id);

    return { deleted: true, hostname: domain.hostname };
  }

  async setPrimaryDomain(
    userId: string,
    workspaceId: string,
    siteId: string,
    domainId: string,
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site || resource.status !== 'READY') {
      throw new ConflictException('Static site is not ready');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const domain = await prisma.siteDomain.findFirst({
      where: { id: domainId, workspaceId, siteId: site.id },
    });
    if (!domain) throw new NotFoundException('Domain not found');
    if (domain.status !== 'ACTIVE') {
      throw new BadRequestException('Only verified ACTIVE domains can be set as primary');
    }

    await prisma.$transaction([
      prisma.siteDomain.updateMany({
        where: { siteId: site.id, workspaceId },
        data: { isPrimary: false },
      }),
      prisma.siteDomain.update({
        where: { id: domain.id },
        data: { isPrimary: true },
      }),
    ]);

    await this.syncSiteCaddyRouting(site.id, resource.id);
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'static_site.primary_domain_updated',
      targetType: 'resource',
      targetId: resource.id,
      metadata: { domainId: domain.id, hostname: domain.hostname },
    });
    return { id: domain.id, hostname: domain.hostname, isPrimary: true };
  }

  async enablePreviewDeployment(
    userId: string,
    workspaceId: string,
    siteId: string,
    deploymentId: string,
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException('Static site is not ready');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const deployment = await prisma.siteDeployment.findFirst({
      where: { id: deploymentId, workspaceId, siteId: site.id },
    });
    if (!deployment) throw new NotFoundException('Deployment not found');
    if (deployment.status !== 'READY' && deployment.status !== 'SUPERSEDED') {
      throw new ConflictException(`Deployment status ${deployment.status} cannot be previewed`);
    }

    const activePreviews = await prisma.siteDeployment.count({
      where: {
        siteId: site.id,
        workspaceId,
        previewEnabled: true,
        id: { not: deployment.id },
      },
    });
    if (activePreviews >= 3) {
      throw new ConflictException('Maximum of 3 active preview deployments per site reached; remove one first');
    }

    const cfg = loadStaticHostingConfigFromEnv();
    const previewHostname =
      deployment.previewHostname ??
      buildPreviewHostname(site.subdomainLabel, deployment.id, cfg.baseDomain);
    const previewExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const updated = await prisma.siteDeployment.update({
      where: { id: deployment.id },
      data: {
        previewEnabled: true,
        previewHostname,
        previewExpiresAt,
      },
    });

    await this.syncSiteCaddyRouting(site.id, resource.id);
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'static_site.preview_enabled',
      targetType: 'resource',
      targetId: resource.id,
      metadata: { deploymentId: deployment.id, previewHostname },
    });

    return {
      deploymentId: updated.id,
      previewEnabled: true,
      previewHostname,
      previewUrl: `http://${getLocalStaticHostname(previewHostname, cfg.baseDomain) ?? previewHostname}:${cfg.httpPort}/`,
      previewExpiresAt: previewExpiresAt.toISOString(),
      publicAccessNotice:
        'Preview URLs are accessible to anyone with the URL on this local host. They are not private or registered as OAuth redirect origins.',
    };
  }

  async disablePreviewDeployment(
    userId: string,
    workspaceId: string,
    siteId: string,
    deploymentId: string,
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site) throw new NotFoundException('Static website not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const deployment = await prisma.siteDeployment.findFirst({
      where: { id: deploymentId, workspaceId, siteId: site.id },
    });
    if (!deployment) throw new NotFoundException('Deployment not found');

    await prisma.siteDeployment.update({
      where: { id: deployment.id },
      data: { previewEnabled: false, previewExpiresAt: null },
    });

    await this.syncSiteCaddyRouting(site.id, resource.id);
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'static_site.preview_disabled',
      targetType: 'resource',
      targetId: resource.id,
      metadata: { deploymentId: deployment.id },
    });

    return { deploymentId: deployment.id, previewEnabled: false };
  }

  async listDeploymentFiles(
    userId: string,
    workspaceId: string,
    siteId: string,
    deploymentId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const { site } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) throw new NotFoundException('Static website not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const deployment = await prisma.siteDeployment.findFirst({
      where: { id: deploymentId, workspaceId, siteId: site.id },
    });
    if (!deployment) throw new NotFoundException('Deployment not found');
    if (!deployment.publishedPath) {
      return { deploymentId: deployment.id, files: [] };
    }

    const files: Array<{ path: string; sizeBytes: number }> = [];
    async function walk(dir: string, prefix: string) {
      if (files.length >= 100) return;
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (files.length >= 100) break;
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full, rel);
        } else if (entry.isFile()) {
          const st = await stat(full).catch(() => null);
          files.push({ path: rel, sizeBytes: st?.size ?? 0 });
        }
      }
    }
    await walk(deployment.publishedPath, '');
    return { deploymentId: deployment.id, files };
  }

  async deleteSite(
    userId: string,
    workspaceId: string,
    siteId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (
      typeof confirmName !== 'string' ||
      (confirmName.trim() !== resource.name && confirmName.trim() !== resource.slug)
    ) {
      throw new BadRequestException(
        `Confirmation name must match "${resource.name}" or "${resource.slug}"`,
      );
    }

    if (site) {
      const inFlight = site.deployments.some(
        (d) => d.status === 'UPLOADING' || d.status === 'VALIDATING' || d.status === 'DEPLOYING',
      );
      if (inFlight) {
        throw new ConflictException('Cannot delete website while a deployment is in progress');
      }
    }

    return this.resourcesService.deleteResource(userId, workspaceId, resource.id, idempotencyKey);
  }

  async getSiteBackendRoutes(userId: string, workspaceId: string, siteId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (!site) throw new NotFoundException('Static site not provisioned');
    const rawCfg = (site.configJson && typeof site.configJson === 'object' ? site.configJson : {}) as Record<string, unknown>;
    const routes = (rawCfg.backendRoutes as Record<string, unknown> | undefined) ?? null;
    return {
      siteId: site.id,
      resourceId: resource.id,
      backendRoutes: routes,
    };
  }

  async clearSiteBackendRoutes(userId: string, workspaceId: string, siteId: string) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site) throw new NotFoundException('Static site not provisioned');
    const cfg = loadStaticHostingConfigFromEnv();
    const safeId = resource.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const overrideFile = join(cfg.rootDir, 'caddy-config', 'sites', 'overrides', `${safeId}.routes.caddy`);
    await rm(overrideFile, { force: true }).catch(() => undefined);
    await triggerCaddyReload(join(cfg.rootDir, 'caddy-config', 'reload.seq')).catch(() => undefined);
    const prisma = await this.databaseService.getVerifiedClient();
    const prevCfg = (site.configJson && typeof site.configJson === 'object' ? { ...site.configJson as Record<string, unknown> } : {});
    delete prevCfg.backendRoutes;
    await prisma.staticSite.update({
      where: { id: site.id },
      data: { configJson: prevCfg as never },
    });
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'static_site.backend_routes_cleared',
      targetType: 'resource',
      targetId: resource.id,
      metadata: { siteId: site.id },
    });
    return { siteId: site.id, resourceId: resource.id, cleared: true };
  }

  async setSiteBackendRoutes(
    userId: string,
    workspaceId: string,
    siteId: string,
    body: { targetContainerAppId?: unknown; pathPrefixes?: unknown },
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { site, resource } = await this.resolveAuthorizedSite(workspaceId, siteId);
    if (resource.environment.slug === 'production' && membership.role === 'DEVELOPER') {
      throw new ForbiddenException('Production site changes require a workspace owner or administrator.');
    }
    if (!site || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException('Static site is not ready');
    }
    if (typeof body.targetContainerAppId !== 'string' || !body.targetContainerAppId.trim()) {
      throw new BadRequestException('targetContainerAppId is required');
    }
    if (!Array.isArray(body.pathPrefixes) || body.pathPrefixes.length === 0 || body.pathPrefixes.length > 10) {
      throw new BadRequestException('pathPrefixes must be a non-empty array (max 10)');
    }
    const cleanPrefixes: string[] = [];
    const seenPrefixes = new Set<string>();
    for (const raw of body.pathPrefixes) {
      const val = typeof raw === 'string' ? raw.trim() : '';
      if (!val || !/^\/[a-zA-Z0-9/_-]+(\/\*)?$/.test(val) || val.includes('..') || val === '/' || val === '/*') {
        throw new BadRequestException(`Invalid pathPrefix: ${String(raw)}`);
      }
      if (/^\/(_next|assets|static|\.well-known|caddy)(\/|$)/i.test(val)) {
        throw new BadRequestException(`Reserved pathPrefix cannot be routed: ${val}`);
      }
      if (seenPrefixes.has(val)) {
        throw new BadRequestException(`Duplicate pathPrefix: ${val}`);
      }
      seenPrefixes.add(val);
      cleanPrefixes.push(val);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const targetApp = await prisma.containerApplication.findFirst({
      where: {
        workspaceId,
        OR: [{ id: body.targetContainerAppId.trim() }, { resourceId: body.targetContainerAppId.trim() }],
      },
      include: { resource: { select: { status: true } } },
    });
    if (!targetApp || targetApp.resource.status !== 'READY') {
      throw new NotFoundException('Target READY container application not found in workspace');
    }
    if (targetApp.projectId !== resource.projectId || targetApp.environmentId !== resource.environmentId) {
      throw new BadRequestException('Target backend application must belong to the same project and environment');
    }
    if (targetApp.workloadType === 'BACKGROUND_WORKER') {
      throw new BadRequestException('Cannot route HTTP traffic to a BACKGROUND_WORKER workload');
    }

    const cfg = loadStaticHostingConfigFromEnv();
    const safeId = resource.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const overridesDir = join(cfg.rootDir, 'caddy-config', 'sites', 'overrides');
    await mkdir(overridesDir, { recursive: true });
    const traefikHttpPort = Number(process.env.CONTAINER_HOSTING_HTTP_PORT || '8090');
    const overrideFile = join(overridesDir, `${safeId}.routes.caddy`);
    const prevOverride = await readFile(overrideFile, 'utf8').catch(() => null);
    const caddySnippet = [
      `@site_backend path ${cleanPrefixes.join(' ')}`,
      `handle @site_backend {`,
      `  reverse_proxy host.docker.internal:${traefikHttpPort} {`,
      `    header_up Host ${targetApp.defaultHostname}`,
      `  }`,
      `}`,
      '',
    ].join('\n');
    await writeFile(overrideFile, caddySnippet, 'utf8');
    try {
      await triggerCaddyReload(join(cfg.rootDir, 'caddy-config', 'reload.seq'));
    } catch (err) {
      if (prevOverride !== null) {
        await writeFile(overrideFile, prevOverride, 'utf8').catch(() => undefined);
      } else {
        await rm(overrideFile, { force: true }).catch(() => undefined);
      }
      await triggerCaddyReload(join(cfg.rootDir, 'caddy-config', 'reload.seq')).catch(() => undefined);
      throw new ConflictException(
        err instanceof Error ? `Caddy route reload failed; previous configuration restored: ${err.message}` : 'Caddy route reload failed',
      );
    }

    const nextCfg = {
      ...(site.configJson && typeof site.configJson === 'object' ? (site.configJson as Record<string, unknown>) : {}),
      backendRoutes: {
        targetContainerAppId: targetApp.id,
        targetResourceId: targetApp.resourceId,
        targetHostname: targetApp.defaultHostname,
        pathPrefixes: cleanPrefixes,
        updatedAt: new Date().toISOString(),
      },
    };
    await prisma.staticSite.update({
      where: { id: site.id },
      data: { configJson: nextCfg as never },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'static_site.backend_routes_updated',
      targetType: 'resource',
      targetId: resource.id,
      metadata: { targetContainerAppId: targetApp.id, targetHostname: targetApp.defaultHostname, pathPrefixes: cleanPrefixes.join(',') },
    });

    return {
      siteId: site.id,
      resourceId: resource.id,
      targetContainerAppId: targetApp.id,
      targetHostname: targetApp.defaultHostname,
      pathPrefixes: cleanPrefixes,
    };
  }
}
