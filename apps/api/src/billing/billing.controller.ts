import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { BillingCommercialService } from './billing-commercial.service';
import { BillingService } from './billing.service';

@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard)
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly commercialService: BillingCommercialService,
  ) {}

  @Get('usage/details')
  getUsageDetails(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Query('period') period?: string,
  ) {
    return this.billingService.getUsageDetails(workspaceId, req.authSession!.user.id, period);
  }

  @Get('billing/summary')
  getBillingSummary(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Query('period') period?: string,
  ) {
    return this.billingService.getBillingSummary(workspaceId, req.authSession!.user.id, period);
  }

  @Get('billing/statements')
  async getStatements(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Query('period') period?: string,
  ) {
    const summary = await this.billingService.getBillingSummary(
      workspaceId,
      req.authSession!.user.id,
      period,
    );
    return {
      workspaceId,
      currency: summary.estimate.currency,
      notice: summary.notice,
      statements: summary.statements,
    };
  }

  @Post('billing/statements/generate')
  generateDraftStatement(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: { period?: string },
  ) {
    return this.billingService.generateDraftStatement(
      workspaceId,
      req.authSession!.user.id,
      body?.period,
    );
  }

  @Put('billing/budget')
  updateBudget(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      monthlyBudgetMinor?: number | null;
      thresholdPercents?: number[];
      notifyInApp?: boolean;
    },
  ) {
    return this.billingService.updateBudgetConfig(workspaceId, req.authSession!.user.id, body);
  }

  @Post('billing/alerts/:alertId/ack')
  acknowledgeAlert(
    @Param('workspaceId') workspaceId: string,
    @Param('alertId') alertId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.billingService.acknowledgeAlert(workspaceId, req.authSession!.user.id, alertId);
  }

  @Post('billing/subscription/cancel')
  cancelSubscription(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: { reason?: string },
  ) {
    return this.billingService.cancelSubscriptionAtPeriodEnd(
      workspaceId,
      req.authSession!.user.id,
      body?.reason,
    );
  }

  @Get('billing/plans')
  listPlans(@Param('workspaceId') workspaceId: string, @Req() req: AuthenticatedRequest) {
    return this.commercialService.listCatalogPlans(workspaceId, req.authSession!.user.id);
  }

  @Get('billing/profile')
  getBillingProfile(@Param('workspaceId') workspaceId: string, @Req() req: AuthenticatedRequest) {
    return this.commercialService.getBillingProfile(workspaceId, req.authSession!.user.id);
  }

  @Put('billing/profile')
  upsertBillingProfile(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      legalName: string;
      contactEmail: string;
      billingAddressLine1?: string;
      city?: string;
      state?: string;
      postalCode?: string;
      countryCode?: string;
      taxIdOptional?: string;
    },
  ) {
    return this.commercialService.upsertBillingProfile(workspaceId, req.authSession!.user.id, body);
  }

  @Get('billing/subscription/preview')
  previewPlanChange(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Query('planCode') planCode: string,
  ) {
    return this.commercialService.previewPlanChange(workspaceId, req.authSession!.user.id, planCode);
  }

  @Post('billing/subscription/change')
  requestPlanChange(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { targetPlanCode: string; idempotencyKey?: string; reason?: string },
  ) {
    return this.commercialService.requestPlanChange(workspaceId, req.authSession!.user.id, body);
  }

  @Get('billing/invoices')
  listInvoices(@Param('workspaceId') workspaceId: string, @Req() req: AuthenticatedRequest) {
    return this.commercialService.listInvoices(workspaceId, req.authSession!.user.id);
  }

  @Get('billing/invoices/:invoiceId')
  getInvoice(
    @Param('workspaceId') workspaceId: string,
    @Param('invoiceId') invoiceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.commercialService.getInvoice(workspaceId, req.authSession!.user.id, invoiceId);
  }

  @Post('billing/invoices/issue')
  issueInvoice(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: { idempotencyKey?: string },
  ) {
    return this.commercialService.issueInvoiceForPeriod(workspaceId, req.authSession!.user.id, {
      idempotencyKey: body?.idempotencyKey,
    });
  }

  @Get('billing/ledger')
  listLedger(@Param('workspaceId') workspaceId: string, @Req() req: AuthenticatedRequest) {
    return this.commercialService.listLedgerEntries(workspaceId, req.authSession!.user.id);
  }

  @Post('billing/checkout/sandbox')
  createSandboxCheckout(
    @Param('workspaceId') workspaceId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { invoiceId?: string; idempotencyKey?: string },
  ) {
    return this.commercialService.createSandboxCheckoutSession(
      workspaceId,
      req.authSession!.user.id,
      body,
    );
  }
}
