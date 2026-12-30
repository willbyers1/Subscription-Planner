import { DocumentClassification, EvidenceItem } from '../../types/domain';
import {
  extractAmountsAndCurrency,
  extractBillingInterval,
  extractDocumentDateFromText,
  extractExplicitRenewalDate,
  extractTrialEndDate,
  parseFlexibleDate,
} from './dateAmountParser';
import { ParsedRawEmail } from './mimeMboxParser';
import {
  buildRelevantExcerpt,
  computeStableHash,
  extractSafeLinks,
  htmlToSafeText,
} from './sanitize';

const GENERIC_MAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'live.com',
  'msn.com',
]);

const CORPORATE_SUFFIX_REGEX =
  /\b(?:inc\.?|incorporated|llc|l\.l\.c\.?|ltd\.?|limited|gmbh|corp\.?|corporation|co\.?|plc|s\.a\.?|b\.v\.?|pty)\b\.?/gi;

const BILLING_WORDS_STRIP_REGEX =
  /\b(?:billing|receipts?|invoices?|payments?|subscriptions?|support|no-reply|noreply|notifications?|team|accounts?|service|help|info|mailer)\b/gi;

/**
 * Conservatively normalizes a merchant name while preserving identity so distinct services
 * are never falsely merged.
 */
export function normalizeMerchantIdentity(params: {
  fromName: string;
  fromAddress: string;
  subject: string;
  bodyText: string;
}): {
  rawMerchant: string;
  normalizedMerchant: string;
  merchantDomain: string;
  senderDomain: string;
} {
  const emailParts = params.fromAddress.toLowerCase().split('@');
  const senderDomain = emailParts.length === 2 ? emailParts[1].trim() : '';

  // Extract registrable domain
  let merchantDomain = senderDomain.replace(/^(?:mail|email|billing|notifications|notify|receipts|invoices|mg|send|info)\./i, '');
  if (GENERIC_MAIL_DOMAINS.has(merchantDomain)) {
    merchantDomain = '';
  }

  let candidateRaw = params.fromName.trim();

  // If fromName is empty or generic (like "Billing", "Support", "Receipts"), check subject or body
  const isGenericSenderName =
    !candidateRaw ||
    /^(?:billing|receipts?|invoices?|support|no-reply|noreply|payments?|customer service|notifications?)$/i.test(
      candidateRaw
    );

  if (isGenericSenderName) {
    // Check subject patterns: "Your receipt from Acme Cloud", "Invoice from Notion Labs", "Thank you for your Netflix subscription"
    const subjPatterns = [
      /\b(?:receipt|invoice|payment confirmation|subscription|billing statement)\s+(?:from|for)\s+([A-Z][A-Za-z0-9 &.\-]{1,32})/i,
      /^([A-Z][A-Za-z0-9 &.\-]{1,28})\s+(?:receipt|invoice|subscription|membership|billing|renewal)/i,
    ];
    for (const pat of subjPatterns) {
      const m = pat.exec(params.subject);
      if (m && m[1]) {
        candidateRaw = m[1].trim();
        break;
      }
    }
  }

  if (!candidateRaw && merchantDomain) {
    // Derive readable brand from domain name (e.g. "spotify.com" -> "Spotify")
    const baseName = merchantDomain.split('.')[0];
    candidateRaw = baseName.charAt(0).toUpperCase() + baseName.slice(1);
  }

  if (!candidateRaw) {
    // Check PDF / body header lines for "Merchant: X" or "Billed by: X" or first capitalized title line
    const bodyMerchantMatch =
      /\b(?:merchant|vendor|billed by|seller|company|from)\s*:\s*([A-Z][A-Za-z0-9 &.\-]{1,35})/i.exec(
        params.bodyText.slice(0, 800)
      );
    if (bodyMerchantMatch) {
      candidateRaw = bodyMerchantMatch[1].trim();
    }
  }

  if (!candidateRaw) {
    candidateRaw = 'Unknown Merchant';
  }

  // Clean normalized display name conservatively
  let cleaned = candidateRaw
    .replace(/["'<>]/g, '')
    .replace(CORPORATE_SUFFIX_REGEX, '')
    .replace(/\s+[-–|]\s+(?:billing|receipts?|invoices?|support|team)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,.\-]+$/, '')
    .trim();

  // Only strip generic billing words if doing so still leaves at least 2 characters
  const strippedBilling = cleaned
    .replace(BILLING_WORDS_STRIP_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (strippedBilling.length >= 2) {
    cleaned = strippedBilling;
  }

  // Title-case if all lowercase or all uppercase (and > 3 chars)
  if (cleaned.length > 3 && (cleaned === cleaned.toLowerCase() || cleaned === cleaned.toUpperCase())) {
    cleaned = cleaned
      .toLowerCase()
      .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }

  return {
    rawMerchant: candidateRaw,
    normalizedMerchant: cleaned || candidateRaw,
    merchantDomain,
    senderDomain,
  };
}

/**
 * Classifies an email or invoice document and returns transparent reasons.
 * Strictly distinguishes successful payments from renewal notices, trials, refunds, failed payments, marketing, and one-time purchases.
 */
export function classifyDocument(params: {
  subject: string;
  bodyText: string;
  amount: number | null;
  previousAmountMentioned: number | null;
  newAmountMentioned: number | null;
}): {
  classification: DocumentClassification;
  reasons: string[];
  ambiguityFlags: string[];
} {
  const combined = `${params.subject}\n${params.bodyText}`;
  const lower = combined.toLowerCase();
  const reasons: string[] = [];
  const ambiguityFlags: string[] = [];

  // Detect ambiguity/modifier flags for price comparisons
  if (/\b(discount|promo code|coupon|special offer|introductory rate|first month off|% off)\b/i.test(combined)) {
    ambiguityFlags.push('Discount or promotional pricing mentioned');
  }
  if (/\b(vat|gst|sales tax|tax included|plus tax|tax rate)\b/i.test(combined)) {
    ambiguityFlags.push('Tax or VAT mentioned');
  }
  if (/\b(prorated|proration|partial month|credit applied|unused time)\b/i.test(combined)) {
    ambiguityFlags.push('Proration or credit adjustment mentioned');
  }
  if (/\b(plan change|upgraded to|downgraded to|switched plan|new tier|added seats)\b/i.test(combined)) {
    ambiguityFlags.push('Plan tier or seat change mentioned');
  }
  if (/\b(setup fee|one-time fee|activation fee|installation fee|overage)\b/i.test(combined)) {
    ambiguityFlags.push('One-off or setup/overage fee mentioned');
  }

  // 1. Refund check (must not be counted as a successful payment)
  if (
    /\b(refund(?:ed)?|credit memo|reimbursement|money returned|we've issued a refund|refund confirmation|charge reversed)\b/i.test(
      combined
    )
  ) {
    reasons.push('Contains explicit refund/reversal terminology');
    return { classification: 'refund', reasons, ambiguityFlags };
  }

  // 2. Failed payment check (must not be counted as a successful payment)
  if (
    /\b(payment failed|charge failed|declined|unable to process (?:your )?payment|action required: update (?:your )?payment|past due|card expired|retry payment|unsuccessful charge)\b/i.test(
      combined
    )
  ) {
    reasons.push('Indicates a declined or failed payment attempt');
    return { classification: 'failed_payment', reasons, ambiguityFlags };
  }

  const isExplicitPaidReceipt =
    /\b(amount paid|total amount paid|thank you for your (?:recurring )?payment|payment received|paid in full)\b/i.test(
      combined
    ) &&
    params.amount !== null &&
    params.amount > 0;

  // 3. Price increase / price update notice check (when not already a completed payment receipt)
  if (
    !isExplicitPaidReceipt &&
    ((params.previousAmountMentioned !== null && params.newAmountMentioned !== null) ||
      /\b(price update|price increase|price change|subscription price is increasing|new price|rate increase|updating our prices)\b/i.test(
        combined
      ))
  ) {
    reasons.push('Explicitly announces a subscription price change or update');
    return { classification: 'price_increase_notice', reasons, ambiguityFlags };
  }

  // 4. Trial notice check (must not be treated as proof that paid billing began)
  if (
    /\b(free trial|trial period|your trial (?:is ending|ends|started)|welcome to your trial|days left in your trial|trial reminder)\b/i.test(
      combined
    ) &&
    !/\b(trial has ended and your card was charged|amount paid:\s*[$€£¥]?[1-9])\b/i.test(combined)
  ) {
    reasons.push('References an active or ending free trial rather than a completed paid charge');
    return { classification: 'trial_notice', reasons, ambiguityFlags };
  }

  // 5. Renewal notice check (upcoming charge reminder, not yet charged)
  if (
    /\b(upcoming renewal|will renew soon|renewal reminder|auto-renewal notice|your subscription will automatically renew|scheduled to renew|before your next billing date)\b/i.test(
      combined
    ) &&
    !/\b(payment received|thank you for your payment|amount paid|paid in full)\b/i.test(combined)
  ) {
    reasons.push('Notifies of an upcoming scheduled renewal rather than a past charge');
    return { classification: 'renewal_notice', reasons, ambiguityFlags };
  }

  // 6. Check for subscription/recurring indicators vs one-time purchase vs marketing
  const hasSubscriptionTerms =
    /\b(subscription|membership|recurring|monthly plan|annual plan|yearly plan|auto-renew|next billing date|billing cycle|billing period|per month|\/mo\b|per year|\/yr\b)\b/i.test(
      combined
    );

  const hasPaymentTerms =
    /\b(receipt|invoice|payment received|thank you for your payment|amount paid|amount charged|charged to your|paid on|billing statement|transaction id)\b/i.test(
      combined
    );

  const hasShippingOneTimeTerms =
    /\b(order shipped|shipping address|tracking number|delivery estimate|items in your order)\b/i.test(
      combined
    ) && !hasSubscriptionTerms;

  if (hasShippingOneTimeTerms) {
    reasons.push('Contains physical order/shipping terminology without recurring billing terms');
    return { classification: 'one_time_purchase', reasons, ambiguityFlags };
  }

  if (hasPaymentTerms && params.amount !== null && params.amount > 0) {
    reasons.push('Contains payment/receipt confirmation with a positive monetary amount');
    if (hasSubscriptionTerms) {
      reasons.push('Includes recurring subscription or billing cycle terminology');
    }
    return { classification: 'successful_payment', reasons, ambiguityFlags };
  }

  if (hasSubscriptionTerms && params.amount !== null && params.amount > 0) {
    reasons.push('Contains subscription terminology and a monetary amount');
    return { classification: 'successful_payment', reasons, ambiguityFlags };
  }

  // 7. Marketing / promotional check
  if (
    /\b(special offer|limited time|upgrade now|subscribe today|come back to|we miss you|newsletter|unsubscribe from marketing)\b/i.test(
      lower
    )
  ) {
    reasons.push('Promotional or marketing communication without billing transaction evidence');
    return { classification: 'marketing', reasons, ambiguityFlags };
  }

  if (hasPaymentTerms) {
    reasons.push('Contains receipt or invoice wording');
    return { classification: 'one_time_purchase', reasons, ambiguityFlags };
  }

  reasons.push('No definitive payment, trial, or subscription renewal markers detected');
  return { classification: 'unknown', reasons, ambiguityFlags };
}

function extractReceiptIdentifier(text: string): string | null {
  const match =
    /\b(?:invoice|receipt|transaction|order|reference)\s*(?:number|no\.?|id|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-_]{3,28})\b/i.exec(
      text
    );
  return match ? match[1] : null;
}

/**
 * Extracts a normalized EvidenceItem from a parsed email message.
 */
export function extractEvidenceFromEmail(
  email: ParsedRawEmail,
  sourceMeta: {
    sourceFileId: string;
    sourceFilename: string;
    sourceType: 'eml' | 'mbox' | 'json-export';
  }
): EvidenceItem {
  const plainFromHtml = email.htmlBody ? htmlToSafeText(email.htmlBody) : '';
  const bodyText = email.textBody.trim()
    ? `${email.textBody.trim()}\n${plainFromHtml}`
    : plainFromHtml;

  const merchantInfo = normalizeMerchantIdentity({
    fromName: email.fromName,
    fromAddress: email.fromAddress,
    subject: email.subject,
    bodyText,
  });

  // Parse header date first, fallback to body date
  let dateParsed = parseFlexibleDate(email.dateHeader);
  if (!dateParsed.dateIso) {
    dateParsed = extractDocumentDateFromText(bodyText);
  }

  const combinedText = `${email.subject}\n${bodyText}`;
  const amountInfo = extractAmountsAndCurrency(combinedText);
  const intervalInfo = extractBillingInterval(combinedText);
  const renewalInfo = extractExplicitRenewalDate(combinedText);
  const trialEndIso = extractTrialEndDate(combinedText);
  const receiptId = extractReceiptIdentifier(combinedText);

  const classInfo = classifyDocument({
    subject: email.subject,
    bodyText,
    amount: amountInfo.amount,
    previousAmountMentioned: amountInfo.previousAmountMentioned,
    newAmountMentioned: amountInfo.newAmountMentioned,
  });

  // Stable deduplication fingerprint: combines messageId, sender, date, amount, receiptId, subject, and body excerpt hash.
  // Never deduplicates merely because subjects match!
  const bodyHash = computeStableHash(bodyText.replace(/\s+/g, ' ').trim().slice(0, 600));
  const fingerprintSeed = [
    email.messageId || '',
    email.fromAddress.toLowerCase(),
    dateParsed.dateIso || dateParsed.dateRaw || '',
    amountInfo.amount !== null ? String(amountInfo.amount) : '',
    amountInfo.currency || '',
    receiptId || '',
    email.subject.trim(),
    bodyHash,
  ].join('|');

  const fingerprint = `fp_${computeStableHash(fingerprintSeed)}`;
  const evidenceId = `ev_${fingerprint.slice(3)}`;

  // Also include List-Unsubscribe header URL if present
  const syntheticHtmlWithHeader = email.listUnsubscribeHeader
    ? `${email.htmlBody || ''}\n<a href="${email.listUnsubscribeHeader.replace(/[<>]/g, '').split(',')[0].trim()}">List-Unsubscribe header link</a>`
    : email.htmlBody;

  const links = extractSafeLinks(syntheticHtmlWithHeader, bodyText, {
    sourceEvidenceId: evidenceId,
    sourceFilename: sourceMeta.sourceFilename,
    sourceDocumentLabel: email.subject,
    sourcePage: null,
    senderDomain: merchantInfo.senderDomain,
    normalizedMerchant: merchantInfo.normalizedMerchant,
  });

  const excerpt = buildRelevantExcerpt(bodyText || email.subject);

  return {
    id: evidenceId,
    sourceFileId: sourceMeta.sourceFileId,
    sourceFilename: sourceMeta.sourceFilename,
    sourceType: sourceMeta.sourceType,
    fingerprint,
    documentLabel: email.subject,
    rawMerchant: merchantInfo.rawMerchant,
    normalizedMerchant: merchantInfo.normalizedMerchant,
    merchantDomain: merchantInfo.merchantDomain,
    senderAddress: email.fromAddress,
    senderDomain: merchantInfo.senderDomain,
    dateIso: dateParsed.dateIso,
    dateRaw: dateParsed.dateRaw,
    dateAmbiguous: dateParsed.ambiguous,
    amount: amountInfo.amount,
    currency: amountInfo.currency,
    previousAmountMentioned: amountInfo.previousAmountMentioned,
    newAmountMentioned: amountInfo.newAmountMentioned,
    detectedInterval: intervalInfo.interval,
    intervalEvidenceText: intervalInfo.evidenceText,
    classification: classInfo.classification,
    classificationReasons: classInfo.reasons,
    explicitRenewalDateIso: renewalInfo.dateIso,
    explicitRenewalRaw: renewalInfo.raw,
    trialEndDateIso: trialEndIso,
    receiptId,
    ambiguityFlags: classInfo.ambiguityFlags,
    excerpt,
    pdfPage: null,
    links,
  };
}

/**
 * Extracts normalized EvidenceItem(s) from a parsed PDF document.
 * Preserves PDF page numbers for provenance.
 */
export function extractEvidenceFromPdfPages(
  pages: Array<{ pageNumber: number; text: string }>,
  sourceMeta: {
    sourceFileId: string;
    sourceFilename: string;
  }
): EvidenceItem[] {
  if (pages.length === 0) return [];

  // Combine pages or extract per-page if multiple distinct invoices exist
  const fullText = pages.map((p) => p.text).join('\n\n');
  const primaryPage = pages[0].pageNumber;

  // Derive document title from first line or filename
  const firstLine = pages[0].text.split(/\n|\s{3,}/)[0]?.slice(0, 70)?.trim() || '';
  const docLabel = firstLine
    ? `${sourceMeta.sourceFilename} — ${firstLine}`
    : sourceMeta.sourceFilename;

  const merchantInfo = normalizeMerchantIdentity({
    fromName: '',
    fromAddress: '',
    subject: docLabel,
    bodyText: fullText,
  });

  const dateParsed = extractDocumentDateFromText(fullText);
  const amountInfo = extractAmountsAndCurrency(fullText);
  const intervalInfo = extractBillingInterval(fullText);
  const renewalInfo = extractExplicitRenewalDate(fullText);
  const trialEndIso = extractTrialEndDate(fullText);
  const receiptId = extractReceiptIdentifier(fullText);

  const classInfo = classifyDocument({
    subject: docLabel,
    bodyText: fullText,
    amount: amountInfo.amount,
    previousAmountMentioned: amountInfo.previousAmountMentioned,
    newAmountMentioned: amountInfo.newAmountMentioned,
  });

  const bodyHash = computeStableHash(fullText.replace(/\s+/g, ' ').trim().slice(0, 800));
  const fingerprintSeed = [
    'pdf',
    sourceMeta.sourceFilename,
    dateParsed.dateIso || '',
    amountInfo.amount !== null ? String(amountInfo.amount) : '',
    amountInfo.currency || '',
    receiptId || '',
    bodyHash,
  ].join('|');

  const fingerprint = `fp_${computeStableHash(fingerprintSeed)}`;
  const evidenceId = `ev_${fingerprint.slice(3)}`;

  const links = extractSafeLinks('', fullText, {
    sourceEvidenceId: evidenceId,
    sourceFilename: sourceMeta.sourceFilename,
    sourceDocumentLabel: docLabel,
    sourcePage: primaryPage,
    senderDomain: merchantInfo.senderDomain,
    normalizedMerchant: merchantInfo.normalizedMerchant,
  });

  return [
    {
      id: evidenceId,
      sourceFileId: sourceMeta.sourceFileId,
      sourceFilename: sourceMeta.sourceFilename,
      sourceType: 'pdf',
      fingerprint,
      documentLabel: docLabel,
      rawMerchant: merchantInfo.rawMerchant,
      normalizedMerchant: merchantInfo.normalizedMerchant,
      merchantDomain: merchantInfo.merchantDomain,
      senderAddress: '',
      senderDomain: '',
      dateIso: dateParsed.dateIso,
      dateRaw: dateParsed.dateRaw,
      dateAmbiguous: dateParsed.ambiguous,
      amount: amountInfo.amount,
      currency: amountInfo.currency,
      previousAmountMentioned: amountInfo.previousAmountMentioned,
      newAmountMentioned: amountInfo.newAmountMentioned,
      detectedInterval: intervalInfo.interval,
      intervalEvidenceText: intervalInfo.evidenceText,
      classification: classInfo.classification,
      classificationReasons: classInfo.reasons,
      explicitRenewalDateIso: renewalInfo.dateIso,
      explicitRenewalRaw: renewalInfo.raw,
      trialEndDateIso: trialEndIso,
      receiptId,
      ambiguityFlags: classInfo.ambiguityFlags,
      excerpt: buildRelevantExcerpt(fullText),
      pdfPage: primaryPage,
      links,
    },
  ];
}
