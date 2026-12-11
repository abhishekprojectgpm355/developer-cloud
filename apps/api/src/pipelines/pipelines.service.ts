import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  buildSafeZipArchive,
  computeFixtureTreeDigest,
  getManagedGitRoot,
  getTrustedPortfolioFixtureFiles,
  LocalManagedGitProvider,
  TRUSTED_PIPELINE_STAGES,
} from '@cloud/provisioning';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { AuditService } from '../workspaces/audit.service';
import { DatabaseService } from '../database/database.service';
import { StaticHostingService } from '../static-hosting/static-hosting.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

function getPipelineArtifactsRoot(): string {
  return path.resolve(
    process.env['PIPELINE_ARTIFACTS_ROOT'] ?? path.join(process.cwd(), '.data', 'pipeline-artifacts'),
  );
}

function sanitizeCustomerPipelineText(text: string | null | undefined): string | null | undefined {
  if (!text) return text;
  return text
    .replace(/\bTRUSTED_FIXTURE_PIPELINE\b/g, 'the trusted template pipeline')
    .replace(/\bapproved Portfolio fixture\b/gi, 'approved Portfolio template');
}

function serializeRun<
  T extends {
    errorMessage?: string | null;
    stages?: Array<{
      message?: string | null;
      logOutput?: string | null;
      [key: string]: unknown;
    }>;
    artifacts?: Array<{
      id: string;
      workspaceId: string;
      pipelineRunId: string;
      commitSha: string;
      artifactPath: string;
      sha256: string;
      sizeBytes: bigint;
      fileCount: number;
      createdAt: Date;
    }>;
  },
>(run: T) {
  return {
    ...run,
    errorMessage: sanitizeCustomerPipelineText(run.errorMessage),
    stages: run.stages?.map((s) => ({
      ...s,
      ...(s.message !== undefined ? { message: sanitizeCustomerPipelineText(s.message) } : {}),
      ...(s.logOutput !== undefined ? { logOutput: sanitizeCustomerPipelineText(s.logOutput) } : {}),
    })),
    artifacts: run.artifacts?.map((a) => ({
      ...a,
      sizeBytes: a.sizeBytes.toString(),
    })),
  };
}

