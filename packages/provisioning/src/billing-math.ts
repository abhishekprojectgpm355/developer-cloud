/**
 * Exact BigInt rational arithmetic for billing calculations.
 * Never uses floating-point math for monetary amounts.
 */

export function getUtcBillingPeriod(referenceDate: Date = new Date()): {
  periodStart: Date;
  periodEnd: Date;
} {
  const year = referenceDate.getUTCFullYear();
  const month = referenceDate.getUTCMonth();
  const periodStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const periodEnd = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  return { periodStart, periodEnd };
}

/**
 * Computes integer minor currency units (e.g. paise for INR) from:
 * - billableQuantity (BigInt, >= 0)
 * - unitPriceMinorNum / unitPriceMinorDen (exact rational minor units per billingUnitStep)
 * - billingUnitStep (BigInt, >= 1)
 * Uses half-up BigInt rounding.
 */
export function computeLineAmountMinor(
  billableQuantity: bigint,
  unitPriceMinorNum: bigint,
  unitPriceMinorDen: bigint,
  billingUnitStep: bigint,
): number {
  if (billableQuantity <= 0n || unitPriceMinorNum <= 0n) {
    return 0;
  }
  if (unitPriceMinorDen <= 0n || billingUnitStep <= 0n) {
    throw new Error('Pricing denominator and billingUnitStep must be positive integers.');
  }
  const denominator = unitPriceMinorDen * billingUnitStep;
  const numerator = billableQuantity * unitPriceMinorNum;
  // Half-up rounding in BigInt
  const rounded = (numerator + denominator / 2n) / denominator;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Computed monetary amount exceeds safe integer range.');
  }
  return Number(rounded);
}

export function formatMinorCurrency(amountMinor: number, currency = 'INR'): string {
  const abs = Math.abs(amountMinor);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const sign = amountMinor < 0 ? '-' : '';
  return `${sign}${currency} ${whole}.${frac}`;
}
