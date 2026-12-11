import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import {
  AUTH_APPEARANCE_PRESETS,
  KeycloakAdminClient,
  buildKeycloakRealmAppearanceAttributes,
  createSeaweedS3Client,
  defaultAuthAppearance,
  validateAuthAppearanceConfig,
  validateBrandingImageBuffer,
  type AuthAppearanceConfig,
} from '@cloud/provisioning';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

const BRANDING_BUCKET = process.env.AUTH_BRANDING_BUCKET ?? 'dc-auth-branding';

@Injectable()
export class AuthAppearanceService {
  private adminClientFactory: () => KeycloakAdminClient = () => new KeycloakAdminClient();
  private s3ClientFactory: () => S3Client = () => createSeaweedS3Client();
  private bucketEnsured = false;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly auditService: AuditService,
  ) {}

  setAdminClientFactoryForTesting(factory: () => KeycloakAdminClient): void {
    this.adminClientFactory = factory;
  }

  setS3ClientFactoryForTesting(factory: () => S3Client): void {
    this.s3ClientFactory = factory;
  }

  private getPublicApiBaseUrl(): string {
    return (process.env.PUBLIC_API_BASE_URL ?? process.env.API_PUBLIC_URL ?? 'http://127.0.0.1:4000').replace(
      /\/+$/,
      '',
    );
  }

  private async resolveInstance(workspaceId: string, instanceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const instance = await prisma.authInstance.findFirst({
      where: {
        workspaceId,
        OR: [{ id: instanceId }, { resourceId: instanceId }],
      },
      include: { resource: true },
    });
    if (!instance || instance.resource.deletedAt) {
      throw new NotFoundException('Authentication instance not found');
    }
    return instance;
  }

  private async assertAssetsOwned(
    workspaceId: string,
    authInstanceId: string,
    config: AuthAppearanceConfig,
  ): Promise<void> {
    const ids = [config.logoAssetId, config.faviconAssetId].filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    );
    if (ids.length === 0) return;

    const prisma = await this.databaseService.getVerifiedClient();
    const found = await prisma.authBrandingAsset.findMany({
      where: {
        id: { in: ids },
        workspaceId,
        authInstanceId,
      },
      select: { id: true },
    });
    const foundSet = new Set(found.map((a) => a.id));
    for (const id of ids) {
      if (!foundSet.has(id)) {
        throw new BadRequestException(`Branding asset ${id} does not belong to this auth instance.`);
      }
    }
  }

  private async ensureBrandingBucket(s3: S3Client): Promise<void> {
    if (this.bucketEnsured) return;
    try {
      await s3.send(new HeadBucketCommand({ Bucket: BRANDING_BUCKET }));
      this.bucketEnsured = true;
    } catch {
      await s3.send(new CreateBucketCommand({ Bucket: BRANDING_BUCKET }));
      this.bucketEnsured = true;
    }
  }

  private async syncRealmAppearanceToKeycloak(
    realmName: string,
    authInstanceId: string,
    config: AuthAppearanceConfig,
  ): Promise<void> {
    const admin = this.adminClientFactory();
    const attributes = buildKeycloakRealmAppearanceAttributes(
      config,
      this.getPublicApiBaseUrl(),
      authInstanceId,
    );
    const res = await admin.request(`/admin/realms/${realmName}`, {
      method: 'PUT',
      body: JSON.stringify({
        loginTheme: 'devcloud-login',
        displayName: config.appName,
        attributes,
      }),
    });
    if (res.status < 200 || res.status >= 300) {
      throw new ConflictException(`Authentication appearance sync failed (${res.status})`);
    }
  }

  async getAppearance(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    const defaults = defaultAuthAppearance(instance.displayName);
    const published = instance.publishedAppearanceJson
      ? (instance.publishedAppearanceJson as unknown as AuthAppearanceConfig)
      : null;
    const draft = instance.draftAppearanceJson
      ? (instance.draftAppearanceJson as unknown as AuthAppearanceConfig)
      : (published ?? defaults);
    const previous = instance.previousAppearanceJson
      ? (instance.previousAppearanceJson as unknown as AuthAppearanceConfig)
      : null;

    return {
      instanceId: instance.id,
      realmName: instance.realmName,
      issuerUrl: instance.issuerUrl,
      defaultConfig: defaults,
      draftConfig: draft,
      publishedConfig: published,
      previousConfig: previous,
      version: instance.appearanceVersion,
      updatedAt: instance.appearanceUpdatedAt,
      presets: AUTH_APPEARANCE_PRESETS,
    };
  }

  async saveDraft(userId: string, workspaceId: string, instanceId: string, body: unknown) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveInstance(workspaceId, instanceId);

    let validated: AuthAppearanceConfig;
    try {
      validated = validateAuthAppearanceConfig(body, instance.displayName);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid appearance config');
    }
    await this.assertAssetsOwned(workspaceId, instance.id, validated);

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        draftAppearanceJson: validated as never,
        appearanceUpdatedAt: new Date(),
      },
    });

    return {
      draftConfig: validated,
      version: updated.appearanceVersion,
      updatedAt: updated.appearanceUpdatedAt,
    };
  }

  async restoreDefaults(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    const defaults = defaultAuthAppearance(instance.displayName);

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        draftAppearanceJson: defaults as never,
        appearanceUpdatedAt: new Date(),
      },
    });

    return {
      draftConfig: defaults,
      version: updated.appearanceVersion,
      updatedAt: updated.appearanceUpdatedAt,
    };
  }

  async publishAppearance(userId: string, workspaceId: string, instanceId: string, body?: unknown) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    if (instance.resource.status !== 'READY' || instance.resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${instance.resource.status})`);
    }

    const rawToPublish =
      body && typeof body === 'object' && Object.keys(body as object).length > 0
        ? body
        : (instance.draftAppearanceJson ?? defaultAuthAppearance(instance.displayName));

    let validated: AuthAppearanceConfig;
    try {
      validated = validateAuthAppearanceConfig(rawToPublish, instance.displayName);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid appearance config');
    }
    await this.assertAssetsOwned(workspaceId, instance.id, validated);

    // Sync to Keycloak FIRST; never mark published in DB if Keycloak fails.
    await this.syncRealmAppearanceToKeycloak(instance.realmName, instance.id, validated);

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        previousAppearanceJson: instance.publishedAppearanceJson ?? undefined,
        publishedAppearanceJson: validated as never,
        draftAppearanceJson: validated as never,
        appearanceVersion: { increment: 1 },
        appearanceUpdatedAt: new Date(),
      },
    });

    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'app_auth.appearance_published',
      targetType: 'AUTH_INSTANCE',
      targetId: instance.id,
      metadata: {
        version: updated.appearanceVersion,
        presetId: validated.presetId,
        appName: validated.appName,
      },
    });

    return {
      publishedConfig: validated,
      draftConfig: validated,
      version: updated.appearanceVersion,
      updatedAt: updated.appearanceUpdatedAt,
    };
  }

  async rollbackAppearance(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    if (!instance.previousAppearanceJson) {
      throw new ConflictException('No previous published appearance is available for rollback.');
    }
    if (instance.resource.status !== 'READY' || instance.resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${instance.resource.status})`);
    }

    const targetConfig = validateAuthAppearanceConfig(
      instance.previousAppearanceJson,
      instance.displayName,
    );
    await this.syncRealmAppearanceToKeycloak(instance.realmName, instance.id, targetConfig);

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        previousAppearanceJson: instance.publishedAppearanceJson ?? undefined,
        publishedAppearanceJson: targetConfig as never,
        draftAppearanceJson: targetConfig as never,
        appearanceVersion: { increment: 1 },
        appearanceUpdatedAt: new Date(),
      },
    });

    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'app_auth.appearance_rolled_back',
      targetType: 'AUTH_INSTANCE',
      targetId: instance.id,
      metadata: {
        version: updated.appearanceVersion,
        presetId: targetConfig.presetId,
      },
    });

    return {
      publishedConfig: targetConfig,
      draftConfig: targetConfig,
      version: updated.appearanceVersion,
      updatedAt: updated.appearanceUpdatedAt,
    };
  }

  async uploadBrandingAsset(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kindRaw: unknown,
    file: { buffer: Buffer; mimetype: string; size: number } | undefined,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveInstance(workspaceId, instanceId);

    const kind = kindRaw === 'FAVICON' ? 'FAVICON' : kindRaw === 'LOGO' ? 'LOGO' : null;
    if (!kind) {
      throw new BadRequestException('kind must be LOGO or FAVICON.');
    }
    if (!file || !file.buffer) {
      throw new BadRequestException('Image file is required.');
    }

    let validated: { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; ext: 'png' | 'jpg' | 'webp'; width: number; height: number };
    try {
      validated = validateBrandingImageBuffer(file.buffer, file.mimetype);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid branding image');
    }

    const assetId = `ast_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const objectKey = `branding/${workspaceId}/${instance.id}/${assetId}.${validated.ext}`;

    const s3 = this.s3ClientFactory();
    await this.ensureBrandingBucket(s3);
    await s3.send(
      new PutObjectCommand({
        Bucket: BRANDING_BUCKET,
        Key: objectKey,
        Body: file.buffer,
        ContentType: validated.mimeType,
      }),
    );

    const prisma = await this.databaseService.getVerifiedClient();
    const created = await prisma.authBrandingAsset.create({
      data: {
        id: assetId,
        workspaceId,
        authInstanceId: instance.id,
        kind,
        objectKey,
        mimeType: validated.mimeType,
        sizeBytes: file.buffer.length,
        width: validated.width,
        height: validated.height,
      },
    });

    return {
      id: created.id,
      kind: created.kind,
      mimeType: created.mimeType,
      sizeBytes: created.sizeBytes,
      width: created.width,
      height: created.height,
    };
  }

  async getPublishedBrandingAsset(authInstanceId: string, assetId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const instance = await prisma.authInstance.findUnique({
      where: {
        id: authInstanceId,
        resource: { status: 'READY', deletedAt: null },
        workspace: {
          status: 'ACTIVE',
          OR: [{ adminControl: null }, { adminControl: { status: { not: 'SUSPENDED' } } }],
        },
      },
      select: { id: true, workspaceId: true, publishedAppearanceJson: true },
    });
    if (!instance || !instance.publishedAppearanceJson) {
      throw new NotFoundException('Published branding asset not found.');
    }
    const published = instance.publishedAppearanceJson as unknown as AuthAppearanceConfig;
    if (published.logoAssetId !== assetId && published.faviconAssetId !== assetId) {
      throw new NotFoundException('Branding asset is not published for this instance.');
    }

    const asset = await prisma.authBrandingAsset.findFirst({
      where: { id: assetId, authInstanceId: instance.id, workspaceId: instance.workspaceId },
    });
    if (!asset) {
      throw new NotFoundException('Branding asset not found.');
    }

    const s3 = this.s3ClientFactory();
    const obj = await s3.send(
      new GetObjectCommand({
        Bucket: BRANDING_BUCKET,
        Key: asset.objectKey,
      }),
    );
    const bytes = await obj.Body?.transformToByteArray();
    if (!bytes) {
      throw new NotFoundException('Branding asset object missing.');
    }

    return {
      mimeType: asset.mimeType,
      buffer: Buffer.from(bytes),
    };
  }
}
