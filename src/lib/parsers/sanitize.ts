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

