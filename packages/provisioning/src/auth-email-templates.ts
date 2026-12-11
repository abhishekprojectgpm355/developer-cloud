export type EmailTemplateKind = 'verifyEmail' | 'passwordReset' | 'executeActions';

export interface AuthEmailTemplateItem {
  subject: string;
  heading: string;
  body: string;
  buttonLabel: string;
}

export interface AuthEmailTemplatesConfig {
  appName: string;
  primaryColor: string;
  backgroundColor: string;
  cardColor: string;
  textColor: string;
  footerText: string;
  verifyEmail: AuthEmailTemplateItem;
  passwordReset: AuthEmailTemplateItem;
  executeActions: AuthEmailTemplateItem;
}

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function cleanText(raw: unknown, fallback: string, maxLen: number, label: string): string {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.length > maxLen) {
    throw new Error(`${label} exceeds maximum length of ${maxLen} characters`);
  }
  if (/<[^>]*>/.test(trimmed) || /\$\{[^}]*\}|\<#|\<@/.test(trimmed)) {
    throw new Error(`${label} must not contain HTML tags or template expressions`);
  }
  return trimmed;
}

function cleanHex(raw: unknown, fallback: string, label: string): string {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string' || !HEX_RE.test(raw.trim())) {
    throw new Error(`${label} must be a valid #RRGGBB hex color`);
  }
  return raw.trim().toUpperCase();
}

export function defaultAuthEmailTemplates(appName = 'Developer Cloud Auth'): AuthEmailTemplatesConfig {
  return {
    appName,
    primaryColor: '#2563EB',
    backgroundColor: '#0F172A',
    cardColor: '#1E293B',
    textColor: '#F8FAFC',
    footerText: `Sent securely by ${appName}. Never share verification or reset links.`,
    verifyEmail: {
      subject: `Verify your ${appName} email`,
      heading: 'Verify your email address',
      body: `Confirm your email address to finish setting up your ${appName} account.`,
      buttonLabel: 'Verify Email',
    },
    passwordReset: {
      subject: `Reset your ${appName} password`,
      heading: 'Reset your password',
      body: `We received a request to reset your ${appName} password. Click below to choose a new password.`,
      buttonLabel: 'Reset Password',
    },
    executeActions: {
      subject: `Action required for your ${appName} account`,
      heading: 'Account action required',
      body: `Please complete the required security step on your ${appName} account.`,
      buttonLabel: 'Continue',
    },
  };
}

export function validateAuthEmailTemplatesConfig(
  raw: unknown,
  fallbackAppName = 'Developer Cloud Auth',
): AuthEmailTemplatesConfig {
  const defaults = defaultAuthEmailTemplates(fallbackAppName);
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<AuthEmailTemplatesConfig>;

  const validateItem = (
    item: Partial<AuthEmailTemplateItem> | undefined,
    def: AuthEmailTemplateItem,
    prefix: string,
  ): AuthEmailTemplateItem => ({
    subject: cleanText(item?.subject, def.subject, 120, `${prefix}.subject`),
    heading: cleanText(item?.heading, def.heading, 120, `${prefix}.heading`),
    body: cleanText(item?.body, def.body, 500, `${prefix}.body`),
    buttonLabel: cleanText(item?.buttonLabel, def.buttonLabel, 48, `${prefix}.buttonLabel`),
  });

  const appName = cleanText(input.appName, defaults.appName, 64, 'appName');

  return {
    appName,
    primaryColor: cleanHex(input.primaryColor, defaults.primaryColor, 'primaryColor'),
    backgroundColor: cleanHex(input.backgroundColor, defaults.backgroundColor, 'backgroundColor'),
    cardColor: cleanHex(input.cardColor, defaults.cardColor, 'cardColor'),
    textColor: cleanHex(input.textColor, defaults.textColor, 'textColor'),
    footerText: cleanText(input.footerText, defaults.footerText, 180, 'footerText'),
    verifyEmail: validateItem(input.verifyEmail, defaults.verifyEmail, 'verifyEmail'),
    passwordReset: validateItem(input.passwordReset, defaults.passwordReset, 'passwordReset'),
    executeActions: validateItem(input.executeActions, defaults.executeActions, 'executeActions'),
  };
}

export function buildKeycloakEmailRealmAttributes(
  config: AuthEmailTemplatesConfig,
  logoUrl?: string | null,
): Record<string, string> {
  return {
    dcEmailAppName: config.appName,
    dcEmailPrimaryColor: config.primaryColor,
    dcEmailBgColor: config.backgroundColor,
    dcEmailCardColor: config.cardColor,
    dcEmailTextColor: config.textColor,
    dcEmailFooterText: config.footerText,
    dcEmailLogoUrl: logoUrl ?? '',
    dcEmailVerifySubject: config.verifyEmail.subject,
    dcEmailVerifyHeading: config.verifyEmail.heading,
    dcEmailVerifyBody: config.verifyEmail.body,
    dcEmailVerifyButton: config.verifyEmail.buttonLabel,
    dcEmailResetSubject: config.passwordReset.subject,
    dcEmailResetHeading: config.passwordReset.heading,
    dcEmailResetBody: config.passwordReset.body,
    dcEmailResetButton: config.passwordReset.buttonLabel,
    dcEmailActionsSubject: config.executeActions.subject,
    dcEmailActionsHeading: config.executeActions.heading,
    dcEmailActionsBody: config.executeActions.body,
    dcEmailActionsButton: config.executeActions.buttonLabel,
  };
}
