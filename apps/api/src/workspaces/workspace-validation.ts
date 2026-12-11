import { BadRequestException } from '@nestjs/common';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateRequiredName(raw: unknown, label: string, min = 2, max = 80): string {
  if (typeof raw !== 'string') {
    throw new BadRequestException(`${label} must be a string.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new BadRequestException(`${label} must be between ${min} and ${max} characters.`);
  }
  return trimmed;
}

export function validateOptionalName(raw: unknown, label: string, min = 2, max = 80): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  return validateRequiredName(raw, label, min, max);
}

export function normalizeAndValidateSlug(rawSlug: unknown, fallbackName: string, label: string): string {
  let candidate: string;
  if (rawSlug === undefined || rawSlug === null || (typeof rawSlug === 'string' && rawSlug.trim() === '')) {
    candidate = fallbackName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (candidate.length < 2) {
      candidate = `${candidate || 'item'}-1`;
    }
  } else if (typeof rawSlug === 'string') {
    candidate = rawSlug.trim().toLowerCase();
  } else {
    throw new BadRequestException(`${label} slug must be a string.`);
  }

  if (candidate.length < 2 || candidate.length > 48 || !SLUG_REGEX.test(candidate)) {
    throw new BadRequestException(`${label} slug must be 2-48 lowercase alphanumeric characters or hyphens.`);
  }
  return candidate;
}

export function validateOptionalDescription(raw: unknown, max = 500): string | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new BadRequestException('Description must be a string or null.');
  }
  const trimmed = raw.trim();
  if (trimmed.length > max) {
    throw new BadRequestException(`Description must not exceed ${max} characters.`);
  }
  return trimmed.length === 0 ? null : trimmed;
}

export function validateLifecycleStatus(raw: unknown): 'ACTIVE' | 'ARCHIVED' | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw !== 'ACTIVE' && raw !== 'ARCHIVED') {
    throw new BadRequestException('Status must be ACTIVE or ARCHIVED.');
  }
  return raw;
}

export function isUniqueConstraintError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'P2002';
}
