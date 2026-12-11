import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import {
  PlatformAdminGuard,
  PlatformRoles,
  type PlatformAdminRequest,
} from '../admin/platform-admin.guard';
import { BillingCommercialService } from './billing-commercial.service';
import { BillingService } from './billing.service';

@Controller('admin/billing')
@UseGuards(AuthGuard, PlatformAdminGuard)
export class AdminBillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly commercialService: BillingCommercialService,
  ) {}

  @Get('overview')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getOverview() {
    return this.billingService.getAdminBillingOverview();
  }

  @Post('pricing')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  createDraftPricing(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      code: string;
      planVersionId: string;
      currency?: string;
      monthlyBaseMinor?: number;
      isSyntheticFixture?: boolean;
      reason: string;
      rates?: Array<{
        metricId: string;
        serviceType?: string;
        unit: string;
        includedQuantity: string | number;
        unitPriceMinorNum: string | number;
        unitPriceMinorDen?: string | number;
        billingUnitStep?: string | number;
        isBillable?: boolean;
      }>;
    },
  ) {
    return this.billingService.createDraftPricingVersion(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('pricing/:pricingVersionId/activate')
  @PlatformRoles('PLATFORM_OWNER')
  activatePricing(
    @Req() req: PlatformAdminRequest,
    @Param('pricingVersionId') pricingVersionId: string,
    @Body() body: { reason: string; allowSyntheticLocal?: boolean },
  ) {
    return this.billingService.activatePricingVersion(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      pricingVersionId,
      body.reason,
      Boolean(body.allowSyntheticLocal),
    );
  }

  @Post('statements/:statementId/finalize')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  finalizeStatement(
    @Req() req: PlatformAdminRequest,
    @Param('statementId') statementId: string,
    @Body() body: { reason: string },
  ) {
    return this.billingService.finalizeStatement(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      statementId,
      body.reason,
    );
  }

  @Post('statements/:statementId/void')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  voidStatement(
    @Req() req: PlatformAdminRequest,
    @Param('statementId') statementId: string,
    @Body() body: { reason: string },
  ) {
    return this.billingService.voidStatement(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      statementId,
      body.reason,
    );
  }

  @Post('adjustments')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  createAdjustment(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      workspaceId: string;
      statementId?: string;
      period?: string;
      amountMinor: number;
      reason: string;
    },
  ) {
    return this.billingService.createBillingAdjustment(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Put('infra-costs')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  upsertInfraCost(
    @Req() req: PlatformAdminRequest,
    @Body() body: { category: string; monthlyCostMinor: number | null; notes?: string; reason: string },
  ) {
    return this.billingService.upsertInfraCostConfig(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Get('commercial')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getCommercialOverview() {
    return this.commercialService.getCommercialAdminOverview();
  }

  @Post('plans/version')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  createPlanVersion(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      planCode: string;
      maxTotalResources: number;
      quotasJson: Record<string, unknown>;
      monthlyBaseMinor: number;
      currency?: string;
      reason: string;
    },
  ) {
    return this.commercialService.createPlanVersion(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Put('plans/:planId/status')
  @PlatformRoles('PLATFORM_OWNER')
  updatePlanStatus(
    @Req() req: PlatformAdminRequest,
    @Param('planId') planId: string,
    @Body() body: { status: 'DRAFT' | 'ACTIVE' | 'RETIRED'; reason: string },
  ) {
    return this.commercialService.updatePlanStatus(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      planId,
      body.status,
      body.reason,
    );
  }

  @Post('invoices/:invoiceId/void')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  voidInvoice(
    @Req() req: PlatformAdminRequest,
    @Param('invoiceId') invoiceId: string,
    @Body() body: { reason: string },
  ) {
    return this.commercialService.voidInvoice(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      invoiceId,
      body.reason,
    );
  }

  @Post('ledger/adjustments')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  createLedgerAdjustment(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      workspaceId: string;
      invoiceId?: string;
      entryType: 'CREDIT_ADJUSTMENT' | 'DEBIT_ADJUSTMENT';
      amountMinor: number;
      reason: string;
    },
  ) {
    return this.commercialService.createLedgerAdjustment(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }
}
