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

