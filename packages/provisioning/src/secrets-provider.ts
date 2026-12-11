import { createHash } from 'node:crypto';
import { decryptScopedSecret, encryptScopedSecret } from './crypto';
import { ProvisioningError } from './types';

export const SECRETS_ENCRYPTION_ENV_KEY = 'SECRETS_MANAGER_ENCRYPTION_KEY';
export const SECRET_MAX_VALUE_BYTES = 64 * 1024;
export const SECRET_MAX_VERSIONS_PER_SECRET = 50;
export const SECRET_MAX_PER_WORKSPACE = 100;

const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;

export interface SecretCipherContext {
  workspaceId: string;
  environmentId: string;
  secretId: string;
  version: number;
}

export interface EncryptedSecretPayload {
  ciphertext: string;
  keyVersion: string;
  checksumSha256: string;
  backend: string;
}

export interface SecretsEngineProvider {
  readonly backendId: string;
  readonly keyVersion: string;
  encryptSecret(ctx: SecretCipherContext, plaintext: string): EncryptedSecretPayload;
  decryptSecret(ctx: SecretCipherContext, ciphertext: string): string;
}

export function buildSecretAadContext(ctx: SecretCipherContext): string {
  return `secret:${ctx.workspaceId}:${ctx.environmentId}:${ctx.secretId}:v${ctx.version}`;
}

export function validateSecretName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new ProvisioningError('INVALID_SECRET_NAME', 'Secret name must be a string', false);
  }
  const name = raw.trim();
  if (!SECRET_NAME_RE.test(name)) {
    throw new ProvisioningError(
      'INVALID_SECRET_NAME',
      'Secret name must start with a letter or underscore and contain 1-64 characters of A-Z, a-z, 0-9, _, ., -',
      false,
    );
  }
  return name;
}

export function validateSecretValue(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new ProvisioningError('INVALID_SECRET_VALUE', 'Secret value must be a non-empty string', false);
  }
  if (Buffer.byteLength(raw, 'utf8') > SECRET_MAX_VALUE_BYTES) {
    throw new ProvisioningError(
      'INVALID_SECRET_VALUE',
      `Secret value exceeds ${SECRET_MAX_VALUE_BYTES} byte limit`,
      false,
    );
  }
  return raw;
}

export class Aes256GcmSecretsEngineProvider implements SecretsEngineProvider {
  readonly backendId = 'AES_256_GCM_ENV_KEY';
  readonly keyVersion = 'v1';

  encryptSecret(ctx: SecretCipherContext, plaintext: string): EncryptedSecretPayload {
    const aad = buildSecretAadContext(ctx);
    const ciphertext = encryptScopedSecret(plaintext, SECRETS_ENCRYPTION_ENV_KEY, aad);
    // Checksum computed over ciphertext + AAD (never stores plaintext or plaintext digest)
    const checksumSha256 = createHash('sha256').update(`${aad}:${ciphertext}`).digest('hex');
    return {
      ciphertext,
      keyVersion: this.keyVersion,
      checksumSha256,
      backend: this.backendId,
    };
  }

  decryptSecret(ctx: SecretCipherContext, ciphertext: string): string {
    const aad = buildSecretAadContext(ctx);
    return decryptScopedSecret(ciphertext, SECRETS_ENCRYPTION_ENV_KEY, aad);
  }
}
