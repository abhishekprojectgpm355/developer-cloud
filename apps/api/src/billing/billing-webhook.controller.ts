import {
  BadRequestException,
  Controller,
  Headers,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { BillingCommercialService } from './billing-commercial.service';

@Controller('billing/webhooks')
export class BillingWebhookController {
  constructor(private readonly commercialService: BillingCommercialService) {}

  @Post(':provider')
  handleWebhook(
    @Param('provider') provider: string,
    @Req() req: { rawBody?: Buffer },
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    if (!Buffer.isBuffer(req.rawBody) || req.rawBody.length === 0) {
      throw new BadRequestException('Payment webhooks require a raw JSON request body.');
    }
    let rawBody: string;
    try {
      // Keep any BOM in the signed text and reject invalid UTF-8 instead of replacing bytes.
      rawBody = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(req.rawBody);
    } catch {
      throw new BadRequestException('Payment webhook body must use valid UTF-8.');
    }
    return this.commercialService.handlePaymentWebhook(provider, rawBody, headers);
  }
}
