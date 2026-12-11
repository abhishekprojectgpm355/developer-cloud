# Billing Architecture

## Integer Minor Units

All monetary values are stored and calculated in integer minor units (`paise` for `INR`). Floating-point arithmetic is never used for invoice totals or ledger entries.

## Models

- `BillingProfile` (`workspace_billing_profile`): Minimal billing contact and optional tax ID per workspace.
- `Invoice` (`billing_invoice`): Immutable issued invoice snapshots (`lineItemsSnapshot`, `billingProfileSnapshot`), marked `TEST — NOT A TAX INVOICE` when `isSandbox=true`.
- `BillingLedgerEntry` (`billing_ledger_entry`): Append-only financial ledger (`CHARGE`, `PAYMENT`, `CREDIT_ADJUSTMENT`, `DEBIT_ADJUSTMENT`, `REFUND`, `VOID_REVERSAL`). Entries are never mutated or deleted; reversals and admin adjustments append new entries.
- `BillingStatement` / `BillingLineItem` / `BillingAdjustment`: Period usage calculation and statement drafts.
