const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const INTERNATIONAL_NAME_RE = /^[\p{L}\p{M}' .-]{1,80}$/u;

export type NameValidationResult =
  | { ok: true; value: string }
  | { ok: false; message: string };

/**
 * Validates and normalizes user/profile display names across registration and profile updates.
 */
export function validateAndNormalizeName(raw: unknown): NameValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, message: 'Full name is required.' };
  }
  if (CONTROL_CHARS_RE.test(raw)) {
    return { ok: false, message: 'Full name contains invalid control characters.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: 'Full name is required and cannot be blank.' };
  }
  if (trimmed.length > 80) {
    return { ok: false, message: 'Full name must be 80 characters or fewer.' };
  }
  if (!INTERNATIONAL_NAME_RE.test(trimmed)) {
    return {
      ok: false,
      message: 'Full name may only contain letters, spaces, hyphens, apostrophes, or periods.',
    };
  }
  return { ok: true, value: trimmed };
}
