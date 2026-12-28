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

  for (let i = 1; i < datedCharges.length; i++) {
    const prev = datedCharges[i - 1];
    const curr = datedCharges[i];
    if (prev.amount === null || curr.amount === null || prev.amount <= 0) continue;
    if (Math.abs(curr.amount - prev.amount) < 0.01) continue;

    const absDiff = Math.round((curr.amount - prev.amount) * 100) / 100;
    const pctDiff = Math.round(((curr.amount - prev.amount) / prev.amount) * 10000) / 100;
    const pairKey = `${prev.amount}->${curr.amount}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const combinedAmbiguity = Array.from(
      new Set([...prev.ambiguityFlags, ...curr.ambiguityFlags])
    );

    priceChanges.push({
      id: `pc_${computeStableHash(`${prev.id}_${curr.id}`)}`,
      oldAmount: prev.amount,
      newAmount: curr.amount,
      currency: groupCurrency,
      absoluteChange: absDiff,
      percentageChange: pctDiff,
      oldDateIso: prev.dateIso,
      newDateIso: curr.dateIso,
      oldEvidenceId: prev.id,
      newEvidenceId: curr.id,
      oldSourceLabel: prev.documentLabel,
      newSourceLabel: curr.documentLabel,
      basis: 'historical_charge_comparison',
      ambiguityFlags: combinedAmbiguity,
    });
  }

  return priceChanges;
}

/**
 * Builds explainable SubscriptionCandidate items from normalized EvidenceItems and user overrides.
 */
export function buildSubscriptionCandidates(
  evidenceItems: EvidenceItem[],
  overrides?: WorkspaceOverrides
): SubscriptionCandidate[] {
  // Filter out pure marketing unless manually assigned or grouped with actual billing items
  const groups = new Map<string, EvidenceItem[]>();

  for (const item of evidenceItems) {
    const key = getEvidenceGroupKey(item, overrides);
    const list = groups.get(key) || [];
    list.push(item);
    groups.set(key, list);
  }

  const candidates: SubscriptionCandidate[] = [];

  for (const [groupKey, rawGroupItems] of groups.entries()) {
    // Sort chronologically (earliest to latest; undated at the end)
    const items = [...rawGroupItems].sort((a, b) => {
      if (!a.dateIso && !b.dateIso) return 0;
      if (!a.dateIso) return 1;
      if (!b.dateIso) return -1;
      return a.dateIso < b.dateIso ? -1 : a.dateIso > b.dateIso ? 1 : 0;
    });

    const successfulPayments = items.filter((i) => i.classification === 'successful_payment');
    const renewalNotices = items.filter(
      (i) => i.classification === 'renewal_notice' || i.classification === 'price_increase_notice'
    );
    const trials = items.filter((i) => i.classification === 'trial_notice');
    const refunds = items.filter((i) => i.classification === 'refund');
    const failedPayments = items.filter((i) => i.classification === 'failed_payment');
    const oneTimePurchases = items.filter((i) => i.classification === 'one_time_purchase');
    const marketingItems = items.filter((i) => i.classification === 'marketing');

    // If a group consists strictly of marketing or unknown items with no subscription/trial/payment evidence, skip it
    if (
      successfulPayments.length === 0 &&
      renewalNotices.length === 0 &&
      trials.length === 0 &&
      refunds.length === 0 &&
      failedPayments.length === 0 &&
      oneTimePurchases.length === 0 &&
      marketingItems.length === items.length
    ) {
      continue;
    }

    const subId = `sub_${computeStableHash(groupKey)}`;
    const userEdit = overrides?.editsBySubscriptionId[subId];

    // Merchant display & raw variants
    const rawVariants = Array.from(new Set(items.map((i) => i.rawMerchant).filter(Boolean)));
    const defaultMerchant = items[items.length - 1].normalizedMerchant || 'Unknown Service';
    const displayMerchant = userEdit?.merchantName?.trim() || defaultMerchant;
    const merchantOrigin: ValueOrigin = userEdit?.merchantName ? 'user_edited' : 'source_fact';

    // Currency determination (single currency per groupKey by construction)
    const detectedCurrency =
      items.find((i) => i.currency !== null)?.currency || null;
    const currency = userEdit?.currency?.trim().toUpperCase() || detectedCurrency;
    const currencyOrigin: ValueOrigin = userEdit?.currency
      ? 'user_edited'
      : detectedCurrency
        ? 'source_fact'
        : 'unavailable';

    // Current amount determination: prefer latest price_increase_notice newAmount, or latest successful payment/renewal notice amount
    let detectedAmount: number | null = null;
    let amountOrigin: ValueOrigin = 'unavailable';

    const latestWithNewPrice = [...items]
      .reverse()
      .find((i) => i.newAmountMentioned !== null && i.newAmountMentioned > 0);

    const latestChargeOrRenewal = [...items]
      .reverse()
      .find(
        (i) =>
          (i.classification === 'successful_payment' ||
            i.classification === 'renewal_notice' ||
            i.classification === 'trial_notice') &&
          i.amount !== null &&
          i.amount > 0
      );

    if (userEdit?.amount !== undefined && userEdit.amount !== null) {
      detectedAmount = userEdit.amount;
      amountOrigin = 'user_edited';
    } else if (latestWithNewPrice && latestWithNewPrice.newAmountMentioned !== null) {
      detectedAmount = latestWithNewPrice.newAmountMentioned;
      amountOrigin = 'source_fact';
    } else if (latestChargeOrRenewal && latestChargeOrRenewal.amount !== null) {
      detectedAmount = latestChargeOrRenewal.amount;
      amountOrigin = 'source_fact';
    }

    // Billing interval determination:
    // 1. User edit
    // 2. Explicit text in evidence
    // 3. Date spacing across >= 2 successful payments
    let billingInterval: BillingInterval = 'unknown';
    let intervalOrigin: ValueOrigin = 'unavailable';
    let intervalExplanation = 'No billing interval stated or inferable from single document.';

    const explicitIntervalItem = [...items]
      .reverse()
      .find((i) => i.detectedInterval !== 'unknown');

    const datedPaymentIsos = Array.from(
      new Set(
        successfulPayments
          .map((p) => p.dateIso)
          .filter((d): d is string => d !== null)
      )
    ).sort();

    const spacingResult = inferIntervalFromDateSpacing(datedPaymentIsos);

    if (userEdit?.billingInterval) {
      billingInterval = userEdit.billingInterval;
      intervalOrigin = 'user_edited';
      intervalExplanation = `Manually set by user to ${userEdit.billingInterval}.`;
    } else if (explicitIntervalItem) {
      billingInterval = explicitIntervalItem.detectedInterval;
      intervalOrigin = 'source_fact';
      intervalExplanation = `Stated in source ("${explicitIntervalItem.intervalEvidenceText || explicitIntervalItem.detectedInterval}")${
        spacingResult.explanation ? ` and corroborated by ${spacingResult.explanation.toLowerCase()}` : ''
      }.`;
    } else if (spacingResult.interval !== 'unknown' && spacingResult.explanation) {
      billingInterval = spacingResult.interval;
      intervalOrigin = 'inferred';
      intervalExplanation = `Inferred from payment dates: ${spacingResult.explanation}.`;
    }

    // Confidence & Status Scoring (Deterministic & Explainable)
    // RULE: "One invoice alone must not be marked as a confirmed recurring subscription."
    // RULE: "Do not count refunds or failed payments as successful charges, and do not treat a trial reminder as proof that paid billing began."
    const confidenceSignals: string[] = [];
    let score = 0;

    if (successfulPayments.length >= 2) {
      score += 45;
      confidenceSignals.push(
        `${successfulPayments.length} successful paid charges recorded from ${displayMerchant}`
      );
    } else if (successfulPayments.length === 1) {
      score += 20;
      confidenceSignals.push(
        'Only 1 paid invoice/receipt on file (a single invoice alone is never auto-confirmed as recurring)'
      );
    }

    if (spacingResult.interval !== 'unknown' && spacingResult.explanation) {
      score += 30;
      confidenceSignals.push(spacingResult.explanation);
    }

    if (explicitIntervalItem) {
      score += 20;
      confidenceSignals.push(
        `Explicit recurring cadence wording found ("${explicitIntervalItem.intervalEvidenceText}")`
      );
    }

    if (renewalNotices.length > 0) {
      score += 20;
      confidenceSignals.push(
        `${renewalNotices.length} renewal or price-update notice(s) corroborating subscription status`
      );
    }

    if (items.some((i) => i.explicitRenewalDateIso !== null)) {
      score += 15;
      confidenceSignals.push(
        'Explicit next billing / renewal date stated in source documentation'
      );
    }

    if (trials.length > 0 && successfulPayments.length === 0) {
      score = Math.min(score + 25, 48);
      confidenceSignals.push(
        'Free trial notice detected without subsequent paid charge confirmation yet'
      );
    }

    if (refunds.length > 0) {
      confidenceSignals.push(
        `${refunds.length} refund record(s) excluded from successful charge count`
      );
    }

    if (failedPayments.length > 0) {
      confidenceSignals.push(
        `${failedPayments.length} failed/declined payment notice(s) excluded from successful charge count`
      );
    }

    if (oneTimePurchases.length > 0 && successfulPayments.length === 0 && explicitIntervalItem === undefined) {
      score = Math.min(score, 20);
      confidenceSignals.push(
        'Appears to be a one-time purchase or standard receipt without recurring billing terms'
      );
    }

    score = Math.max(10, Math.min(98, score));

    let confidence: ConfidenceLevel = 'low';
    if (
      score >= 70 &&
      (successfulPayments.length >= 2 ||
        (successfulPayments.length === 1 && renewalNotices.length >= 1))
    ) {
      confidence = 'high';
    } else if (score >= 40) {
      confidence = 'medium';
    } else {
      confidence = 'low';
    }

    // Determine Status
    // Remember: 1 invoice alone must NEVER be 'confirmed' automatically!
    let defaultStatus: SubscriptionStatus = 'review_needed';
    if (trials.length > 0 && successfulPayments.length === 0) {
      defaultStatus = 'trial';
    } else if (
      confidence === 'high' &&
      items.length >= 2 &&
      (successfulPayments.length >= 2 ||
        (successfulPayments.length >= 1 && renewalNotices.length >= 1))
    ) {
      defaultStatus = 'confirmed';
    } else {
      defaultStatus = 'review_needed';
    }

    const status: SubscriptionStatus = userEdit?.status || defaultStatus;
    const statusOrigin: ValueOrigin = userEdit?.status ? 'user_edited' : 'inferred';

    // Renewal Date Determination:
    // 1. User edit
    // 2. Explicit renewal date in latest notice/receipt
    // 3. Explicit trial end date if in trial
    // 4. Estimated from latest successful payment + supported interval (ONLY when recurrence is supported)
    let nextRenewalDateIso: string | null = null;
    let renewalOrigin: ValueOrigin = 'unavailable';
    let renewalExplanation = 'No explicit renewal date found and recurrence interval is not yet established.';

    const latestExplicitRenewal = [...items]
      .reverse()
      .find((i) => i.explicitRenewalDateIso !== null);

    const latestTrialEnd = [...items]
      .reverse()
      .find((i) => i.trialEndDateIso !== null);

    const latestPaidDateIso =
      datedPaymentIsos.length > 0 ? datedPaymentIsos[datedPaymentIsos.length - 1] : null;

    const recurrenceSupported =
      billingInterval !== 'unknown' &&
      (successfulPayments.length >= 2 ||
        explicitIntervalItem !== undefined ||
        userEdit?.billingInterval !== undefined);

    if (userEdit?.nextRenewalDateIso !== undefined) {
      nextRenewalDateIso = userEdit.nextRenewalDateIso;
      renewalOrigin = 'user_edited';
      renewalExplanation = 'Manually set by user.';
    } else if (latestExplicitRenewal && latestExplicitRenewal.explicitRenewalDateIso) {
      nextRenewalDateIso = latestExplicitRenewal.explicitRenewalDateIso;
      renewalOrigin = 'source_fact';
      renewalExplanation = `Stated explicitly in "${latestExplicitRenewal.documentLabel}" (${latestExplicitRenewal.explicitRenewalRaw || latestExplicitRenewal.explicitRenewalDateIso}).`;
    } else if (status === 'trial' && latestTrialEnd && latestTrialEnd.trialEndDateIso) {
      nextRenewalDateIso = latestTrialEnd.trialEndDateIso;
      renewalOrigin = 'source_fact';
      renewalExplanation = `Trial scheduled to end on ${latestTrialEnd.trialEndDateIso} per "${latestTrialEnd.documentLabel}".`;
    } else if (recurrenceSupported && latestPaidDateIso && billingInterval !== 'unknown') {
      const estimated = addIntervalToIsoDate(latestPaidDateIso, billingInterval);
      if (estimated) {
        nextRenewalDateIso = estimated;
        renewalOrigin = 'estimated';
        renewalExplanation = `Estimated by adding 1 ${billingInterval} cycle to last paid charge on ${latestPaidDateIso}.`;
      }
    }

    // Price change detection
    const priceChanges = detectPriceChangesForGroup(items, currency);
    if (priceChanges.length > 0) {
      const latestChange = priceChanges[priceChanges.length - 1];
      const sign = latestChange.absoluteChange > 0 ? '+' : '';
      confidenceSignals.push(
        `Price change detected: ${latestChange.currency} ${latestChange.oldAmount.toFixed(2)} → ${latestChange.newAmount.toFixed(2)} (${sign}${latestChange.percentageChange.toFixed(1)}%)`
      );
    }

    // Cost estimates
    const costEst = calculateCostEstimates(detectedAmount, billingInterval, currency);

    // Aggregate and deduplicate links across group items
    const seenLinkUrls = new Set<string>();
    const cancellationLinks: ExtractedLink[] = [];
    for (const item of [...items].reverse()) {
      for (const link of item.links) {
        if (!seenLinkUrls.has(link.url)) {
          seenLinkUrls.add(link.url);
          cancellationLinks.push(link);
        }
      }
    }

    candidates.push({
      id: subId,
      groupKey,
      displayMerchant,
      merchantOrigin,
      rawMerchantVariants: rawVariants,
      status,
      statusOrigin,
      confidence,
      confidenceScore: score,
      confidenceSignals,
      currency,
      currencyOrigin,
      currentAmount: detectedAmount,
      amountOrigin,
      billingInterval,
      intervalOrigin,
      intervalExplanation,
      nextRenewalDateIso,
      renewalOrigin,
      renewalExplanation,
      estimatedMonthlyCost: costEst.estimatedMonthlyCost,
      estimatedAnnualCost: costEst.estimatedAnnualCost,
      costEstimateNotes: costEst.notes,
      priceChanges,
      evidenceIds: items.map((i) => i.id),
      successfulChargeCount: successfulPayments.length,
      renewalNoticeCount: renewalNotices.length,
      trialCount: trials.length,
      refundCount: refunds.length,
      failedPaymentCount: failedPayments.length,
      oneTimeCount: oneTimePurchases.length,
      cancellationLinks,
      userEdits: userEdit,
    });
  }

  // Sort: confirmed & review_needed with high confidence first, then by merchant name
  const statusOrder: Record<SubscriptionStatus, number> = {
    confirmed: 1,
    review_needed: 2,
    trial: 3,
    cancelled_or_ended: 4,
    rejected: 5,
  };

  return candidates.sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    if (b.confidenceScore !== a.confidenceScore) {
      return b.confidenceScore - a.confidenceScore;
    }
    return a.displayMerchant.localeCompare(b.displayMerchant);
  });
}

/**
 * Summarizes estimated monthly and annual costs strictly per currency.
 * Never combines currencies or converts them with implicit exchange rates.
 */
export function summarizeCostsByCurrency(
  subscriptions: SubscriptionCandidate[]
): CurrencySummary[] {
  const byCurrency = new Map<string, CurrencySummary>();

  for (const sub of subscriptions) {
    // Include confirmed subscriptions (and optionally review_needed only if confirmed, let's summarize active confirmed subscriptions clearly)
    if (sub.status !== 'confirmed') continue;
    const curr = sub.currency || 'UNSPECIFIED';
    const existing = byCurrency.get(curr) || {
      currency: curr,
      activeSubscriptionCount: 0,
      estimatedMonthlyTotal: 0,
      estimatedAnnualTotal: 0,
      excludedUnknownIntervalCount: 0,
    };

    existing.activeSubscriptionCount += 1;
    if (sub.estimatedMonthlyCost !== null && sub.estimatedAnnualCost !== null) {
      existing.estimatedMonthlyTotal =
        Math.round((existing.estimatedMonthlyTotal + sub.estimatedMonthlyCost) * 100) / 100;
      existing.estimatedAnnualTotal =
        Math.round((existing.estimatedAnnualTotal + sub.estimatedAnnualCost) * 100) / 100;
    } else {
      existing.excludedUnknownIntervalCount += 1;
    }

    byCurrency.set(curr, existing);
  }

  return Array.from(byCurrency.values()).sort((a, b) =>
    a.currency.localeCompare(b.currency)
  );
}
