import { ExtractedLink, LinkCategory } from '../../types/domain';

const TRACKING_DOMAINS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'buff.ly',
  'rebrand.ly',
  'mandrillapp.com',
  'sendgrid.net',
  'list-manage.com',
  'mailchi.mp',
  'customeriomail.com',
  'amazonses.com',
  'sparkpostmail.com',
  'postmarkapp.com',
]);

const TRACKING_SUBDOMAIN_PREFIXES = [
  'click.',
  'trk.',
  'track.',
  'links.',
  'link.',
  'email.mg.',
  'url',
  'go.',
  'r.',
];

/**
 * Deterministic string hash (FNV-1a 64-bit represented as 16-char hex)
 * for stable deduplication fingerprints without async SubtleCrypto overhead in sync loops.
 */
export function computeStableHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

/**
 * Safely converts untrusted HTML to plain text without using innerHTML or DOM execution.
 */
export function htmlToSafeText(html: string): string {
  if (!html) return '';
  let text = html;
  // Remove script, style, head, svg, iframe, object, embed tags and their content completely
  text = text.replace(/<(script|style|head|svg|iframe|object|embed|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // Replace block-level tags with newlines
  text = text.replace(/<\/?(p|div|br|tr|li|h[1-6]|blockquote|section|article|header|footer|table|hr)[^>]*>/gi, '\n');
  text = text.replace(/<\/?(td|th)[^>]*>/gi, ' \t ');
  // Strip remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Decode common HTML entities safely
  text = decodeSafeEntities(text);
  // Normalize whitespace
  text = text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return text;
}

export function decodeSafeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&euro;/gi, '€')
    .replace(/&pound;/gi, '£')
    .replace(/&yen;/gi, '¥')
    .replace(/&cent;/gi, '¢')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return code >= 32 && code <= 12600 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code >= 32 && code <= 12600 ? String.fromCharCode(code) : ' ';
    });
}

function getRegistrableDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;
  // Handle common 2-part TLDs like co.uk, com.au, co.jp
  const lastTwo = parts.slice(-2).join('.');
  if (['co.uk', 'com.au', 'co.jp', 'org.uk', 'co.nz', 'com.br'].includes(lastTwo)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

function classifyLinkContext(url: string, contextText: string): LinkCategory {
  const combined = `${contextText} ${url}`.toLowerCase();

  // Distinguish marketing unsubscribe vs subscription cancellation
  const hasMarketingUnsubscribe =
    /\b(unsubscribe from (these |marketing |promotional )?(emails|newsletters|updates)|email preferences|notification settings|opt[- ]?out of marketing|mailing list)\b/i.test(
      combined
    ) ||
    (/unsubscribe/i.test(combined) &&
      !/\b(cancel (your |my )?(subscription|membership|plan|trial)|manage (your )?(subscription|plan|billing))\b/i.test(
        combined
      ));

  if (hasMarketingUnsubscribe) {
    return 'marketing_unsubscribe';
  }

  const hasExplicitCancel =
    /\b(cancel (your |my )?(subscription|membership|plan|trial|auto[- ]?renewal)|cancel anytime|cancellation|end membership|terminate subscription|cancel plan|cancel membership)\b/i.test(
      combined
    ) || /\/cancel(-subscription|-membership|-plan)?\b/i.test(url);

  if (hasExplicitCancel) {
    return 'cancellation';
  }

  if (
    /\b(manage (your |my )?(subscription|membership|plan|account)|change plan|subscription settings|membership settings)\b/i.test(
      combined
    ) ||
    /\/(subscription|membership|plan|account\/billing|settings\/billing)\b/i.test(url)
  ) {
    return 'manage_plan';
  }

  if (
    /\b(billing|payment method|update card|view invoice|download receipt|billing portal|customer portal)\b/i.test(
      combined
    ) ||
    /\/(billing|invoices|receipts|payment)\b/i.test(url)
  ) {
    return 'billing';
  }

  return 'general';
}

function inspectUrlSafety(
  parsedUrl: URL,
  expectedSenderDomain: string,
  expectedMerchantName: string
): string[] {
  const flags: string[] = [];
  const host = parsedUrl.hostname.toLowerCase();
  const regDomain = getRegistrableDomain(host);

  if (parsedUrl.protocol !== 'https:') {
    flags.push('Non-HTTPS link (unencrypted connection)');
  }

  // IP address host check
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.startsWith('[')) {
    flags.push('Direct IP address host instead of domain name');
  }

  // Punycode check
  if (host.includes('xn--')) {
    flags.push('Internationalized punycode domain (verify spelling carefully)');
  }

  // Tracking / redirect check
  const isTrackingDomain =
    TRACKING_DOMAINS.has(regDomain) ||
    TRACKING_SUBDOMAIN_PREFIXES.some((prefix) => host.startsWith(prefix)) ||
    /[?&](utm_|redirect=|url=|target=|dest=)/i.test(parsedUrl.search);

  if (isTrackingDomain) {
    flags.push('Contains tracking parameters or redirector host');
  }

  // Domain mismatch check
  const cleanSenderReg = expectedSenderDomain ? getRegistrableDomain(expectedSenderDomain) : '';
  const merchantSlug = expectedMerchantName.toLowerCase().replace(/[^a-z0-9]/g, '');

  // Known legitimate billing processors (Stripe, Paddle, Chargebee, PayPal, Apple, Google)
  const knownBillingProcessors = new Set([
    'stripe.com',
    'billing.stripe.com',
    'paddle.com',
    'chargebee.com',
    'paypal.com',
    'apple.com',
    'google.com',
    'recurly.com',
    'fastspring.com',
  ]);

  if (
    cleanSenderReg &&
    regDomain !== cleanSenderReg &&
    !knownBillingProcessors.has(regDomain) &&
    (!merchantSlug || merchantSlug.length < 3 || !regDomain.replace(/[^a-z0-9]/g, '').includes(merchantSlug))
  ) {
    flags.push(`Domain (${regDomain}) differs from sender domain (${cleanSenderReg})`);
  }

  return flags;
}

