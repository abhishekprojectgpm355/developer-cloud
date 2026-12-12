import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  OWNER_DOCKERFILE_PACKAGE_KEY,
  extractAndValidateStaticZip,
  getTrustedBuildFixture,
  TRUSTED_BUILD_FIXTURES,
} from '@cloud/provisioning';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, rm, statfs, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { Readable } from 'node:stream';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

const MAX_BUILD_ZIP_BYTES = 10 * 1024 * 1024; // 10 MiB compressed limit
const MIN_FREE_DISK_BYTES = 512 * 1024 * 1024; // 512 MiB disk headroom

function sanitizeBuildLogs(raw: string): string {
  return raw
    .replace(/dcloud_live_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
    .slice(-8000);
}

@Injectable()
export class BuildsService {
  private activeBuildProcess: { buildId: string; cancel: () => void } | null = null;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  async getOverview(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const [repos, builds] = await Promise.all([
      prisma.containerImageRepo.findMany({
        where: { workspaceId },
        include: {
          artifacts: { orderBy: { createdAt: 'desc' }, take: 20 },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.containerBuild.findMany({
        where: { workspaceId },
        include: { repo: { select: { name: true, repositoryPath: true } } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    return {
      policy: {
        trustedFixturesOnly: false,
        ownerAuthorizedDockerfileEnabled: process.env.OWNER_DOCKERFILE_BUILDS_ENABLED !== 'false',
        untrustedBuildsEnabled: false,
        maxConcurrentBuilds: 1,
        maxCompressedZipBytes: MAX_BUILD_ZIP_BYTES,
        registryEndpoint: '127.0.0.1:5000',
        notice:
          'Owner-authorized trusted Dockerfile packages and pinned fixtures are built via the isolated build agent. Arbitrary public customer builds remain disabled.',
      },
      fixtures: TRUSTED_BUILD_FIXTURES,
      repositories: repos.map((r) => ({
        ...r,
        totalBytes: Number(r.totalBytes),
        artifacts: r.artifacts.map((a) => ({ ...a, sizeBytes: Number(a.sizeBytes) })),
      })),
      builds: builds.map((b) => ({
        ...b,
        sourceBytes: Number(b.sourceBytes),
      })),
    };
  }

  async getBuild(userId: string, workspaceId: string, buildId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const build = await prisma.containerBuild.findFirst({
      where: { id: buildId, workspaceId },
      include: { repo: true },
    });
    if (!build) throw new NotFoundException('Build not found.');
    return {
      ...build,
      sourceBytes: Number(build.sourceBytes),
      repo: { ...build.repo, totalBytes: Number(build.repo.totalBytes) },
    };
  }

  async listRepositories(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const repos = await prisma.containerImageRepo.findMany({
      where: { workspaceId },
      include: { artifacts: { orderBy: { createdAt: 'desc' }, take: 20 } },
      orderBy: { updatedAt: 'desc' },
    });
    return repos.map((r) => ({
      ...r,
      totalBytes: Number(r.totalBytes),
      artifacts: r.artifacts.map((a) => ({ ...a, sizeBytes: Number(a.sizeBytes) })),
    }));
  }

  async submitTrustedBuild(
    userId: string,
    workspaceId: string,
    params: {
      projectId: string;
      environmentId: string;
      repoName: string;
      fixtureKey: string;
      sourceType?: string;
      dockerfilePath?: string;
      applicationId?: string;
      tag?: string;
    },
    zipStream: Readable,
    contentLengthHeader?: string,
  ) {
    const isOwnerDockerfile =
      params.sourceType === 'OWNER_DOCKERFILE_PACKAGE' ||
      params.fixtureKey === OWNER_DOCKERFILE_PACKAGE_KEY;

    if (isOwnerDockerfile) {
      await this.authz.requireMembership(userId, workspaceId, ['OWNER']);
      if (process.env.OWNER_DOCKERFILE_BUILDS_ENABLED === 'false') {
        throw new BadRequestException('Owner-authorized Dockerfile builds are disabled by platform policy.');
      }
      if (!process.env.BUILD_AGENT_URL?.trim()) {
        throw new ConflictException(
          'Dedicated build agent (BUILD_AGENT_URL) is required for Dockerfile builds; API-process builds are prohibited.',
        );
      }
    } else {
      await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    }

    const fixture = isOwnerDockerfile ? null : getTrustedBuildFixture(params.fixtureKey);
    if (!isOwnerDockerfile && !fixture) {
      throw new BadRequestException(
        'Invalid or unapproved fixtureKey. Arbitrary public customer Dockerfiles are disabled.',
      );
    }

    const dockerfilePath = (params.dockerfilePath ?? 'Dockerfile').trim() || 'Dockerfile';
    if (dockerfilePath.includes('..') || dockerfilePath.startsWith('/') || dockerfilePath.includes('\\')) {
      throw new BadRequestException('Invalid dockerfilePath');
    }

    const cleanRepo = params.repoName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    if (!cleanRepo || cleanRepo.length < 2) {
      throw new BadRequestException('repoName must be at least 2 alphanumeric/hyphen characters.');
    }

    const fsStats = await statfs(process.env.DEVCLOUD_DATA_ROOT || process.cwd());
    const freeBytes = Number(fsStats.bavail) * Number(fsStats.bsize);
    if (freeBytes < MIN_FREE_DISK_BYTES) {
      throw new ConflictException(
        `Insufficient disk headroom (${Math.round(freeBytes / (1024 * 1024))} MiB free) to start build.`,
      );
    }

    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_BUILD_ZIP_BYTES) {
        throw new PayloadTooLargeException(`Source ZIP exceeds ${MAX_BUILD_ZIP_BYTES} bytes limit.`);
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const activeCount = await prisma.containerBuild.count({
      where: { status: { in: ['QUEUED', 'PREPARING', 'BUILDING', 'PUSHING'] } },
    });
    if (activeCount >= 1) {
      throw new ConflictException('A local trusted build is already in progress (max concurrency = 1).');
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of zipStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BUILD_ZIP_BYTES) {
        throw new PayloadTooLargeException(`Source ZIP exceeds ${MAX_BUILD_ZIP_BYTES} bytes limit.`);
      }
      chunks.push(buf);
    }
    const zipBuffer = Buffer.concat(chunks);
    const sourceSha256 = createHash('sha256').update(zipBuffer).digest('hex');

    const repositoryPath = `ws-${workspaceId.toLowerCase().replace(/[^a-z0-9]/g, '')}/${cleanRepo}`;
    const repo = await prisma.containerImageRepo.upsert({
      where: { workspaceId_name: { workspaceId, name: cleanRepo } },
      create: {
        workspaceId,
        projectId: params.projectId,
        environmentId: params.environmentId,
        name: cleanRepo,
        repositoryPath,
      },
      update: {},
    });

    const imageTag = (params.tag || `v-${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9._-]/g, '-');
    const resolvedSourceType = isOwnerDockerfile ? 'OWNER_DOCKERFILE_PACKAGE' : 'TRUSTED_FIXTURE';
    const resolvedFixtureKey = isOwnerDockerfile ? OWNER_DOCKERFILE_PACKAGE_KEY : fixture!.key;
    const build = await prisma.containerBuild.create({
      data: {
        workspaceId,
        projectId: params.projectId,
        environmentId: params.environmentId,
        repoId: repo.id,
        applicationId: params.applicationId ?? null,
        sourceType: resolvedSourceType,
        fixtureKey: resolvedFixtureKey,
        dockerfilePath: isOwnerDockerfile ? dockerfilePath : null,
        sourceSha256,
        sourceBytes: BigInt(zipBuffer.length),
        status: 'QUEUED',
        imageTag,
        createdByUserId: userId,
      },
    });

    // Execute bounded build asynchronously so HTTP returns 202 immediately
    void this.executeTrustedBuild(
      build.id,
      workspaceId,
      repo.id,
      repositoryPath,
      imageTag,
      resolvedSourceType,
      resolvedFixtureKey,
      isOwnerDockerfile ? null : fixture!.dockerfileTemplate,
      dockerfilePath,
      zipBuffer,
    );

    return {
      ...build,
      sourceBytes: Number(build.sourceBytes),
      repositoryPath,
    };
  }

  private async executeTrustedBuild(
    buildId: string,
    workspaceId: string,
    repoId: string,
    repositoryPath: string,
    imageTag: string,
    sourceType: string,
    fixtureKey: string,
    dockerfileTemplate: string | null,
    dockerfilePath: string,
    zipBuffer: Buffer,
  ): Promise<void> {
    const prisma = await this.databaseService.getVerifiedClient();
    const startedAt = Date.now();
    const buildDir = path.resolve(process.env.DEVCLOUD_DATA_ROOT || process.cwd(), '.tmp-builds', buildId);
    const extractDir = path.join(buildDir, 'context');
    let logs = `[build] Preparing trusted fixture context (${buildId})\n`;

    try {
      await prisma.containerBuild.update({
        where: { id: buildId },
        data: { status: 'PREPARING', startedAt: new Date(), logsText: logs },
      });

      await mkdir(extractDir, { recursive: true });
      const archivePath = path.join(buildDir, 'source.zip');
      await writeFile(archivePath, zipBuffer);
      const validated = await extractAndValidateStaticZip(archivePath, extractDir, {
        requireIndexHtml: sourceType !== 'OWNER_DOCKERFILE_PACKAGE',
      });
      logs += `[build] Extracted ${validated.fileCount} files (${validated.extractedBytes} bytes)\n`;
      if (dockerfileTemplate) {
        await writeFile(path.join(extractDir, 'Dockerfile'), dockerfileTemplate, 'utf8');
      }

      await prisma.containerBuild.update({
        where: { id: buildId },
        data: { status: 'BUILDING', logsText: sanitizeBuildLogs(logs) },
      });

      const buildAgentUrl = process.env.BUILD_AGENT_URL?.trim();
      const buildAgentToken = process.env.BUILD_AGENT_TOKEN?.trim() || 'devcloud-build-agent-local-token';
      const isProd = process.env.PLATFORM_RELEASE_MODE === 'production';

      if (isProd && !buildAgentUrl) {
        throw new Error('BUILD_AGENT_URL is required in production; direct Docker access from API is prohibited.');
      }

      if (buildAgentUrl) {
        const agentQuery = new URLSearchParams({
          buildId,
          repositoryPath,
          imageTag,
          sourceType,
          fixtureKey,
          ...(sourceType === 'OWNER_DOCKERFILE_PACKAGE'
            ? { ownerAuthorized: 'true', dockerfilePath }
            : {}),
        });
        const agentRes = await fetch(`${buildAgentUrl.replace(/\/+$/, '')}/builds/execute?${agentQuery.toString()}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${buildAgentToken}`,
            'Content-Type': 'application/octet-stream',
          },
          body: new Uint8Array(zipBuffer),
        });
        const agentJson = (await agentRes.json().catch(() => ({}))) as {
          digest?: string;
          logs?: string;
          error?: string;
        };
        if (!agentRes.ok || !agentJson.digest) {
          throw new Error(agentJson.error || `Build agent failed (${agentRes.status})`);
        }
        logs += agentJson.logs ?? '';
        // Persist verified digest from dedicated build agent
        const artifactBytes = BigInt(Math.max(1024, zipBuffer.length));
        const durationMs = Date.now() - startedAt;
        await prisma.$transaction(async (tx) => {
          await tx.containerImageArtifact.upsert({
            where: { repoId_digest: { repoId, digest: agentJson.digest! } },
            create: {
              workspaceId,
              repoId,
              buildId,
              tag: imageTag,
              digest: agentJson.digest!,
              sizeBytes: artifactBytes,
            },
            update: { tag: imageTag, sizeBytes: artifactBytes },
          });
          await tx.containerBuild.update({
            where: { id: buildId },
            data: {
              status: 'SUCCEEDED',
              imageDigest: agentJson.digest!,
              durationMs,
              finishedAt: new Date(),
              logsText: sanitizeBuildLogs(logs),
            },
          });
        });
        return;
      }

      const fullRef = `127.0.0.1:5000/${repositoryPath}:${imageTag}`;
      await this.runDockerCommand(
        buildId,
        ['build', '--network=none', '--memory=256m', '-t', fullRef, extractDir],
        120_000,
        (chunk) => {
          logs += chunk;
        },
      );

      await prisma.containerBuild.update({
        where: { id: buildId },
        data: { status: 'PUSHING', logsText: sanitizeBuildLogs(logs) },
      });

      await this.runDockerCommand(
        buildId,
        ['push', fullRef],
        60_000,
        (chunk) => {
          logs += chunk;
        },
      );

      // Verify image exists in private registry and obtain immutable digest
      const manifestRes = await fetch(
        `http://127.0.0.1:5000/v2/${repositoryPath}/manifests/${imageTag}`,
        {
          headers: {
            Accept:
              'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json',
          },
        },
      );
      if (!manifestRes.ok) {
        throw new Error(`Private registry verification failed (${manifestRes.status})`);
      }
      const digest = manifestRes.headers.get('docker-content-digest');
      if (!digest || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
        throw new Error('Private registry did not return a valid immutable SHA-256 digest.');
      }

      const manifestBody = await manifestRes.json().catch(() => ({})) as {
        config?: { size?: number };
        layers?: Array<{ size?: number }>;
      };
      const layerBytes =
        (manifestBody.config?.size ?? 0) +
        (manifestBody.layers ?? []).reduce((acc, l) => acc + (l.size ?? 0), 0);
      const artifactBytes = BigInt(Math.max(layerBytes, validated.extractedBytes));
      const durationMs = Date.now() - startedAt;

      logs += `[build] Verified in private registry: ${repositoryPath}@${digest} (${artifactBytes} bytes)\n`;

      await prisma.$transaction(async (tx) => {
        await tx.containerImageArtifact.upsert({
          where: { repoId_digest: { repoId, digest } },
          create: {
            workspaceId,
            repoId,
            buildId,
            tag: imageTag,
            digest,
            sizeBytes: artifactBytes,
          },
          update: { tag: imageTag, sizeBytes: artifactBytes },
        });
        await tx.containerImageRepo.update({
          where: { id: repoId },
          data: { totalBytes: { increment: artifactBytes } },
        });
        await tx.containerBuild.update({
          where: { id: buildId },
          data: {
            status: 'SUCCEEDED',
            imageDigest: digest,
            durationMs,
            finishedAt: new Date(),
            logsText: sanitizeBuildLogs(logs),
          },
        });
        await tx.usageEvent.create({
          data: {
            workspaceId,
            resourceType: 'CONTAINER_APP',
            eventType: 'BUILD_SUCCEEDED',
            metricId: 'build.duration_ms',
            quantity: BigInt(Math.max(1, Math.round(durationMs / 1000))),
            unit: 'seconds',
            observationType: 'DURATION',
            quality: 'OBSERVED',
            source: 'build-pipeline',
            dedupKey: `build:${buildId}:duration`,
          },
        });
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Build failed';
      const current = await prisma.containerBuild.findUnique({ where: { id: buildId } });
      if (current?.status !== 'CANCELED') {
        await prisma.containerBuild.update({
          where: { id: buildId },
          data: {
            status: 'FAILED',
            errorMessage: msg.slice(0, 500),
            durationMs: Date.now() - startedAt,
            finishedAt: new Date(),
            logsText: sanitizeBuildLogs(`${logs}\n[error] ${msg}\n`),
          },
        });
      }
    } finally {
      if (this.activeBuildProcess?.buildId === buildId) {
        this.activeBuildProcess = null;
      }
      await rm(buildDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private runDockerCommand(
    buildId: string,
    args: string[],
    timeoutMs: number,
    onLog: (text: string) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let canceled = false;
      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(new Error(`Docker command timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.activeBuildProcess = {
        buildId,
        cancel: () => {
          canceled = true;
          proc.kill('SIGKILL');
        },
      };

      proc.stdout.on('data', (d) => onLog(String(d)));
      proc.stderr.on('data', (d) => onLog(String(d)));
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (canceled) reject(new Error('Build canceled by user'));
        else if (code !== 0) reject(new Error(`Docker exited with code ${code}`));
        else resolve();
      });
    });
  }

  async cancelBuild(userId: string, workspaceId: string, buildId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const build = await prisma.containerBuild.findFirst({ where: { id: buildId, workspaceId } });
    if (!build) throw new NotFoundException('Build not found.');
    if (['SUCCEEDED', 'FAILED', 'CANCELED'].includes(build.status)) {
      return { id: build.id, status: build.status };
    }
    if (this.activeBuildProcess?.buildId === buildId) {
      this.activeBuildProcess.cancel();
    }
    const buildAgentUrl = process.env.BUILD_AGENT_URL?.trim();
    if (buildAgentUrl) {
      const token = process.env.BUILD_AGENT_TOKEN?.trim() || 'devcloud-build-agent-local-token';
      await fetch(`${buildAgentUrl.replace(/\/+$/, '')}/builds/${encodeURIComponent(buildId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    const updated = await prisma.containerBuild.update({
      where: { id: buildId },
      data: { status: 'CANCELED', finishedAt: new Date(), errorMessage: 'Canceled by user' },
    });
    return { id: updated.id, status: updated.status };
  }

  async submitAndAwaitGitBuild(params: {
    userId: string;
    workspaceId: string;
    projectId: string;
    environmentId: string;
    applicationId: string;
    repositoryId: string;
    repoName: string;
    gitBranch: string;
    gitCommitSha: string;
    gitCommitMessage: string;
    gitSourceDir: string;
    dockerfilePath: string;
    triggerSource: 'MANUAL' | 'WEBHOOK_PUSH';
    webhookDeliveryId?: string;
    zipBuffer: Buffer;
    sourceSha256: string;
  }) {
    if (!process.env.BUILD_AGENT_URL?.trim()) {
      throw new ConflictException(
        'Dedicated build agent (BUILD_AGENT_URL) is required for Git builds; API-process builds are prohibited.',
      );
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const activeCount = await prisma.containerBuild.count({
      where: { status: { in: ['QUEUED', 'PREPARING', 'BUILDING', 'PUSHING'] } },
    });
    if (activeCount >= 1) {
      throw new ConflictException('A build is already in progress (max concurrency = 1).');
    }

    const cleanRepo = params.repoName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const repositoryPath = `ws-${params.workspaceId.toLowerCase().replace(/[^a-z0-9]/g, '')}/${cleanRepo}`;
    const repo = await prisma.containerImageRepo.upsert({
      where: { workspaceId_name: { workspaceId: params.workspaceId, name: cleanRepo } },
      create: {
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        environmentId: params.environmentId,
        name: cleanRepo,
        repositoryPath,
      },
      update: {},
    });

    const imageTag = `git-${params.gitCommitSha.slice(0, 12)}-${Date.now().toString(36)}`;
    const build = await prisma.containerBuild.create({
      data: {
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        environmentId: params.environmentId,
        repoId: repo.id,
        applicationId: params.applicationId,
        repositoryId: params.repositoryId,
        gitBranch: params.gitBranch,
        gitCommitSha: params.gitCommitSha,
        gitCommitMessage: params.gitCommitMessage,
        gitSourceDir: params.gitSourceDir,
        triggerSource: params.triggerSource,
        webhookDeliveryId: params.webhookDeliveryId ?? null,
        sourceType: 'OWNER_DOCKERFILE_PACKAGE',
        fixtureKey: OWNER_DOCKERFILE_PACKAGE_KEY,
        dockerfilePath: params.dockerfilePath,
        sourceSha256: params.sourceSha256,
        sourceBytes: BigInt(params.zipBuffer.length),
        status: 'QUEUED',
        imageTag,
        createdByUserId: params.userId,
      },
    });

    await this.executeTrustedBuild(
      build.id,
      params.workspaceId,
      repo.id,
      repositoryPath,
      imageTag,
      'OWNER_DOCKERFILE_PACKAGE',
      OWNER_DOCKERFILE_PACKAGE_KEY,
      null,
      params.dockerfilePath,
      params.zipBuffer,
    );

    const completed = await prisma.containerBuild.findUniqueOrThrow({
      where: { id: build.id },
      include: { repo: { select: { name: true, repositoryPath: true } } },
    });
    if (completed.status !== 'SUCCEEDED' || !completed.imageDigest) {
      throw new BadRequestException(completed.errorMessage || `Git build failed (${completed.status})`);
    }
    return completed;
  }
}