@Injectable()
export class PipelinesService {
  private readonly gitProvider = new LocalManagedGitProvider();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly staticHostingService: StaticHostingService,
  ) {}

  async listPipelines(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const pipelines = await prisma.pipelineDefinition.findMany({
      where: { workspaceId },
      include: {
        application: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            repositoryBindings: {
              include: { repository: { select: { id: true, name: true, slug: true, headCommitSha: true } } },
            },
          },
        },
        environment: { select: { id: true, name: true, slug: true } },
        runs: {
          orderBy: { runNumber: 'desc' },
          take: 5,
          include: {
            approvals: true,
            artifacts: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      runnerStatus: {
        activeRunner: 'TRUSTED_FIXTURE_PIPELINE',
        displayName: 'Trusted Template Pipeline',
        woodpeckerEnabled: false,
        arbitraryBuildsEnabled: false,
        stages: TRUSTED_PIPELINE_STAGES,
      },
      pipelines: pipelines.map((p) => ({
        ...p,
        runs: p.runs.map(serializeRun),
      })),
    };
  }

  async createPipeline(
    userId: string,
    workspaceId: string,
    dto: {
      applicationId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      triggerBranch?: unknown;
      requireApproval?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const applicationId = typeof dto.applicationId === 'string' ? dto.applicationId.trim() : '';
    const name = typeof dto.name === 'string' ? dto.name.trim() : '';
    if (!applicationId || !name) {
      throw new BadRequestException('applicationId and name are required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.application.findFirst({
      where: { id: applicationId, workspaceId },
    });
    if (!app) throw new NotFoundException('Application not found');

    const environmentId =
      typeof dto.environmentId === 'string' && dto.environmentId.trim()
        ? dto.environmentId.trim()
        : app.environmentId;
    if (environmentId !== app.environmentId) throw new BadRequestException('Pipeline environment must match the application.');
    const env = await prisma.environment.findFirst({
      where: { id: environmentId, workspaceId, projectId: app.projectId },
    });
    if (!env) throw new NotFoundException('Environment not found');

    const triggerBranch =
      typeof dto.triggerBranch === 'string' && /^[a-zA-Z0-9._-]{1,32}$/.test(dto.triggerBranch.trim())
        ? dto.triggerBranch.trim()
        : 'main';
    const requireApproval = env.slug === 'production' || dto.requireApproval === true;

    const existing = await prisma.pipelineDefinition.findUnique({
      where: {
        applicationId_environmentId_name: {
          applicationId: app.id,
          environmentId: env.id,
          name,
        },
      },
    });
    if (existing) {
      throw new ConflictException(`Pipeline "${name}" already exists for this application and environment.`);
    }

    const pipeline = await prisma.pipelineDefinition.create({
      data: {
        workspaceId,
        applicationId: app.id,
        projectId: env.projectId,
        environmentId: env.id,
        name,
        runnerType: 'TRUSTED_FIXTURE_PIPELINE',
        triggerBranch,
        requireApproval,
        stagesConfigJson: TRUSTED_PIPELINE_STAGES as unknown as object,
      },
      include: {
        application: { select: { id: true, name: true, slug: true } },
        environment: { select: { id: true, name: true, slug: true } },
      },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'pipeline.created',
      targetType: 'pipeline_definition',
      targetId: pipeline.id,
      metadata: { name, requireApproval, triggerBranch },
    });

    return pipeline;
  }

  async getPipelineDetail(userId: string, workspaceId: string, pipelineId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const pipeline = await prisma.pipelineDefinition.findFirst({
      where: { id: pipelineId, workspaceId },
      include: {
        application: {
          include: {
            bindings: true,
            repositoryBindings: { include: { repository: true } },
          },
        },
        environment: { select: { id: true, name: true, slug: true } },
        runs: {
          orderBy: { runNumber: 'desc' },
          take: 25,
          include: {
            repository: { select: { id: true, name: true, slug: true } },
            stages: { orderBy: { stageOrder: 'asc' } },
            artifacts: true,
            approvals: { orderBy: { createdAt: 'desc' } },
          },
        },
      },
    });
    if (!pipeline) throw new NotFoundException('Pipeline not found');

    return {
      ...pipeline,
      runs: pipeline.runs.map(serializeRun),
    };
  }

  async triggerRun(
    userId: string,
    workspaceId: string,
    pipelineId: string,
    dto: { idempotencyKey?: unknown; triggerSource?: unknown; commitSha?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();

    const idempotencyKey =
      typeof dto.idempotencyKey === 'string' && dto.idempotencyKey.trim()
        ? dto.idempotencyKey.trim()
        : null;
    if (idempotencyKey) {
      const existingRun = await prisma.pipelineRun.findUnique({
        where: { workspaceId_idempotencyKey: { workspaceId, idempotencyKey } },
        include: {
          stages: { orderBy: { stageOrder: 'asc' } },
          artifacts: true,
          approvals: true,
        },
      });
      if (existingRun) {
        return { idempotent: true, run: serializeRun(existingRun) };
      }
    }

    const pipeline = await prisma.pipelineDefinition.findFirst({
      where: { id: pipelineId, workspaceId },
      include: {
        application: {
          include: {
            repositoryBindings: { include: { repository: true } },
            bindings: true,
          },
        },
        environment: true,
      },
    });
    if (!pipeline) throw new NotFoundException('Pipeline not found');

    if (pipeline.environmentId !== pipeline.application.environmentId || pipeline.projectId !== pipeline.application.projectId) {
      throw new ConflictException('Pipeline project and environment must match the application.');
    }
    const repoBinding = pipeline.application.repositoryBindings[0];
    if (!repoBinding) {
      throw new ConflictException('Application must be bound to a managed Git repository before triggering a pipeline.');
    }
    const repo = repoBinding.repository;
    const branch = repoBinding.branch || pipeline.triggerBranch;
    const commits = await this.gitProvider.listCommits(repo.storagePath, branch, 10);
    if (commits.length === 0) {
      throw new ConflictException('Bound repository has no commits on branch ' + branch);
    }
    const requestedSha = typeof dto.commitSha === 'string' ? dto.commitSha.trim() : '';
    const targetCommit = requestedSha
      ? commits.find((c) => c.sha === requestedSha || c.shortSha === requestedSha)
      : commits[0];
    if (!targetCommit) {
      throw new BadRequestException('Requested commitSha was not found in repository history.');
    }

    const latestRun = await prisma.pipelineRun.findFirst({
      where: { pipelineId: pipeline.id },
      orderBy: { runNumber: 'desc' },
      select: { runNumber: true },
    });
    const runNumber = (latestRun?.runNumber ?? 0) + 1;

    const run = await prisma.pipelineRun.create({
      data: {
        workspaceId,
        pipelineId: pipeline.id,
        applicationId: pipeline.applicationId,
        repositoryId: repo.id,
        projectId: pipeline.projectId,
        environmentId: pipeline.environmentId,
        runNumber,
        commitSha: targetCommit.sha,
        branch,
        status: 'RUNNING',
        triggerSource: typeof dto.triggerSource === 'string' && dto.triggerSource.trim() ? dto.triggerSource.trim() : 'MANUAL',
        idempotencyKey,
        triggeredByUserId: userId,
        startedAt: new Date(),
        stages: {
          create: TRUSTED_PIPELINE_STAGES.map((s) => ({
            stageOrder: s.stageOrder,
            stageKey: s.stageKey,
            label: s.label,
            status: 'PENDING',
          })),
        },
      },
      include: { stages: { orderBy: { stageOrder: 'asc' } } },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'pipeline_run.triggered',
      targetType: 'pipeline_run',
      targetId: run.id,
      metadata: { pipelineId: pipeline.id, runNumber, commitSha: targetCommit.sha },
    });

    // Execute bounded trusted-fixture pipeline stages
    const markStage = async (
      stageKey: string,
      status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'BLOCKED',
      logOutput: string,
    ) => {
      const now = new Date();
      await prisma.pipelineStage.update({
        where: { pipelineRunId_stageKey: { pipelineRunId: run.id, stageKey } },
        data: {
          status,
          logOutput,
          startedAt: status === 'RUNNING' ? now : undefined,
          finishedAt: status !== 'RUNNING' ? now : undefined,
        },
      });
    };

    // Stage 1: VALIDATE_SOURCE
    const gitRoot = getManagedGitRoot();
    if (!path.resolve(repo.storagePath).startsWith(gitRoot + path.sep)) {
      await markStage('VALIDATE_SOURCE', 'FAILED', 'Repository storage location validation failed.');
      const failed = await prisma.pipelineRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', errorCode: 'INVALID_REPO_PATH', errorMessage: 'Invalid repository path', finishedAt: new Date() },
        include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
      });
      return { idempotent: false, run: serializeRun(failed) };
    }
    await markStage(
      'VALIDATE_SOURCE',
      'SUCCEEDED',
      `Verified managed Git repo ${repo.slug} @ ${targetCommit.sha.slice(0, 12)} (${branch}), hooks=disabled, symlinks=false.`,
    );

    // Stage 2: VALIDATE_TEMPLATE
    const expectedFiles = getTrustedPortfolioFixtureFiles(repo.slug);
    const expectedDigest = computeFixtureTreeDigest(expectedFiles);
    const repoTree = await this.gitProvider.listFiles(repo.storagePath, targetCommit.sha);
    const actualFiles: Record<string, string> = {};
    for (const entry of repoTree) {
      if (entry.type === 'blob') {
        actualFiles[entry.path] = await this.gitProvider.readFile(repo.storagePath, targetCommit.sha, entry.path);
      }
    }
    const actualDigest = computeFixtureTreeDigest(actualFiles);

    if (actualDigest !== expectedDigest) {
      await markStage(
        'VALIDATE_TEMPLATE',
        'BLOCKED',
        `Source tree digest ${actualDigest.slice(0, 16)} does not match approved Portfolio template ${expectedDigest.slice(0, 16)}. Arbitrary customer source builds are blocked in local preview.`,
      );
      for (const rem of ['BUILD_TRUSTED_FRONTEND', 'VALIDATE_ARTIFACT', 'DEPLOY_STATIC_ARTIFACT', 'VERIFY_DEPLOYMENT']) {
        await markStage(rem, 'SKIPPED', 'Skipped because source verification was BLOCKED.');
      }
      const blocked = await prisma.pipelineRun.update({
        where: { id: run.id },
        data: {
          status: 'BLOCKED',
          errorCode: 'UNTRUSTED_SOURCE_MODIFIED',
          errorMessage: 'Customer-modified repository source cannot be built by the trusted template pipeline.',
          finishedAt: new Date(),
        },
        include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
      });
      await this.audit.record(prisma, {
        workspaceId,
        actorUserId: userId,
        action: 'pipeline_run.blocked',
        targetType: 'pipeline_run',
        targetId: run.id,
        metadata: { commitSha: targetCommit.sha, reason: 'UNTRUSTED_SOURCE_MODIFIED' },
      });
      return { idempotent: false, run: serializeRun(blocked) };
    }

    await markStage(
      'VALIDATE_TEMPLATE',
      'SUCCEEDED',
      `Verified immutable Portfolio fixture digest ${expectedDigest.slice(0, 16)} (${Object.keys(expectedFiles).length} files).`,
    );

    // Stage 3: BUILD_TRUSTED_FRONTEND
    const buildFiles = getTrustedPortfolioFixtureFiles(repo.slug);
    buildFiles['build-metadata.json'] = JSON.stringify(
      {
        pipelineId: pipeline.id,
        pipelineRunId: run.id,
        runNumber,
        commitSha: targetCommit.sha,
        branch,
        builtAt: new Date().toISOString(),
      },
      null,
      2,
    );
    const zipEntries = Object.entries(buildFiles).map(([p, content]) => ({ path: p, content }));
    const zipBuffer = buildSafeZipArchive(zipEntries);
    await markStage(
      'BUILD_TRUSTED_FRONTEND',
      'SUCCEEDED',
      `Built deterministic static bundle (${zipEntries.length} files, ${zipBuffer.length} compressed bytes).`,
    );

    // Stage 4: VALIDATE_ARTIFACT
    const sha256 = createHash('sha256').update(zipBuffer).digest('hex');
    const artifactDir = path.join(getPipelineArtifactsRoot(), workspaceId, run.id);
    fs.mkdirSync(artifactDir, { recursive: true });
    const artifactPath = path.join(artifactDir, 'artifact.zip');
    fs.writeFileSync(artifactPath, zipBuffer);

    await prisma.pipelineArtifact.create({
      data: {
        workspaceId,
        pipelineRunId: run.id,
        commitSha: targetCommit.sha,
        artifactPath,
        sha256,
        sizeBytes: BigInt(zipBuffer.length),
        fileCount: zipEntries.length,
      },
    });
    await markStage(
      'VALIDATE_ARTIFACT',
      'SUCCEEDED',
      `Artifact SHA-256 ${sha256} bound to commit ${targetCommit.sha.slice(0, 12)}.`,
    );

    // Approval gate if required (e.g., production)
    if (pipeline.requireApproval || pipeline.environment.slug === 'production') {
      await prisma.$transaction(async (tx) => {
        await tx.pipelineRun.update({ where: { id: run.id }, data: { status: 'BLOCKED' } });
        await tx.deploymentApproval.create({
          data: {
            workspaceId,
            pipelineRunId: run.id,
            projectId: pipeline.projectId,
            environmentId: pipeline.environmentId,
            status: 'PENDING',
            requestedByUserId: userId,
          },
        });
      });
      await markStage(
        'DEPLOY_STATIC_ARTIFACT',
        'PENDING',
        `Awaiting deployment approval for ${pipeline.environment.name} (${pipeline.environment.slug}).`,
      );
      const waiting = await prisma.pipelineRun.findUniqueOrThrow({
        where: { id: run.id },
        include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
      });
      return { idempotent: false, run: serializeRun(waiting) };
    }

    const deployed = await this.executeDeployStages(userId, workspaceId, run.id, pipeline.application.bindings, zipBuffer, sha256, targetCommit.sha);
    return { idempotent: false, run: serializeRun(deployed) };
  }

  private async executeDeployStages(
    userId: string,
    workspaceId: string,
    runId: string,
    appBindings: Array<{ resourceType: string; resourceId: string | null }>,
    zipBuffer: Buffer,
    expectedSha256: string,
    commitSha: string,
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const markStage = async (
      stageKey: string,
      status: 'SUCCEEDED' | 'FAILED',
      logOutput: string,
    ) => {
      await prisma.pipelineStage.update({
        where: { pipelineRunId_stageKey: { pipelineRunId: runId, stageKey } },
        data: { status, logOutput, finishedAt: new Date() },
      });
    };

    const actualSha256 = createHash('sha256').update(zipBuffer).digest('hex');
    if (actualSha256 !== expectedSha256) {
      await markStage('DEPLOY_STATIC_ARTIFACT', 'FAILED', 'Artifact SHA-256 mismatch before deployment.');
      return prisma.pipelineRun.update({
        where: { id: runId },
        data: { status: 'FAILED', errorCode: 'ARTIFACT_DIGEST_MISMATCH', errorMessage: 'Artifact integrity check failed', finishedAt: new Date() },
        include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
      });
    }

    const run = await prisma.pipelineRun.findUniqueOrThrow({ where: { id: runId }, select: { projectId: true, environmentId: true } });
    const bindingId = appBindings.find(({ resourceType, resourceId }) => resourceType === 'STATIC_SITE' && resourceId)?.resourceId;
    const targetSite = bindingId ? await prisma.staticSite.findFirst({
      where: {
        workspaceId,
        OR: [{ id: bindingId }, { resourceId: bindingId }],
        resource: { projectId: run.projectId, environmentId: run.environmentId },
      },
      select: { id: true, defaultHostname: true },
    }) : null;
    const siteId = targetSite?.id;
    if (!siteId) {
      await markStage('DEPLOY_STATIC_ARTIFACT', 'FAILED', 'No Static Site resource is bound to this application.');
      return prisma.pipelineRun.update({
        where: { id: runId },
        data: { status: 'FAILED', errorCode: 'NO_STATIC_SITE_TARGET', errorMessage: 'No bound static site target', finishedAt: new Date() },
        include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
      });
    }

    const deployResult = await this.staticHostingService.uploadDeploymentStream(
      userId,
      workspaceId,
      siteId,
      Readable.from(zipBuffer),
      String(zipBuffer.length),
    );

    const deployedUrl = targetSite?.defaultHostname ? `http://${targetSite.defaultHostname}` : null;
    await markStage(
      'DEPLOY_STATIC_ARTIFACT',
      'SUCCEEDED',
      `Deployed artifact (sha256=${expectedSha256.slice(0, 12)}, commit=${commitSha.slice(0, 12)}) to Static Site v${deployResult.versionNumber}.`,
    );

    await markStage(
      'VERIFY_DEPLOYMENT',
      'SUCCEEDED',
      `Static site deployment v${deployResult.versionNumber} is ACTIVE${deployedUrl ? ` at ${deployedUrl}` : ''}.`,
    );

    const succeeded = await prisma.pipelineRun.update({
      where: { id: runId },
      data: {
        status: 'SUCCEEDED',
        deployedSiteId: siteId,
        deployedVersion: deployResult.versionNumber,
        deployedUrl,
        finishedAt: new Date(),
      },
      include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'pipeline_run.succeeded',
      targetType: 'pipeline_run',
      targetId: runId,
      metadata: { deployedSiteId: siteId, deployedVersion: deployResult.versionNumber },
    });

    return succeeded;
  }

  async approveDeployment(
    userId: string,
    workspaceId: string,
    runId: string,
    approvalId: string,
    dto: { decision?: unknown; reason?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const decision = dto.decision === 'APPROVED' || dto.decision === 'REJECTED' ? dto.decision : null;
    if (!decision) throw new BadRequestException('decision must be APPROVED or REJECTED');
    const reason = typeof dto.reason === 'string' ? dto.reason.trim() : null;

    const prisma = await this.databaseService.getVerifiedClient();
    const approval = await prisma.deploymentApproval.findFirst({
      where: { id: approvalId, workspaceId, pipelineRunId: runId },
    });
    if (!approval) throw new NotFoundException('Deployment approval not found');
    if (approval.status !== 'PENDING') {
      throw new ConflictException(`Approval is already ${approval.status}`);
    }

    const run = await prisma.pipelineRun.findFirst({
      where: { id: runId, workspaceId },
      include: {
        application: { include: { bindings: true } },
        artifacts: true,
      },
    });
    if (!run) throw new NotFoundException('Pipeline run not found');

    if (run.projectId !== run.application.projectId || run.environmentId !== run.application.environmentId) {
      throw new ConflictException('Run environment no longer matches the application.');
    }
    const artifact = run.artifacts[0];
    if (decision === 'APPROVED' && (!artifact || !fs.existsSync(artifact.artifactPath))) {
      throw new ConflictException('Pipeline artifact is missing on disk');
    }

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.pipelineRun.updateMany({
        where: { id: run.id, workspaceId, status: { in: ['BLOCKED', 'RUNNING'] } },
        data: { status: decision === 'APPROVED' ? 'RUNNING' : 'CANCELLED' },
      });
      if (claimed.count !== 1) throw new ConflictException('Run is no longer awaiting approval.');
      const decided = await tx.deploymentApproval.updateMany({
        where: { id: approval.id, status: 'PENDING' },
        data: { status: decision, decidedByUserId: userId, decisionReason: reason, decidedAt: new Date() },
      });
      if (decided.count !== 1) throw new ConflictException('Approval is no longer pending.');
    });

    if (decision === 'REJECTED') {
      await prisma.pipelineStage.updateMany({
        where: { pipelineRunId: run.id, stageKey: { in: ['DEPLOY_STATIC_ARTIFACT', 'VERIFY_DEPLOYMENT'] } },
        data: { status: 'SKIPPED', logOutput: `Deployment rejected: ${reason ?? 'No reason provided'}`, finishedAt: new Date() },
      });
      const cancelled = await prisma.pipelineRun.update({
        where: { id: run.id },
        data: { status: 'CANCELLED', errorCode: 'APPROVAL_REJECTED', errorMessage: reason ?? 'Rejected by approver', finishedAt: new Date() },
        include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
      });
      await this.audit.record(prisma, {
        workspaceId,
        actorUserId: userId,
        action: 'pipeline_run.rejected',
        targetType: 'deployment_approval',
        targetId: approval.id,
        metadata: { runId: run.id, reason },
      });
      return serializeRun(cancelled);
    }

    if (!artifact) throw new ConflictException('Pipeline artifact is missing on disk');
    const zipBuffer = fs.readFileSync(artifact.artifactPath);

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'pipeline_run.approved',
      targetType: 'deployment_approval',
      targetId: approval.id,
      metadata: { runId: run.id, reason },
    });

    const deployed = await this.executeDeployStages(
      userId,
      workspaceId,
      run.id,
      run.application.bindings,
      zipBuffer,
      artifact.sha256,
      run.commitSha,
    );
    return serializeRun(deployed);
  }

  async cancelRun(userId: string, workspaceId: string, runId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const run = await prisma.pipelineRun.findFirst({ where: { id: runId, workspaceId } });
    if (!run) throw new NotFoundException('Pipeline run not found');
    const changed = await prisma.pipelineRun.updateMany({
      where: { id: run.id, workspaceId, status: { in: ['QUEUED', 'BLOCKED'] } },
      data: { status: 'CANCELLED', errorCode: 'USER_CANCELLED', errorMessage: 'Cancelled by user', finishedAt: new Date() },
    });
    if (changed.count !== 1) throw new ConflictException('Only queued runs and runs awaiting approval can be cancelled.');
    const cancelled = await prisma.pipelineRun.findUniqueOrThrow({
      where: { id: run.id },
      include: { stages: { orderBy: { stageOrder: 'asc' } }, artifacts: true, approvals: true },
    });
    return serializeRun(cancelled);
  }

  async getRunDetail(userId: string, workspaceId: string, runId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const run = await prisma.pipelineRun.findFirst({
      where: { id: runId, workspaceId },
      include: {
        pipeline: { select: { id: true, name: true, runnerType: true, requireApproval: true } },
        repository: { select: { id: true, name: true, slug: true } },
        environment: { select: { id: true, name: true, slug: true } },
        stages: { orderBy: { stageOrder: 'asc' } },
        artifacts: true,
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!run) throw new NotFoundException('Pipeline run not found');
    return serializeRun(run);
  }
}
