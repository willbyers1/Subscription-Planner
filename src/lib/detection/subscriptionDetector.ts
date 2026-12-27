import {
  BillingInterval,
  ConfidenceLevel,
  CurrencySummary,
  EvidenceItem,
  ExtractedLink,
  PriceChangeRecord,
  SubscriptionCandidate,
  SubscriptionStatus,
  ValueOrigin,
  WorkspaceOverrides,
} from '../../types/domain';
import { addIntervalToIsoDate, daysBetweenIsoDates } from '../parsers/dateAmountParser';
import { computeStableHash } from '../parsers/sanitize';

/**
 * Generates a conservative canonical grouping key for an EvidenceItem.
 * Respects manual merge/split overrides first, otherwise groups by normalized merchant + currency
 * so different currencies for the same merchant are never implicitly combined.
 */
export function getEvidenceGroupKey(
  item: EvidenceItem,
  overrides?: WorkspaceOverrides
): string {
  if (overrides?.evidenceGroupOverrides[item.id]) {
    return overrides.evidenceGroupOverrides[item.id];
  }
  if (item.manualGroupKey) {
    return item.manualGroupKey;
  }

  const merchantSlug = item.normalizedMerchant
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown-merchant';

  const currencyKey = (item.currency || 'UNSPECIFIED').toUpperCase();
  return `${merchantSlug}__${currencyKey}`;
}

/**
 * Infers a billing interval from spacing in days between chronological successful charges.
 */
export function inferIntervalFromDateSpacing(
  sortedDatesIso: string[]
): { interval: BillingInterval; explanation: string | null } {
  if (sortedDatesIso.length < 2) {
    return { interval: 'unknown', explanation: null };
  }

  const gaps: number[] = [];
  for (let i = 1; i < sortedDatesIso.length; i++) {
    const diff = daysBetweenIsoDates(sortedDatesIso[i - 1], sortedDatesIso[i]);
    if (diff > 0) {
      gaps.push(diff);
    }
  }

  if (gaps.length === 0) {
    return { interval: 'unknown', explanation: null };
  }

  const avgGap = gaps.reduce((acc, v) => acc + v, 0) / gaps.length;

  // Check consistency: all gaps should fall within the target window
  if (gaps.every((g) => g >= 6 && g <= 8)) {
    return {
      interval: 'weekly',
      explanation: `Charges spaced ~${Math.round(avgGap)} days apart across ${ sortedDatesIso.length } payments`,
    };
  }
  if (gaps.every((g) => g >= 27 && g <= 33)) {
    return {
      interval: 'monthly',
      explanation: `Charges spaced ~${Math.round(avgGap)} days apart across ${sortedDatesIso.length} payments`,
    };
  }
  if (gaps.every((g) => g >= 85 && g <= 96)) {
    return {
      interval: 'quarterly',
      explanation: `Charges spaced ~${Math.round(avgGap)} days apart (quarterly pattern)`,
    };
  }
  if (gaps.every((g) => g >= 175 && g <= 190)) {
    return {
      interval: 'semiannual',
      explanation: `Charges spaced ~${Math.round(avgGap)} days apart (6-month pattern)`,
    };
  }
  if (gaps.every((g) => g >= 355 && g <= 372)) {
    return {
      interval: 'annual',
      explanation: `Charges spaced ~${Math.round(avgGap)} days apart (annual pattern)`,
    };
  }

  return { interval: 'unknown', explanation: null };
}

/**
 * Computes monthly and annual cost estimates ONLY when amount and billing interval are supported.
 * Never combines currencies or uses implicit exchange rates.
 */
