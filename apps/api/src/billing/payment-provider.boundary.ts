import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

/**
 * Payment Provider Boundary
 *
 * Provider-independent boundary for commercial checkout and verified webhook ingestion.
 * Sandbox payments require explicit opt-in outside production.
 */
export interface CheckoutSessionRequest {
  workspaceId: string;
  invoiceId?: string;
  planVersionId?: string;
  currency: string;
  amountMinor: number;
  idempotencyKey?: string;
}

export interface CheckoutSessionResult {
  provider: 'NONE' | 'SIMULATED_LOCAL';
  providerSessionId: string;
  status: 'UNAVAILABLE' | 'PENDING' | 'SIMULATED';
  checkoutUrl?: string;
  message: string;
}

export interface VerifiedWebhookEvent {
  provider: string;
  eventId: string;
  eventType: 'payment.succeeded' | 'payment.failed' | 'payment.refunded';
  providerSessionId: string;
  workspaceId?: string;
  invoiceId?: string;
  amountMinor?: number;
  currency?: string;
  occurredAt: Date;
}

export interface PaymentProviderAdapter {
  readonly providerName: string;
  createCheckoutSession(req: CheckoutSessionRequest): Promise<CheckoutSessionResult>;
  verifyAndParseWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    now?: Date,
  ): VerifiedWebhookEvent;
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

export class DisabledPaymentProviderAdapter implements PaymentProviderAdapter {
  readonly providerName = 'NONE';

  async createCheckoutSession(): Promise<CheckoutSessionResult> {
    return {
      provider: 'NONE',
      providerSessionId: `none_${randomUUID()}`,
      status: 'UNAVAILABLE',
      message: 'Real payment collection is not enabled (no external payment gateway configured).',
    };
  }

  verifyAndParseWebhook(): VerifiedWebhookEvent {
    throw new ServiceUnavailableException('Payment webhooks are disabled when no payment provider is configured.');
  }
}

function sandboxPaymentsEnabled(): boolean {
  if (process.env.PLATFORM_RELEASE_MODE === 'production' || process.env.NODE_ENV === 'production') return false;
  const settings = [process.env.SIMULATED_PAYMENTS_ENABLED, process.env.BILLING_SANDBOX_ADAPTER_ENABLED];
  return settings.every((setting) => setting === undefined || setting === 'true') && settings.includes('true');
}

export class LocalSandboxPaymentProviderAdapter implements PaymentProviderAdapter {
  readonly providerName = 'SIMULATED_LOCAL';

  private getWebhookSecret(): string {
    if (!sandboxPaymentsEnabled()) {
      throw new ServiceUnavailableException('Sandbox payments are disabled.');
    }
    const secret = process.env.PAYMENT_SANDBOX_WEBHOOK_SECRET?.trim();
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException('A sandbox webhook secret of at least 32 characters is required.');
    }
    return secret;
  }

  async createCheckoutSession(req: CheckoutSessionRequest): Promise<CheckoutSessionResult> {
    this.getWebhookSecret();
    const sessionId = `sim_sess_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    return {
      provider: 'SIMULATED_LOCAL',
      providerSessionId: sessionId,
      status: 'PENDING',
      checkoutUrl: `/dashboard/billing?sandboxSession=${encodeURIComponent(sessionId)}`,
      message:
        'Sandbox checkout session created. Subscription activates only upon verified webhook settlement.',
    };
  }

  signWebhookPayload(rawBody: string, timestampSec: number): string {
    const secret = this.getWebhookSecret();
    return createHmac('sha256', secret).update(`${timestampSec}.${rawBody}`).digest('hex');
  }

  verifyAndParseWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    now: Date = new Date(),
  ): VerifiedWebhookEvent {
    const secret = this.getWebhookSecret();
    const signature = readHeader(headers, 'x-devcloud-webhook-signature')?.trim();
    const tsHeader = readHeader(headers, 'x-devcloud-webhook-timestamp')?.trim();
    if (!signature || !tsHeader) {
      throw new UnauthorizedException('Missing webhook signature or timestamp headers.');
    }

    const tsSec = Number(tsHeader);
    if (!/^\d{1,12}$/.test(tsHeader) || !Number.isSafeInteger(tsSec)) {
      throw new UnauthorizedException('Invalid webhook timestamp.');
    }
    const nowSec = Math.floor(now.getTime() / 1000);
    if (Math.abs(nowSec - tsSec) > 300) {
      throw new UnauthorizedException('Webhook timestamp outside 300-second replay window.');
    }

    const expectedHex = createHmac('sha256', secret)
      .update(`${tsSec}.${rawBody}`)
      .digest('hex');
    const actualBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      throw new UnauthorizedException('Invalid webhook HMAC signature.');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new UnauthorizedException('Invalid JSON webhook payload.');
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new UnauthorizedException('Webhook payload must be a JSON object.');
    }
    const parsed = payload as Record<string, unknown>;

    const eventId = typeof parsed.eventId === 'string' ? parsed.eventId.trim() : '';
    const eventType = parsed.eventType as VerifiedWebhookEvent['eventType'];
    const providerSessionId =
      typeof parsed.providerSessionId === 'string' ? parsed.providerSessionId.trim() : '';
    if (
      !eventId ||
      !providerSessionId ||
      !['payment.succeeded', 'payment.failed', 'payment.refunded'].includes(eventType)
    ) {
      throw new UnauthorizedException('Webhook payload missing required event fields.');
    }

    return {
      provider: this.providerName,
      eventId,
      eventType,
      providerSessionId,
      workspaceId: typeof parsed.workspaceId === 'string' ? parsed.workspaceId : undefined,
      invoiceId: typeof parsed.invoiceId === 'string' ? parsed.invoiceId : undefined,
      amountMinor: typeof parsed.amountMinor === 'number' && Number.isSafeInteger(parsed.amountMinor) ? parsed.amountMinor : undefined,
      currency: typeof parsed.currency === 'string' ? parsed.currency : undefined,
      occurredAt: new Date(tsSec * 1000),
    };
  }
}

export function resolvePaymentProviderAdapter(): PaymentProviderAdapter {
  return sandboxPaymentsEnabled() ? new LocalSandboxPaymentProviderAdapter() : new DisabledPaymentProviderAdapter();
}