export interface RawLinkCandidate {
  url: string;
  context: string;
}

/**
 * Safely extracts and inspects links from HTML and plain text.
 * Rejects javascript:, data:, file:, mailto:, and malformed URLs.
 */
export function extractSafeLinks(
  rawHtml: string,
  plainText: string,
  meta: {
    sourceEvidenceId: string;
    sourceFilename: string;
    sourceDocumentLabel: string;
    sourcePage: number | null;
    senderDomain: string;
    normalizedMerchant: string;
  }
): ExtractedLink[] {
  const candidates: RawLinkCandidate[] = [];

  // 1. Extract from HTML <a> tags with surrounding context
  if (rawHtml) {
    const anchorRegex = /<a\s+[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = anchorRegex.exec(rawHtml)) !== null) {
      const rawHref = decodeSafeEntities(match[1].trim());
      const anchorText = htmlToSafeText(match[2]).slice(0, 140);
      // Also grab a small snippet around the anchor in HTML
      const start = Math.max(0, match.index - 80);
      const end = Math.min(rawHtml.length, match.index + match[0].length + 80);
      const surrounding = htmlToSafeText(rawHtml.slice(start, end)).slice(0, 200);
      const context = anchorText ? `${anchorText} — "${surrounding}"` : surrounding;
      candidates.push({ url: rawHref, context });
    }
  }

  // 2. Extract from plain text
  if (plainText) {
    const urlRegex = /\bhttps?:\/\/[^\s<>"')\]}]+/gi;
    let match: RegExpExecArray | null;
    while ((match = urlRegex.exec(plainText)) !== null) {
      const rawUrl = match[0].replace(/[.,;:!?]+$/, '');
      const start = Math.max(0, match.index - 90);
      const end = Math.min(plainText.length, match.index + rawUrl.length + 90);
      const context = plainText
        .slice(start, end)
        .replace(/\s+/g, ' ')
        .trim();
      candidates.push({ url: rawUrl, context });
    }
  }

  const seenUrls = new Set<string>();
  const results: ExtractedLink[] = [];

  for (const candidate of candidates) {
    let parsed: URL;
    try {
      parsed = new URL(candidate.url);
    } catch {
      continue;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      continue;
    }

    const normalizedUrl = parsed.toString();
    if (seenUrls.has(normalizedUrl)) {
      continue;
    }

    const category = classifyLinkContext(normalizedUrl, candidate.context);
    // Keep cancellation, manage_plan, billing, marketing_unsubscribe, or links when total count is small
    if (category === 'general' && results.length >= 6) {
      continue;
    }

    seenUrls.add(normalizedUrl);
    const suspiciousFlags = inspectUrlSafety(
      parsed,
      meta.senderDomain,
      meta.normalizedMerchant
    );

    results.push({
      id: `lnk_${computeStableHash(`${meta.sourceEvidenceId}_${normalizedUrl}`)}`,
      url: normalizedUrl,
      displayHost: parsed.hostname.toLowerCase(),
      protocol: parsed.protocol.replace(':', ''),
      anchorOrContext: candidate.context.slice(0, 220) || parsed.hostname,
      category,
      sourceEvidenceId: meta.sourceEvidenceId,
      sourceFilename: meta.sourceFilename,
      sourceDocumentLabel: meta.sourceDocumentLabel,
      sourcePage: meta.sourcePage,
      suspiciousFlags,
    });
  }

  // Sort so cancellation and manage_plan come first
  const priority: Record<LinkCategory, number> = {
    cancellation: 1,
    manage_plan: 2,
    billing: 3,
    marketing_unsubscribe: 4,
    general: 5,
  };
  return results.sort((a, b) => priority[a.category] - priority[b.category]);
}

/**
 * Extracts a concise, safe plain-text excerpt around key billing/subscription sentences.
 */
export function buildRelevantExcerpt(plainText: string, maxLength = 340): string {
  if (!plainText) return '';
  const cleaned = plainText.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLength) return cleaned;

  const priorityMatchers = [
    /\b(subscription|recurring|renewal|next billing|auto-renew|price increase|trial ends|charged|invoice|receipt)\b/i,
    /([$€£¥]|USD|EUR|GBP|CAD|AUD)\s*\d+/i,
  ];

  for (const regex of priorityMatchers) {
    const match = regex.exec(cleaned);
    if (match && match.index !== undefined) {
      const start = Math.max(0, match.index - 80);
      const slice = cleaned.slice(start, start + maxLength).trim();
      return (start > 0 ? '…' : '') + slice + (start + maxLength < cleaned.length ? '…' : '');
    }
  }

  return cleaned.slice(0, maxLength).trim() + '…';
}
