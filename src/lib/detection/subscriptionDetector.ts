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
