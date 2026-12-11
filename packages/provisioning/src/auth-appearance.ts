import { ProvisioningError } from './types';

export type AppearancePresetId =
  | 'devcloud-blue'
  | 'modern-minimal'
  | 'midnight-dark'
  | 'clean-light'
  | 'student-teal'
  | 'violet'
  | 'custom';

export type ButtonRadiusOption = 'sharp' | 'md' | 'lg' | 'full';
export type AppearanceModeOption = 'light' | 'dark' | 'system';
export type AppearanceLayoutOption = 'centered' | 'split';

export interface AuthAppearanceConfig {
  presetId: AppearancePresetId;
  appName: string;
  logoAssetId: string | null;
  faviconAssetId: string | null;
  primaryColor: string;
  backgroundColor: string;
  cardBackgroundColor: string;
  textColor: string;
  buttonRadius: ButtonRadiusOption;
  appearanceMode: AppearanceModeOption;
  layout: AppearanceLayoutOption;
  loginTitle: string;
  loginDescription: string;
  registerTitle: string;
  registerDescription: string;
  footerText: string;
  privacyPolicyUrl: string;
  termsOfServiceUrl: string;
}

export interface AppearancePreset {
  id: Exclude<AppearancePresetId, 'custom'>;
  name: string;
  description: string;
  config: Omit<AuthAppearanceConfig, 'appName' | 'logoAssetId' | 'faviconAssetId'>;
}

export const AUTH_APPEARANCE_PRESETS: AppearancePreset[] = [
  {
    id: 'devcloud-blue',
    name: 'Developer Cloud Blue',
    description: 'Deep slate surfaces with crisp electric blue actions.',
    config: {
      presetId: 'devcloud-blue',
      primaryColor: '#2563EB',
      backgroundColor: '#020617',
      cardBackgroundColor: '#0F172A',
      textColor: '#F8FAFC',
      buttonRadius: 'md',
      appearanceMode: 'dark',
      layout: 'centered',
      loginTitle: 'Sign in to your account',
      loginDescription: 'Enter your credentials to continue.',
      registerTitle: 'Create your account',
      registerDescription: 'Set up your account to get started.',
      footerText: 'Secured by Developer Cloud Auth',
      privacyPolicyUrl: '',
      termsOfServiceUrl: '',
    },
  },
  {
    id: 'modern-minimal',
    name: 'Modern Minimal',
    description: 'Neutral monochrome palette with high-contrast typography.',
    config: {
      presetId: 'modern-minimal',
      primaryColor: '#18181B',
      backgroundColor: '#FAFAFA',
      cardBackgroundColor: '#FFFFFF',
      textColor: '#09090B',
      buttonRadius: 'sharp',
      appearanceMode: 'light',
      layout: 'centered',
      loginTitle: 'Welcome back',
      loginDescription: 'Sign in to continue to your workspace.',
      registerTitle: 'Create account',
      registerDescription: 'Enter your details below to register.',
      footerText: '',
      privacyPolicyUrl: '',
      termsOfServiceUrl: '',
    },
  },
  {
    id: 'midnight-dark',
    name: 'Midnight Dark',
    description: 'High-contrast obsidian theme built for developer tools.',
    config: {
      presetId: 'midnight-dark',
      primaryColor: '#38BDF8',
      backgroundColor: '#030712',
      cardBackgroundColor: '#111827',
      textColor: '#F9FAFB',
      buttonRadius: 'lg',
      appearanceMode: 'dark',
      layout: 'split',
      loginTitle: 'Developer Sign In',
      loginDescription: 'Authenticate to access your console and APIs.',
      registerTitle: 'Join the Platform',
      registerDescription: 'Create an account in seconds.',
      footerText: 'Protected OIDC Authentication',
      privacyPolicyUrl: '',
      termsOfServiceUrl: '',
    },
  },
  {
    id: 'clean-light',
    name: 'Clean Light',
    description: 'Airy daylight surface with accessible indigo accents.',
    config: {
      presetId: 'clean-light',
      primaryColor: '#4F46E5',
      backgroundColor: '#F8FAFC',
      cardBackgroundColor: '#FFFFFF',
      textColor: '#0F172A',
      buttonRadius: 'md',
      appearanceMode: 'light',
      layout: 'centered',
      loginTitle: 'Sign in',
      loginDescription: 'Access your account securely.',
      registerTitle: 'Register',
      registerDescription: 'Create a new account.',
      footerText: '',
      privacyPolicyUrl: '',
      termsOfServiceUrl: '',
    },
  },
  {
    id: 'student-teal',
    name: 'Student Teal',
    description: 'Focused academic teal accent on deep slate cards.',
    config: {
      presetId: 'student-teal',
      primaryColor: '#0D9488',
      backgroundColor: '#020617',
      cardBackgroundColor: '#0F172A',
      textColor: '#F8FAFC',
      buttonRadius: 'lg',
      appearanceMode: 'dark',
      layout: 'split',
      loginTitle: 'Welcome back',
      loginDescription: 'Sign in to access your projects and study notes.',
      registerTitle: 'Create your StudentHub account',
      registerDescription: 'Organize courses, notes, and private files.',
      footerText: 'StudentHub Identity',
      privacyPolicyUrl: '',
      termsOfServiceUrl: '',
    },
  },
  {
    id: 'violet',
    name: 'Violet',
    description: 'Expressive violet accent with soft dark slate contrast.',
    config: {
      presetId: 'violet',
      primaryColor: '#7C3AED',
      backgroundColor: '#09090B',
      cardBackgroundColor: '#18181B',
      textColor: '#FAFAFA',
      buttonRadius: 'full',
      appearanceMode: 'dark',
      layout: 'centered',
      loginTitle: 'Sign in',
      loginDescription: 'Welcome back. Please enter your details.',
      registerTitle: 'Get started',
      registerDescription: 'Create your account to continue.',
      footerText: '',
      privacyPolicyUrl: '',
      termsOfServiceUrl: '',
    },
  },
];

