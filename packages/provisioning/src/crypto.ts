import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

function loadEncryptionKeyFromEnv(envName: string): Buffer {
  const raw = process.env[envName]?.trim();
  if (!raw) {
    throw new Error(`${envName} is required`);
  }
  const buf = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64');
  if (buf.length !== 32) {
    throw new Error(`${envName} must decode to 32 bytes`);
  }
  return buf;
}

function loadEncryptionKey(): Buffer {
  return loadEncryptionKeyFromEnv('CUSTOMER_CREDENTIAL_ENCRYPTION_KEY');
}

export function encryptScopedSecret(
  plaintext: string,
  envKeyName: string,
  aadContext: string,
): string {
  const key = loadEncryptionKeyFromEnv(envKeyName);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aadContext, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptScopedSecret(
  payload: string,
  envKeyName: string,
  aadContext: string,
): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v2') {
    throw new Error('Unsupported scoped encrypted secret format');
  }
  const key = loadEncryptionKeyFromEnv(envKeyName);
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aadContext, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function generateCustomerPassword(): string {
  return randomBytes(24).toString('base64url');
}

export function encryptCustomerPassword(plaintext: string): string {
  const key = loadEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptCustomerPassword(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted credential format');
  }
  const key = loadEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
