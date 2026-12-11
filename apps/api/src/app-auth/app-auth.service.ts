import { keycloakUserSegment } from './keycloak-path';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  KeycloakAdminClient,
  KeycloakClientPayload,
  KeycloakUserRecord,
  decryptScopedSecret,
  encryptScopedSecret,
  validateRedirectUris,
  validateWebOrigins,
} from '@cloud/provisioning';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

@Injectable()
export class AppAuthService {
  private adminClientFactory: () => KeycloakAdminClient = () => new KeycloakAdminClient();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  setAdminClientFactoryForTesting(factory: () => KeycloakAdminClient): void {
    this.adminClientFactory = factory;
  }

  private async resolveAuthorizedInstance(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const instance = await prisma.authInstance.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrResourceId }, { resourceId: idOrResourceId }],
      },
      include: {
        clients: { orderBy: { createdAt: 'asc' } },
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

    if (instance) {
      return { instance, resource: instance.resource };
    }

    const resource = await prisma.resource.findFirst({
      where: { workspaceId, id: idOrResourceId, type: 'APP_AUTH' },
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
      throw new NotFoundException('Authentication instance not found');
    }

    return { instance: null, resource };
  }

  private serializeInstance(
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
    instance: {
      id: string;
      realmName: string;
      displayName: string;
      issuerUrl: string;
      discoveryUrl: string;
      jwksUrl: string;
      registrationAllowed: boolean;
      passwordMinLength: number;
      accessTokenLifespanSec: number;
      ssoSessionIdleSec: number;
      ssoSessionMaxSec: number;
      maxUsers: number;
      maxClients: number;
      observedUserCount: number;
      observedEnabledUsers: number;
      observedDisabledUsers: number;
      lastObservedAt: Date | null;
      clients?: Array<{
        id: string;
        clientId: string;
        name: string;
        clientType: string;
        redirectUris: unknown;
        webOrigins: unknown;
        secretVersion: number;
        lastRotatedAt: Date | null;
        createdAt: Date;
      }>;
    } | null,
  ) {
    return {
      id: instance?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      projectId: resource.projectId,
      environmentId: resource.environmentId,
      name: resource.name,
      slug: resource.slug,
      provider: resource.provider,
      isSimulation: resource.isSimulation,
      status: resource.status,
      realmName: instance?.realmName ?? null,
      displayName: instance?.displayName ?? resource.name,
      issuerUrl: instance?.issuerUrl ?? null,
      discoveryUrl: instance?.discoveryUrl ?? null,
      jwksUrl: instance?.jwksUrl ?? null,
      registrationAllowed: instance?.registrationAllowed ?? false,
      passwordMinLength: instance?.passwordMinLength ?? 12,
      accessTokenLifespanSec: instance?.accessTokenLifespanSec ?? 300,
      ssoSessionIdleSec: instance?.ssoSessionIdleSec ?? 1800,
      ssoSessionMaxSec: instance?.ssoSessionMaxSec ?? 36000,
      maxUsers: instance?.maxUsers ?? 100,
      maxClients: instance?.maxClients ?? 3,
      observedUserCount: instance?.observedUserCount ?? 0,
      observedEnabledUsers: instance?.observedEnabledUsers ?? 0,
      observedDisabledUsers: instance?.observedDisabledUsers ?? 0,
      lastObservedAt: instance?.lastObservedAt ?? null,
      clients: instance?.clients ?? [],
      environment: resource.environment ?? null,
      operations: resource.operations ?? [],
      errorCode: resource.errorCode,
      errorMessage: resource.errorMessage,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt,
    };
  }

  async listInstances(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: { workspaceId, type: 'APP_AUTH', status: { not: 'DELETED' } },
      include: {
        authInstance: { include: { clients: { orderBy: { createdAt: 'asc' } } } },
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

    return resources.map((r) => this.serializeInstance(r, r.authInstance));
  }

  async createInstance(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      slug?: unknown;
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

    const provider =
      typeof body.provider === 'string' && body.provider.trim()
        ? body.provider.trim().toUpperCase()
        : 'KEYCLOAK';

    return this.resourcesService.createResource(
      userId,
      workspaceId,
      body.projectId.trim(),
      body.environmentId.trim(),
      {
        name: body.name,
        slug: body.slug,
        type: 'APP_AUTH',
        provider,
        spec: {},
      },
      idempotencyKey,
    );
  }

  async getInstance(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    return {
      ...this.serializeInstance(resource, instance),
      isolationNotice:
        'Shared authentication runtime with logical tenant isolation (not a dedicated physical auth server).',
      quotaNotice:
        'Provisional development limits: 1 APP_AUTH instance, 3 clients, 100 users. Self-registration is disabled by default.',
    };
  }

  async updateInstanceSettings(
    userId: string,
    workspaceId: string,
    instanceId: string,
    body: {
      displayName?: unknown;
      registrationAllowed?: unknown;
      passwordMinLength?: unknown;
      accessTokenLifespanSec?: unknown;
      ssoSessionIdleSec?: unknown;
      ssoSessionMaxSec?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${resource.status})`);
    }

    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 80)
        : instance.displayName;
    const registrationAllowed =
      typeof body.registrationAllowed === 'boolean'
        ? body.registrationAllowed
        : instance.registrationAllowed;
    const passwordMinLength = clampInt(
      body.passwordMinLength,
      8,
      64,
      instance.passwordMinLength,
    );
    const accessTokenLifespanSec = clampInt(
      body.accessTokenLifespanSec,
      60,
      3600,
      instance.accessTokenLifespanSec,
    );
    const ssoSessionIdleSec = clampInt(
      body.ssoSessionIdleSec,
      300,
      86400,
      instance.ssoSessionIdleSec,
    );
    const ssoSessionMaxSec = clampInt(
      body.ssoSessionMaxSec,
      Math.max(600, ssoSessionIdleSec),
      86400,
      instance.ssoSessionMaxSec,
    );

    const admin = this.adminClientFactory();
    const res = await admin.request(`/admin/realms/${instance.realmName}`, {
      method: 'PUT',
      body: JSON.stringify({
        displayName,
        registrationAllowed,
        passwordPolicy: `length(${passwordMinLength})`,
        accessTokenLifespan: accessTokenLifespanSec,
        ssoSessionIdleTimeout: ssoSessionIdleSec,
        ssoSessionMaxLifespan: ssoSessionMaxSec,
      }),
    });
    if (res.status !== 204 && res.status !== 200) {
      throw new ConflictException(`Authentication provider failed to update settings (${res.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.authInstance.update({
        where: { id: instance.id },
        data: {
          displayName,
          registrationAllowed,
          passwordMinLength,
          accessTokenLifespanSec,
          ssoSessionIdleSec,
          ssoSessionMaxSec,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.settings_updated',
        targetType: 'auth_instance',
        targetId: instance.id,
        metadata: {
          registrationAllowed,
          passwordMinLength,
          accessTokenLifespanSec,
        },
      });
      return u;
    });

    return updated;
  }

  async listClients(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) return [];
    return instance.clients;
  }

  async createClient(
    userId: string,
    workspaceId: string,
    instanceId: string,
    body: {
      clientId?: unknown;
      name?: unknown;
      clientType?: unknown;
      redirectUris?: unknown;
      webOrigins?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${resource.status})`);
    }

    if (typeof body.clientId !== 'string' || !/^[a-z0-9][a-z0-9-_]{2,48}$/.test(body.clientId.trim())) {
      throw new BadRequestException(
        'clientId must be 3-49 lowercase alphanumeric, hyphen, or underscore characters',
      );
    }
    const clientId = body.clientId.trim();
    const name =
      typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : clientId;

    if (body.clientType !== 'PUBLIC_PKCE' && body.clientType !== 'CONFIDENTIAL') {
      throw new BadRequestException('clientType must be PUBLIC_PKCE or CONFIDENTIAL');
    }
    const clientType = body.clientType;

    const prisma = await this.databaseService.getVerifiedClient();
    const hostedSites = await prisma.staticSite.findMany({
      where: { workspaceId },
      select: { defaultHostname: true },
    });
    const allowedDevOrigins = new Set<string>();
    for (const s of hostedSites) {
      if (s.defaultHostname) {
        allowedDevOrigins.add(`http://${s.defaultHostname}:8088`);
        allowedDevOrigins.add(`https://${s.defaultHostname}:8443`);
      }
    }

    let redirectUris: string[];
    let webOrigins: string[];
    try {
      redirectUris = validateRedirectUris(body.redirectUris, { allowedDevOrigins });
      webOrigins = validateWebOrigins(body.webOrigins ?? [], { allowedDevOrigins });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid redirect URIs');
    }

    const currentCount = await prisma.authClient.count({
      where: { workspaceId, authInstanceId: instance.id },
    });
    if (currentCount >= instance.maxClients) {
      throw new ConflictException(
        `Client limit exceeded (${currentCount}/${instance.maxClients})`,
      );
    }

    const admin = this.adminClientFactory();
    const isPublic = clientType === 'PUBLIC_PKCE';
    const kcPayload: KeycloakClientPayload = {
      clientId,
      name,
      enabled: true,
      publicClient: isPublic,
      standardFlowEnabled: true,
      implicitFlowEnabled: false,
      directAccessGrantsEnabled: false,
      serviceAccountsEnabled: false,
      redirectUris,
      webOrigins,
      ...(isPublic ? { attributes: { 'pkce.code.challenge.method': 'S256' } } : {}),
    };

    const ccRes = await admin.request(`/admin/realms/${instance.realmName}/clients`, {
      method: 'POST',
      body: JSON.stringify(kcPayload),
    });
    if (ccRes.status === 409) {
      throw new ConflictException(`Client "${clientId}" already exists in this realm`);
    }
    if (ccRes.status !== 201) {
      throw new ConflictException(`Authentication provider failed to create client (${ccRes.status})`);
    }

    const lookup = await admin.request<Array<{ id: string; clientId: string }>>(
      `/admin/realms/${instance.realmName}/clients?clientId=${encodeURIComponent(clientId)}`,
    );
    const kcUuid = lookup.data?.[0]?.id;
    if (!kcUuid) {
      throw new ConflictException('Failed to resolve created authentication client');
    }

    let plainSecret: string | null = null;
    if (clientType === 'CONFIDENTIAL') {
      const secRes = await admin.request<{ value?: string }>(
        `/admin/realms/${instance.realmName}/clients/${kcUuid}/client-secret`,
      );
      plainSecret = secRes.data?.value ?? null;
    }

    const client = await prisma.$transaction(async (tx) => {
      const created = await tx.authClient.create({
        data: {
          workspaceId,
          authInstanceId: instance.id,
          clientId,
          keycloakClientUuid: kcUuid,
          name,
          clientType,
          redirectUris: redirectUris as never,
          webOrigins: webOrigins as never,
          secretVersion: 1,
        },
      });

      if (plainSecret) {
        const aad = `${workspaceId}:${created.clientId}:1`;
        await tx.authCredentialDelivery.create({
          data: {
            workspaceId,
            authClientId: created.id,
            secretVersion: 1,
            encryptedSecret: encryptScopedSecret(
              plainSecret,
              'AUTH_CLIENT_SECRET_ENCRYPTION_KEY',
              aad,
            ),
            expiresAt: new Date(Date.now() + 30 * 60 * 1000),
          },
        });
      }

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.client_created',
        targetType: 'auth_client',
        targetId: created.id,
        metadata: { clientId, clientType },
      });

      return created;
    });

    return client;
  }

  async updateClient(
    userId: string,
    workspaceId: string,
    instanceId: string,
    clientIdOrId: string,
    body: { name?: unknown; redirectUris?: unknown; webOrigins?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const [client, hostedSites] = await Promise.all([
      prisma.authClient.findFirst({
        where: {
          workspaceId,
          authInstanceId: instance.id,
          OR: [{ id: clientIdOrId }, { clientId: clientIdOrId }],
        },
      }),
      prisma.staticSite.findMany({
        where: { workspaceId },
        select: { defaultHostname: true },
      }),
    ]);
    if (!client) throw new NotFoundException('Auth client not found');

    const allowedDevOrigins = new Set<string>();
    for (const s of hostedSites) {
      if (s.defaultHostname) {
        allowedDevOrigins.add(`http://${s.defaultHostname}:8088`);
        allowedDevOrigins.add(`https://${s.defaultHostname}:8443`);
      }
    }

    let redirectUris: string[];
    let webOrigins: string[];
    try {
      redirectUris =
        body.redirectUris !== undefined
          ? validateRedirectUris(body.redirectUris, { allowedDevOrigins })
          : (client.redirectUris as string[]);
      webOrigins =
        body.webOrigins !== undefined
          ? validateWebOrigins(body.webOrigins, { allowedDevOrigins })
          : (client.webOrigins as string[]);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid URLs');
    }
    const name =
      typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : client.name;

    const admin = this.adminClientFactory();
    const kcRes = await admin.request(
      `/admin/realms/${instance.realmName}/clients/${client.keycloakClientUuid}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          id: client.keycloakClientUuid,
          clientId: client.clientId,
          name,
          publicClient: client.clientType === 'PUBLIC_PKCE',
          standardFlowEnabled: true,
          implicitFlowEnabled: false,
          directAccessGrantsEnabled: false,
          redirectUris,
          webOrigins,
        }),
      },
    );
    if (kcRes.status !== 204 && kcRes.status !== 200) {
      throw new ConflictException(`Authentication provider failed to update client (${kcRes.status})`);
    }

    return prisma.authClient.update({
      where: { id: client.id },
      data: {
        name,
        redirectUris: redirectUris as never,
        webOrigins: webOrigins as never,
      },
    });
  }

  async rotateClientSecret(
    userId: string,
    workspaceId: string,
    instanceId: string,
    clientIdOrId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const client = await prisma.authClient.findFirst({
      where: {
        workspaceId,
        authInstanceId: instance.id,
        OR: [{ id: clientIdOrId }, { clientId: clientIdOrId }],
      },
    });
    if (!client) throw new NotFoundException('Auth client not found');
    if (client.clientType !== 'CONFIDENTIAL') {
      throw new BadRequestException('Public PKCE clients do not have client secrets');
    }

    const admin = this.adminClientFactory();
    const rotRes = await admin.request<{ value?: string }>(
      `/admin/realms/${instance.realmName}/clients/${client.keycloakClientUuid}/client-secret`,
      { method: 'POST' },
    );
    const newSecret = rotRes.data?.value;
    if (!newSecret) {
      throw new ConflictException('Authentication provider did not return rotated client secret');
    }

    const nextVersion = client.secretVersion + 1;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.authClient.update({
        where: { id: client.id },
        data: { secretVersion: nextVersion, lastRotatedAt: new Date() },
      });
      await tx.authCredentialDelivery.updateMany({
        where: { workspaceId, authClientId: client.id, retrievedAt: null },
        data: { expiresAt: new Date() },
      });
      await tx.authCredentialDelivery.create({
        data: {
          workspaceId,
          authClientId: client.id,
          secretVersion: nextVersion,
          encryptedSecret: encryptScopedSecret(
            newSecret,
            'AUTH_CLIENT_SECRET_ENCRYPTION_KEY',
            `${workspaceId}:${client.clientId}:${nextVersion}`,
          ),
          expiresAt,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.client_secret_rotated',
        targetType: 'auth_client',
        targetId: client.id,
        metadata: { clientId: client.clientId, secretVersion: nextVersion },
      });
    });

    return { clientId: client.clientId, secretVersion: nextVersion, expiresAt };
  }

  async retrieveClientSecret(
    userId: string,
    workspaceId: string,
    instanceId: string,
    clientIdOrId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const client = await prisma.authClient.findFirst({
      where: {
        workspaceId,
        authInstanceId: instance.id,
        OR: [{ id: clientIdOrId }, { clientId: clientIdOrId }],
      },
    });
    if (!client) throw new NotFoundException('Auth client not found');
    if (client.clientType !== 'CONFIDENTIAL') {
      throw new BadRequestException('Public PKCE clients do not have client secrets');
    }

    const delivery = await prisma.$transaction(async (tx) => {
      const candidate = await tx.authCredentialDelivery.findFirst({
        where: {
          workspaceId,
          authClientId: client.id,
          secretVersion: client.secretVersion,
          retrievedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!candidate) {
        throw new ConflictException(
          'Client secret was already retrieved or expired. Rotate the secret to issue a new one.',
        );
      }
      const claimed = await tx.authCredentialDelivery.updateMany({
        where: { id: candidate.id, retrievedAt: null },
        data: { retrievedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Client secret was already retrieved');
      }
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.client_secret_retrieved',
        targetType: 'auth_client',
        targetId: client.id,
        metadata: { clientId: client.clientId, secretVersion: client.secretVersion },
      });
      return candidate;
    });

    const secret = decryptScopedSecret(
      delivery.encryptedSecret,
      'AUTH_CLIENT_SECRET_ENCRYPTION_KEY',
      `${workspaceId}:${client.clientId}:${client.secretVersion}`,
    );

    return {
      clientId: client.clientId,
      clientSecret: secret,
      secretVersion: client.secretVersion,
      oneTimeDelivery: true,
    };
  }

  async deleteClient(
    userId: string,
    workspaceId: string,
    instanceId: string,
    clientIdOrId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const prisma = await this.databaseService.getVerifiedClient();
    const client = await prisma.authClient.findFirst({
      where: {
        workspaceId,
        authInstanceId: instance.id,
        OR: [{ id: clientIdOrId }, { clientId: clientIdOrId }],
      },
    });
    if (!client) throw new NotFoundException('Auth client not found');

    const admin = this.adminClientFactory();
    await admin.request(
      `/admin/realms/${instance.realmName}/clients/${client.keycloakClientUuid}`,
      { method: 'DELETE' },
    );

    await prisma.$transaction(async (tx) => {
      await tx.authClient.delete({ where: { id: client.id } });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.client_deleted',
        targetType: 'auth_client',
        targetId: client.id,
        metadata: { clientId: client.clientId },
      });
    });

    return { deleted: true, clientId: client.clientId };
  }

  async listUsers(
    userId: string,
    workspaceId: string,
    instanceId: string,
    opts?: { search?: string; first?: number; max?: number },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${resource.status})`);
    }

    const first = Math.max(0, Math.floor(opts?.first ?? 0));
    const max = Math.min(50, Math.max(1, Math.floor(opts?.max ?? 25)));
    const qs = new URLSearchParams({ first: String(first), max: String(max) });
    if (opts?.search?.trim()) qs.set('search', opts.search.trim());

    const admin = this.adminClientFactory();
    let res: { status: number; data: KeycloakUserRecord[] | null };
    try {
      res = await admin.request<KeycloakUserRecord[]>(
        `/admin/realms/${instance.realmName}/users?${qs.toString()}`,
      );
    } catch {
      throw new ServiceUnavailableException(
        'Authentication directory is temporarily unavailable; please retry shortly.',
      );
    }
    if (res.status !== 200) {
      throw new ConflictException(`Failed to list authentication users (${res.status})`);
    }
    return (res.data ?? []).map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email ?? null,
      firstName: u.firstName ?? null,
      lastName: u.lastName ?? null,
      enabled: u.enabled,
      emailVerified: Boolean(u.emailVerified),
      createdTimestamp: u.createdTimestamp ?? null,
    }));
  }

  async createUser(
    userId: string,
    workspaceId: string,
    instanceId: string,
    body: {
      username?: unknown;
      email?: unknown;
      firstName?: unknown;
      lastName?: unknown;
      temporaryPassword?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${resource.status})`);
    }

    if (typeof body.username !== 'string' || !/^[a-zA-Z0-9._-]{3,50}$/.test(body.username.trim())) {
      throw new BadRequestException('Invalid username (3-50 chars, alphanumeric/._-)');
    }
    if (typeof body.email !== 'string' || !body.email.includes('@')) {
      throw new BadRequestException('Valid email is required');
    }
    if (
      typeof body.temporaryPassword !== 'string' ||
      body.temporaryPassword.length < instance.passwordMinLength
    ) {
      throw new BadRequestException(
        `Password must be at least ${instance.passwordMinLength} characters`,
      );
    }

    const admin = this.adminClientFactory();
    const countRes = await admin.request<number>(
      `/admin/realms/${instance.realmName}/users/count`,
    );
    const currentUsers = typeof countRes.data === 'number' ? countRes.data : 0;
    if (currentUsers >= instance.maxUsers) {
      throw new ConflictException(
        `Application user limit reached (${currentUsers}/${instance.maxUsers})`,
      );
    }

    const username = body.username.trim();
    const email = body.email.trim().toLowerCase();

    const createRes = await admin.request(`/admin/realms/${instance.realmName}/users`, {
      method: 'POST',
      body: JSON.stringify({
        username,
        email,
        firstName: typeof body.firstName === 'string' ? body.firstName.trim() : undefined,
        lastName: typeof body.lastName === 'string' ? body.lastName.trim() : undefined,
        enabled: true,
        emailVerified: false,
        credentials: [
          {
            type: 'password',
            value: body.temporaryPassword,
            temporary: false,
          },
        ],
      }),
    });

    if (createRes.status === 409) {
      throw new ConflictException('User with this username or email already exists');
    }
    if (createRes.status !== 201) {
      throw new ConflictException(`Authentication provider failed to create user (${createRes.status})`);
    }

    const lookup = await admin.request<KeycloakUserRecord[]>(
      `/admin/realms/${instance.realmName}/users?username=${encodeURIComponent(username)}&exact=true`,
    );
    const created = lookup.data?.[0];

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.user_created',
        targetType: 'auth_instance',
        targetId: instance.id,
        metadata: { username, kcUserId: created?.id ?? null },
      });
    });

    return created;
  }

  async setUserEnabled(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
    enabled: boolean,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const admin = this.adminClientFactory();
    const res = await admin.request(`/admin/realms/${instance.realmName}/users/${keycloakUserSegment(kcUserId)}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
    if (res.status !== 204 && res.status !== 200) {
      throw new ConflictException(`Failed to update user status (${res.status})`);
    }
    if (!enabled) {
      await admin.request(`/admin/realms/${instance.realmName}/users/${keycloakUserSegment(kcUserId)}/logout`, {
        method: 'POST',
      });
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: enabled ? 'app_auth.user_enabled' : 'app_auth.user_disabled',
        targetType: 'auth_instance',
        targetId: instance.id,
        metadata: { kcUserId },
      });
    });

    return { kcUserId, enabled };
  }

  async resetUserPassword(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
    newPassword: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    if (typeof newPassword !== 'string' || newPassword.length < instance.passwordMinLength) {
      throw new BadRequestException(
        `Password must be at least ${instance.passwordMinLength} characters`,
      );
    }

    const admin = this.adminClientFactory();
    const res = await admin.request(
      `/admin/realms/${instance.realmName}/users/${keycloakUserSegment(kcUserId)}/reset-password`,
      {
        method: 'PUT',
        body: JSON.stringify({ type: 'password', value: newPassword, temporary: false }),
      },
    );
    if (res.status !== 204 && res.status !== 200) {
      throw new ConflictException(`Failed to reset user password (${res.status})`);
    }
    const logout = await admin.request(
      `/admin/realms/${instance.realmName}/users/${keycloakUserSegment(kcUserId)}/logout`,
      { method: 'POST' },
    ).catch(() => null);
    if (logout?.status !== 204 && logout?.status !== 200) {
      throw new ServiceUnavailableException('Password changed, but existing sessions could not be revoked.');
    }
    return { reset: true };
  }

  async logoutUserSessions(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const admin = this.adminClientFactory();
    const res = await admin.request(
      `/admin/realms/${instance.realmName}/users/${keycloakUserSegment(kcUserId)}/logout`,
      { method: 'POST' },
    );
    if (res.status !== 204 && res.status !== 200) {
      throw new ConflictException(`Failed to revoke user sessions (${res.status})`);
    }
    return {
      revoked: true,
      note: 'Refresh tokens and SSO sessions revoked. Existing short-lived JWT access tokens remain valid until expiration.',
    };
  }

  async deleteUser(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { instance } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance) throw new NotFoundException('Authentication instance not found');

    const admin = this.adminClientFactory();
    const res = await admin.request(`/admin/realms/${instance.realmName}/users/${keycloakUserSegment(kcUserId)}`, {
      method: 'DELETE',
    });
    if (res.status !== 204 && res.status !== 404) {
      throw new ConflictException(`Failed to delete user (${res.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.user_deleted',
        targetType: 'auth_instance',
        targetId: instance.id,
        metadata: { kcUserId },
      });
    });

    return { deleted: true };
  }

  async getUsageObservations(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${resource.status})`);
    }

    const admin = this.adminClientFactory();
    const [allRes, enabledRes] = await Promise.all([
      admin.request<number>(`/admin/realms/${instance.realmName}/users/count`),
      admin.request<number>(`/admin/realms/${instance.realmName}/users/count?enabled=true`),
    ]);

    const total = typeof allRes.data === 'number' ? allRes.data : 0;
    const enabled = typeof enabledRes.data === 'number' ? enabledRes.data : 0;
    const disabled = Math.max(0, total - enabled);

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        observedUserCount: total,
        observedEnabledUsers: enabled,
        observedDisabledUsers: disabled,
        lastObservedAt: new Date(),
      },
    });

    return {
      instanceId: updated.id,
      userCount: updated.observedUserCount,
      enabledUsers: updated.observedEnabledUsers,
      disabledUsers: updated.observedDisabledUsers,
      maxUsers: updated.maxUsers,
      clientCount: instance.clients.length,
      maxClients: updated.maxClients,
      lastObservedAt: updated.lastObservedAt,
    };
  }

  async verifyAccessToken(
    userId: string,
    workspaceId: string,
    instanceId: string,
    token: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const { instance, resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (!instance || resource.status !== 'READY' || resource.isSimulation) {
      throw new ConflictException(`Authentication instance is not ready (${resource.status})`);
    }
    if (typeof token !== 'string' || !token.trim()) {
      throw new BadRequestException('Access token is required');
    }

    const jwks = createRemoteJWKSet(new URL(instance.jwksUrl));
    const { payload } = await jwtVerify(token.trim(), jwks, {
      issuer: instance.issuerUrl,
    });

    return {
      valid: true,
      sub: payload.sub ?? null,
      iss: payload.iss ?? null,
      aud: payload.aud ?? null,
      azp: (payload as { azp?: string }).azp ?? null,
      exp: payload.exp ?? null,
    };
  }

  async deleteInstance(
    userId: string,
    workspaceId: string,
    instanceId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { resource } = await this.resolveAuthorizedInstance(workspaceId, instanceId);
    if (
      typeof confirmName !== 'string' ||
      (confirmName.trim() !== resource.name && confirmName.trim() !== resource.slug)
    ) {
      throw new BadRequestException(
        `Confirmation name must match "${resource.name}" or "${resource.slug}"`,
      );
    }
    return this.resourcesService.deleteResource(userId, workspaceId, resource.id, idempotencyKey);
  }
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(val)));
}
