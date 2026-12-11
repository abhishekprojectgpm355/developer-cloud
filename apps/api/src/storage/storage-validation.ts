import { BadRequestException } from '@nestjs/common';

export const DEFAULT_MAX_UPLOAD_BYTES = 52_428_800; // 50 MiB

export const publicDownloadBucketFilter = {
  resource: { status: 'READY' as const },
  workspace: {
    status: 'ACTIVE' as const,
    OR: [
      { adminControl: null },
      { adminControl: { status: { not: 'SUSPENDED' as const } } },
    ],
  },
};

export function getMaxUploadBytes(): number {
  const raw = process.env.OBJECT_MAX_UPLOAD_BYTES;
  if (!raw) return DEFAULT_MAX_UPLOAD_BYTES;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }
  return Math.floor(parsed);
}

export function validateObjectKey(rawKey: unknown, allowTrailingSlash = false): string {
  if (typeof rawKey !== 'string') {
    throw new BadRequestException('Object key is required');
  }
  const key = rawKey.trim();
  if (!key || key.length > 512) {
    throw new BadRequestException('Object key must be between 1 and 512 characters');
  }
  if (key.startsWith('/')) {
    throw new BadRequestException('Object key must not start with "/"');
  }
  if (!allowTrailingSlash && key.endsWith('/')) {
    throw new BadRequestException('File object key must not end with "/"');
  }
  if (key.includes('\\') || key.includes('\0')) {
    throw new BadRequestException('Object key contains forbidden characters');
  }
  // Check control characters
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    if (code < 32 || code === 127) {
      throw new BadRequestException('Object key contains control characters');
    }
  }
  const segments = key.split('/');
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg === '.' || seg === '..') {
      throw new BadRequestException('Path traversal segments ("." or "..") are not allowed');
    }
    if (seg === '' && !(allowTrailingSlash && i === segments.length - 1)) {
      throw new BadRequestException('Object key must not contain empty path segments ("//")');
    }
  }
  return key;
}

export function sanitizeDownloadFilename(objectKey: string): string {
  const base = objectKey.split('/').pop() || 'download';
  return base.replace(/["\\\r\n;]/g, '_');
}