export function defaultAuthAppearance(appName = 'Developer Cloud App'): AuthAppearanceConfig {
  return {
    ...AUTH_APPEARANCE_PRESETS[0].config,
    appName: sanitizePlainText(appName, 60) || 'Developer Cloud App',
    logoAssetId: null,
    faviconAssetId: null,
  };
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const UNSAFE_TEXT_RE = /[<>`]|javascript:|data:|vbscript:|expression\s*\(/i;

function sanitizePlainText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (UNSAFE_TEXT_RE.test(trimmed)) {
    throw new ProvisioningError(
      'INVALID_APPEARANCE_TEXT',
      'Text fields must not contain HTML tags, backticks, or script expressions.',
      false,
    );
  }
  return trimmed.slice(0, maxLen);
}

function validateHexColor(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !HEX_COLOR_RE.test(raw.trim())) {
    throw new ProvisioningError(
      'INVALID_APPEARANCE_COLOR',
      `${field} must be a valid #RRGGBB hex color.`,
      false,
    );
  }
  return raw.trim().toUpperCase();
}

function validateOptionalPolicyUrl(raw: unknown, field: string): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new ProvisioningError('INVALID_APPEARANCE_URL', `${field} must be a string.`, false);
  }
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 300 || UNSAFE_TEXT_RE.test(trimmed)) {
    throw new ProvisioningError('INVALID_APPEARANCE_URL', `${field} is invalid.`, false);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProvisioningError('INVALID_APPEARANCE_URL', `${field} must be a valid URL.`, false);
  }
  const isProd = process.env.NODE_ENV === 'production';
  const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && (isProd || parsed.protocol !== 'http:' || !isLocal)) {
    throw new ProvisioningError(
      'INVALID_APPEARANCE_URL',
      `${field} must use https:// (or http://127.0.0.1 / http://localhost in development).`,
      false,
    );
  }
  return parsed.toString();
}

