import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EXTERNAL_GIT_PROVIDERS_STATUS,
  getManagedGitRoot,
  LocalManagedGitProvider,
  validateExternalGitUrl,
} from '@cloud/provisioning';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AuditService } from '../workspaces/audit.service';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class RepositoriesService {
  private readonly gitProvider = new LocalManagedGitProvider();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  getProviderStatus() {
    return {
      activeProvider: this.gitProvider.providerType,
      displayName: 'Managed Git',
      externalProviders: EXTERNAL_GIT_PROVIDERS_STATUS.map((p) => ({
        provider: p.provider,
        configured: p.configured,
        enabled: p.enabled,
        reason: 'External Git providers are disabled in Local Preview.',
      })),
    };
  }

  async listRepositories(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const repos = await prisma.repository.findMany({
      where: { workspaceId },
      include: {
        bindings: {
          include: {
            application: { select: { id: true, name: true, slug: true, status: true } },
          },
        },
        _count: { select: { pipelineRuns: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      providerStatus: this.getProviderStatus(),
      repositories: repos,
    };
  }

  async createRepository(
    userId: string,
    workspaceId: string,
    dto: {
      name?: unknown;
      defaultBranch?: unknown;
      templateKey?: unknown;
      externalUrl?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (dto.externalUrl !== undefined && dto.externalUrl !== null && String(dto.externalUrl).trim() !== '') {
      const check = validateExternalGitUrl(String(dto.externalUrl));
      throw new BadRequestException(
        check.valid
          ? 'External Git providers (GitHub/GitLab/Gitea) are disabled in this local sandbox; use LOCAL_MANAGED_GIT.'
          : `External Git URL rejected: ${check.reason}`,
      );
    }

    const rawName = typeof dto.name === 'string' ? dto.name.trim() : '';
    if (!rawName || rawName.length < 2 || rawName.length > 60) {
      throw new BadRequestException('Repository name must be 2 to 60 characters.');
    }
    const slug = rawName
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)) {
      throw new BadRequestException('Repository slug must contain alphanumeric characters and hyphens.');
    }

    const defaultBranch =
      typeof dto.defaultBranch === 'string' && /^[a-zA-Z0-9._-]{1,32}$/.test(dto.defaultBranch.trim())
        ? dto.defaultBranch.trim()
        : 'main';
    const templateKey =
      typeof dto.templateKey === 'string' && dto.templateKey.trim() === 'portfolio-website'
        ? 'portfolio-website'
        : 'portfolio-website';

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.repository.findUnique({
      where: { workspaceId_slug: { workspaceId, slug } },
    });
    if (existing) {
      throw new ConflictException(`Repository "${slug}" already exists in this workspace.`);
    }

    const created = await prisma.repository.create({
      data: {
        workspaceId,
        name: rawName,
        slug,
        provider: 'LOCAL_MANAGED_GIT',
        defaultBranch,
        storagePath: 'PENDING',
        templateSourceKey: templateKey,
        createdByUserId: userId,
      },
    });

    try {
      const initialized = await this.gitProvider.initManagedRepository({
        workspaceId,
        repoId: created.id,
        repoSlug: slug,
        templateKey,
        defaultBranch,
      });

      const updated = await prisma.repository.update({
        where: { id: created.id },
        data: {
          storagePath: initialized.storagePath,
          headCommitSha: initialized.headCommitSha,
          headCommitMessage: initialized.headCommitMessage,
        },
        include: {
          bindings: {
            include: {
              application: { select: { id: true, name: true, slug: true, status: true } },
            },
          },
        },
      });

      await this.audit.record(prisma, {
        workspaceId,
        actorUserId: userId,
        action: 'repository.created',
        targetType: 'repository',
        targetId: updated.id,
        metadata: { slug, provider: 'LOCAL_MANAGED_GIT', headCommitSha: initialized.headCommitSha },
      });

      return updated;
    } catch (err) {
      await prisma.repository.delete({ where: { id: created.id } }).catch(() => {});
      throw err;
    }
  }

  async getRepositoryDetail(userId: string, workspaceId: string, repoId: string, branch?: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const repo = await prisma.repository.findFirst({
      where: { id: repoId, workspaceId },
      include: {
        bindings: {
          include: {
            application: { select: { id: true, name: true, slug: true, status: true, environmentId: true } },
          },
        },
      },
    });
    if (!repo) {
      throw new NotFoundException('Repository not found');
    }

    const targetBranch = branch && /^[a-zA-Z0-9._/-]{1,64}$/.test(branch) ? branch : repo.defaultBranch;
    const [branches, commits, files] = await Promise.all([
      this.gitProvider.listBranches(repo.storagePath, repo.defaultBranch),
      this.gitProvider.listCommits(repo.storagePath, targetBranch, 20),
      this.gitProvider.listFiles(repo.storagePath, targetBranch),
    ]);

    return {
      repository: repo,
      branches,
      commits,
      files,
      activeBranch: targetBranch,
    };
  }

  async readRepositoryFile(
    userId: string,
    workspaceId: string,
    repoId: string,
    filePath: string,
    ref?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const repo = await prisma.repository.findFirst({
      where: { id: repoId, workspaceId },
    });
    if (!repo) {
      throw new NotFoundException('Repository not found');
    }
    const targetRef = ref && /^[a-zA-Z0-9._/-]{1,64}$/.test(ref) ? ref : repo.defaultBranch;
    const content = await this.gitProvider.readFile(repo.storagePath, targetRef, filePath);
    return { path: filePath, ref: targetRef, content };
  }

  async bindApplication(
    userId: string,
    workspaceId: string,
    repoId: string,
    dto: { applicationId?: unknown; branch?: unknown; autoTrigger?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const applicationId = typeof dto.applicationId === 'string' ? dto.applicationId.trim() : '';
    if (!applicationId) {
      throw new BadRequestException('applicationId is required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const [repo, app] = await Promise.all([
      prisma.repository.findFirst({ where: { id: repoId, workspaceId } }),
      prisma.application.findFirst({ where: { id: applicationId, workspaceId } }),
    ]);
    if (!repo) throw new NotFoundException('Repository not found');
    if (!app) throw new NotFoundException('Application not found');

    const branch =
      typeof dto.branch === 'string' && /^[a-zA-Z0-9._-]{1,32}$/.test(dto.branch.trim())
        ? dto.branch.trim()
        : repo.defaultBranch;

    const binding = await prisma.applicationRepositoryBinding.upsert({
      where: { applicationId_repositoryId: { applicationId: app.id, repositoryId: repo.id } },
      update: { branch, autoTrigger: Boolean(dto.autoTrigger) },
      create: {
        workspaceId,
        applicationId: app.id,
        repositoryId: repo.id,
        branch,
        autoTrigger: Boolean(dto.autoTrigger),
      },
      include: {
        application: { select: { id: true, name: true, slug: true, status: true } },
      },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'repository.application_bound',
      targetType: 'application_repository_binding',
      targetId: binding.id,
      metadata: { repositoryId: repo.id, applicationId: app.id, branch },
    });

    return binding;
  }

  async unbindApplication(userId: string, workspaceId: string, repoId: string, bindingId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const binding = await prisma.applicationRepositoryBinding.findFirst({
      where: { id: bindingId, workspaceId, repositoryId: repoId },
    });
    if (!binding) throw new NotFoundException('Repository binding not found');

    await prisma.applicationRepositoryBinding.delete({ where: { id: binding.id } });
    return { unbound: true, bindingId: binding.id };
  }

  async commitFixtureChange(
    userId: string,
    workspaceId: string,
    repoId: string,
    dto: { relPath?: unknown; content?: unknown; message?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const repo = await prisma.repository.findFirst({ where: { id: repoId, workspaceId } });
    if (!repo) throw new NotFoundException('Repository not found');

    const relPath = typeof dto.relPath === 'string' ? dto.relPath.trim() : '';
    const content = typeof dto.content === 'string' ? dto.content : '';
    const message = typeof dto.message === 'string' && dto.message.trim() ? dto.message.trim() : 'chore: update repository file';
    if (!relPath) throw new BadRequestException('relPath is required');

    const res = await this.gitProvider.commitFileChange({
      storagePath: repo.storagePath,
      relPath,
      content,
      message,
    });

    await prisma.repository.update({
      where: { id: repo.id },
      data: { headCommitSha: res.commitSha, headCommitMessage: res.message },
    });

    return res;
  }

  async deleteRepository(userId: string, workspaceId: string, repoId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const repo = await prisma.repository.findFirst({ where: { id: repoId, workspaceId } });
    if (!repo) throw new NotFoundException('Repository not found');

    await prisma.repository.delete({ where: { id: repo.id } });

    const root = getManagedGitRoot();
    const resolved = path.resolve(repo.storagePath);
    if (resolved.startsWith(root + path.sep) && fs.existsSync(resolved)) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'repository.deleted',
      targetType: 'repository',
      targetId: repo.id,
      metadata: { slug: repo.slug },
    });

    return { deleted: true, repositoryId: repo.id };
  }
}