export function calculateCostEstimates(
  amount: number | null,
  interval: BillingInterval,
  currency: string | null
): {
  estimatedMonthlyCost: number | null;
  estimatedAnnualCost: number | null;
  notes: string[];
} {
  if (amount === null || amount <= 0 || !currency || interval === 'unknown') {
    return {
      estimatedMonthlyCost: null,
      estimatedAnnualCost: null,
      notes: [
        interval === 'unknown'
          ? 'Cost estimate unavailable: billing interval is not yet confirmed.'
          : 'Cost estimate unavailable: valid recurring amount or currency missing.',
      ],
    };
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  switch (interval) {
    case 'weekly':
      return {
        estimatedMonthlyCost: round2((amount * 52) / 12),
        estimatedAnnualCost: round2(amount * 52),
        notes: [
          `Estimated from ${currency} ${amount.toFixed(2)}/week (52 weeks/year; monthly average = annual ÷ 12).`,
        ],
      };
    case 'monthly':
      return {
        estimatedMonthlyCost: round2(amount),
        estimatedAnnualCost: round2(amount * 12),
        notes: [
          `Direct monthly charge of ${currency} ${amount.toFixed(2)}; annualized estimate = 12 × monthly charge.`,
        ],
      };
    case 'quarterly':
      return {
        estimatedMonthlyCost: round2(amount / 3),
        estimatedAnnualCost: round2(amount * 4),
        notes: [
          `Estimated from ${currency} ${amount.toFixed(2)}/quarter (monthly equivalent = quarter ÷ 3; annual = 4 × quarter).`,
        ],
      };
    case 'semiannual':
      return {
        estimatedMonthlyCost: round2(amount / 6),
        estimatedAnnualCost: round2(amount * 2),
        notes: [
          `Estimated from ${currency} ${amount.toFixed(2)} every 6 months (monthly equivalent = charge ÷ 6; annual = 2 × charge).`,
        ],
      };
    case 'annual':
      return {
        estimatedMonthlyCost: round2(amount / 12),
        estimatedAnnualCost: round2(amount),
        notes: [
          `Direct annual charge of ${currency} ${amount.toFixed(2)}; monthly estimate = annual ÷ 12.`,
        ],
      };
    default:
      return {
        estimatedMonthlyCost: null,
        estimatedAnnualCost: null,
        notes: [],
      };
  }
}

/**
 * Detects price changes across dated charges and explicit price-increase notices for the same subscription and currency.
 */
export function detectPriceChangesForGroup(
  items: EvidenceItem[],
  groupCurrency: string | null
): PriceChangeRecord[] {
  if (!groupCurrency) return [];
  const priceChanges: PriceChangeRecord[] = [];
  const seenPairs = new Set<string>();

  // 1. Check explicit price increase notices first (e.g. "increasing from $9.99 to $12.99")
  for (const item of items) {
    if (
      item.previousAmountMentioned !== null &&
      item.newAmountMentioned !== null &&
      item.previousAmountMentioned > 0 &&
      item.newAmountMentioned !== item.previousAmountMentioned &&
      (item.currency || groupCurrency) === groupCurrency
    ) {
      const oldAmt = item.previousAmountMentioned;
      const newAmt = item.newAmountMentioned;
      const absDiff = Math.round((newAmt - oldAmt) * 100) / 100;
      const pctDiff = Math.round(((newAmt - oldAmt) / oldAmt) * 10000) / 100;
      const key = `${oldAmt}->${newAmt}@${item.dateIso || item.id}`;
      if (!seenPairs.has(key)) {
        seenPairs.add(key);
        priceChanges.push({
          id: `pc_${computeStableHash(key)}`,
          oldAmount: oldAmt,
          newAmount: newAmt,
          currency: groupCurrency,
          absoluteChange: absDiff,
          percentageChange: pctDiff,
          oldDateIso: item.dateIso,
          newDateIso: item.explicitRenewalDateIso || item.dateIso,
          oldEvidenceId: item.id,
          newEvidenceId: item.id,
          oldSourceLabel: item.documentLabel,
          newSourceLabel: item.documentLabel,
          basis: 'explicit_price_notice',
          ambiguityFlags: [...item.ambiguityFlags],
        });
      }
    }
  }

  // 2. Compare chronological successful payments (and renewal notices with explicit amounts)
  const datedCharges = items
    .filter(
      (it) =>
        (it.classification === 'successful_payment' || it.classification === 'renewal_notice') &&
        it.amount !== null &&
        it.amount > 0 &&
        it.dateIso !== null &&
        it.currency === groupCurrency
    )
    .sort((a, b) => (a.dateIso! < b.dateIso! ? -1 : a.dateIso! > b.dateIso! ? 1 : 0));