function validateAssetId(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{4,64}$/.test(raw.trim())) {
    throw new ProvisioningError('INVALID_ASSET_ID', 'Invalid branding asset identifier.', false);
  }
  return raw.trim();
}

export function validateAuthAppearanceConfig(
  raw: unknown,
  fallbackAppName = 'Developer Cloud App',
): AuthAppearanceConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ProvisioningError('INVALID_APPEARANCE', 'Appearance configuration must be an object.', false);
  }
  const obj = raw as Record<string, unknown>;
  const defaults = defaultAuthAppearance(fallbackAppName);

  const validPresets = new Set<AppearancePresetId>([
    'devcloud-blue',
    'modern-minimal',
    'midnight-dark',
    'clean-light',
    'student-teal',
    'violet',
    'custom',
  ]);
  const presetId =
    typeof obj.presetId === 'string' && validPresets.has(obj.presetId as AppearancePresetId)
      ? (obj.presetId as AppearancePresetId)
      : 'custom';

  const appName = sanitizePlainText(obj.appName ?? defaults.appName, 60);
  if (!appName) {
    throw new ProvisioningError('INVALID_APPEARANCE_TEXT', 'Application display name is required.', false);
  }

  const buttonRadius: ButtonRadiusOption =
    obj.buttonRadius === 'sharp' ||
    obj.buttonRadius === 'md' ||
    obj.buttonRadius === 'lg' ||
    obj.buttonRadius === 'full'
      ? obj.buttonRadius
      : defaults.buttonRadius;

  const appearanceMode: AppearanceModeOption =
    obj.appearanceMode === 'light' ||
    obj.appearanceMode === 'dark' ||
    obj.appearanceMode === 'system'
      ? obj.appearanceMode
      : defaults.appearanceMode;

  const layout: AppearanceLayoutOption =
    obj.layout === 'centered' || obj.layout === 'split' ? obj.layout : defaults.layout;

  const loginTitle = sanitizePlainText(obj.loginTitle ?? defaults.loginTitle, 80);
  if (!loginTitle) {
    throw new ProvisioningError('INVALID_APPEARANCE_TEXT', 'Login title is required.', false);
  }
  const registerTitle = sanitizePlainText(obj.registerTitle ?? defaults.registerTitle, 80);
  if (!registerTitle) {
    throw new ProvisioningError('INVALID_APPEARANCE_TEXT', 'Registration title is required.', false);
  }

  return {
    presetId,
    appName,
    logoAssetId: validateAssetId(obj.logoAssetId),
    faviconAssetId: validateAssetId(obj.faviconAssetId),
    primaryColor: validateHexColor(obj.primaryColor ?? defaults.primaryColor, 'primaryColor'),
    backgroundColor: validateHexColor(obj.backgroundColor ?? defaults.backgroundColor, 'backgroundColor'),
    cardBackgroundColor: validateHexColor(
      obj.cardBackgroundColor ?? defaults.cardBackgroundColor,
      'cardBackgroundColor',
    ),
    textColor: validateHexColor(obj.textColor ?? defaults.textColor, 'textColor'),
    buttonRadius,
    appearanceMode,
    layout,
    loginTitle,
    loginDescription: sanitizePlainText(obj.loginDescription ?? defaults.loginDescription, 200),
    registerTitle,
    registerDescription: sanitizePlainText(obj.registerDescription ?? defaults.registerDescription, 200),
    footerText: sanitizePlainText(obj.footerText ?? defaults.footerText, 120),
    privacyPolicyUrl: validateOptionalPolicyUrl(obj.privacyPolicyUrl, 'privacyPolicyUrl'),
    termsOfServiceUrl: validateOptionalPolicyUrl(obj.termsOfServiceUrl, 'termsOfServiceUrl'),
  };
}

export function buttonRadiusToPx(radius: ButtonRadiusOption): string {
  switch (radius) {
    case 'sharp':
      return '4px';
    case 'md':
      return '8px';
    case 'lg':
      return '12px';
    case 'full':
      return '9999px';
  }
}

