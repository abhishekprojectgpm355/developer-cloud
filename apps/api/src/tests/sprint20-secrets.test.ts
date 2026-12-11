import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import {
  Aes256GcmSecretsEngineProvider,
  SECRETS_ENCRYPTION_ENV_KEY,
  validateSecretName,
} from '@cloud/provisioning';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';
import { SecretsService } from '../secrets/secrets.service';

test('SEC-20-01: AES-256-GCM binds AAD to tenant/env/secret/version, rejects tampering, and fails closed without key', () => {
  const prev = process.env[SECRETS_ENCRYPTION_ENV_KEY];
  process.env[SECRETS_ENCRYPTION_ENV_KEY] = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const engine = new Aes256GcmSecretsEngineProvider();
  const ctx = { workspaceId: 'ws_1', environmentId: 'env_1', secretId: 'sec_1', version: 1 };
  const enc = engine.encryptSecret(ctx, 'super-secret-value');
  assert.match(enc.ciphertext, /^v2:/);
  assert.equal(engine.decryptSecret(ctx, enc.ciphertext), 'super-secret-value');

  // Wrong environment AAD fails authentication tag check
  assert.throws(() =>
    engine.decryptSecret({ ...ctx, environmentId: 'env_prod' }, enc.ciphertext),
  );

  // Fail closed when key is missing
  delete process.env[SECRETS_ENCRYPTION_ENV_KEY];
  assert.throws(() => engine.encryptSecret(ctx, 'abc'), /required/);

  if (prev !== undefined) process.env[SECRETS_ENCRYPTION_ENV_KEY] = prev;
});

test('SEC-20-02: Secret name validator rejects whitespace and invalid prefixes', () => {
  assert.equal(validateSecretName('STRIPE_WEBHOOK_SECRET'), 'STRIPE_WEBHOOK_SECRET');
  assert.throws(() => validateSecretName('123BAD'), /start with a letter/);
  assert.throws(() => validateSecretName('BAD NAME'), /1-64 characters/);
});

test('SEC-20-03: VIEWER role is denied secret value retrieval and access denial is logged', async () => {
  let deniedLogged = false;
  const fakePrisma = {
    secret: {
      findFirst: async () => ({
        id: 'sec_1',
        workspaceId: 'ws_1',
        environmentId: 'env_1',
        status: 'ACTIVE',
        currentVersion: 1,
      }),
    },
    secretAccessLog: {
      create: async (args: { data: { action: string } }) => {
        if (args.data.action === 'DENIED') deniedLogged = true;
      },
    },
  };

  const svc = new SecretsService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'VIEWER' }) } as never,
    { record: async () => {} } as never,
  );

  await assert.rejects(
    () => svc.retrieveSecretValue('user_viewer', 'ws_1', 'sec_1'),
    ForbiddenException,
  );
  assert.equal(deniedLogged, true);
});

test('SEC-20-04: Cross-environment binding to container app is blocked', async () => {
  const fakePrisma = {
    secret: {
      findFirst: async () => ({
        id: 'sec_dev',
        workspaceId: 'ws_1',
        environmentId: 'env_dev',
        status: 'ACTIVE',
        currentVersion: 1,
      }),
    },
    containerApplication: {
      findFirst: async () => ({
        id: 'capp_prod',
        workspaceId: 'ws_1',
        environmentId: 'env_prod',
      }),
    },
  };

  const svc = new SecretsService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
  );

  await assert.rejects(
    () =>
      svc.bindSecretToTarget('user_1', 'ws_1', 'sec_dev', {
        targetType: 'CONTAINER_APP',
        targetId: 'capp_prod',
        envVarName: 'API_KEY',
      }),
    ForbiddenException,
  );
});

test('SEC-20-05: API key scopes separate metadata, retrieve, write, and session-only delete/revoke', () => {
  assert.deepEqual(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws_1/secrets'),
    { requiredScope: 'secrets:read' },
  );
  assert.deepEqual(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws_1/secrets/sec_1/retrieve'),
    { requiredScope: 'secrets:retrieve' },
  );
  assert.deepEqual(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws_1/secrets'),
    { requiredScope: 'secrets:write' },
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws_1/secrets/sec_1/revoke').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws_1/secrets/sec_1').sessionOnly,
    true,
  );
});