export function buildKeycloakRealmAppearanceAttributes(
  config: AuthAppearanceConfig,
  publicApiBaseUrl: string,
  authInstanceId: string,
): Record<string, string> {
  const base = publicApiBaseUrl.replace(/\/+$/, '');
  return {
    dc_app_name: config.appName,
    dc_logo_url: config.logoAssetId
      ? `${base}/api/v1/public/auth-branding/${authInstanceId}/${config.logoAssetId}`
      : '',
    dc_favicon_url: config.faviconAssetId
      ? `${base}/api/v1/public/auth-branding/${authInstanceId}/${config.faviconAssetId}`
      : '',
    dc_primary_color: config.primaryColor,
    dc_bg_color: config.backgroundColor,
    dc_card_bg_color: config.cardBackgroundColor,
    dc_text_color: config.textColor,
    dc_button_radius: buttonRadiusToPx(config.buttonRadius),
    dc_appearance_mode: config.appearanceMode,
    dc_layout: config.layout,
    dc_login_title: config.loginTitle,
    dc_login_description: config.loginDescription,
    dc_register_title: config.registerTitle,
    dc_register_description: config.registerDescription,
    dc_footer_text: config.footerText,
    dc_privacy_url: config.privacyPolicyUrl,
    dc_terms_url: config.termsOfServiceUrl,
  };
}

/**
 * Validates PNG, JPEG, or WebP magic bytes and parses pixel dimensions.
 * Rejects SVG, HTML, executables, and oversized images.
 */
export function validateBrandingImageBuffer(
  buf: Buffer,
  declaredMime: string,
): { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; ext: 'png' | 'jpg' | 'webp'; width: number; height: number } {
  if (!buf || buf.length < 12) {
    throw new ProvisioningError('INVALID_IMAGE', 'Image file is empty or too small.', false);
  }
  if (buf.length > 512 * 1024) {
    throw new ProvisioningError('IMAGE_TOO_LARGE', 'Branding asset must be <= 512 KiB.', false);
  }

  // Reject SVG / HTML text prefixes
  const headText = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<svg') || headText.startsWith('<?xml') || headText.startsWith('<!doctype') || headText.startsWith('<html')) {
    throw new ProvisioningError('UNSUPPORTED_IMAGE_TYPE', 'SVG and HTML uploads are not permitted.', false);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16..23
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a &&
    buf.length >= 24
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assertImageDimensions(width, height);
    return { mimeType: 'image/png', ext: 'png', width, height };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const dims = parseJpegDimensions(buf);
    assertImageDimensions(dims.width, dims.height);
    return { mimeType: 'image/jpeg', ext: 'jpg', width: dims.width, height: dims.height };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP' &&
    buf.length >= 30
  ) {
    const dims = parseWebpDimensions(buf);
    assertImageDimensions(dims.width, dims.height);
    return { mimeType: 'image/webp', ext: 'webp', width: dims.width, height: dims.height };
  }

  throw new ProvisioningError(
    'UNSUPPORTED_IMAGE_TYPE',
    `Unsupported or malformed image (${declaredMime}). Allowed: PNG, JPEG, WebP.`,
    false,
  );
}

function assertImageDimensions(width: number, height: number): void {
  if (width < 16 || height < 16 || width > 2048 || height > 2048) {
    throw new ProvisioningError(
      'INVALID_IMAGE_DIMENSIONS',
      `Image dimensions must be between 16x16 and 2048x2048 (got ${width}x${height}).`,
      false,
    );
  }
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  throw new ProvisioningError('INVALID_IMAGE', 'Could not parse JPEG dimensions.', false);
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } {
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const b0 = buf[21];
    const b1 = buf[22];
    const b2 = buf[23];
    const b3 = buf[24];
    const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  throw new ProvisioningError('INVALID_IMAGE', 'Could not parse WebP dimensions.', false);
}
