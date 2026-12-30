import { BillingInterval } from '../../types/domain';

export interface ParsedDateResult {
  dateIso: string | null;
  dateRaw: string | null;
  ambiguous: boolean;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month1To12: number): number {
  if (month1To12 < 1 || month1To12 > 12) return 0;
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month1To12 - 1];
}

export function isValidCalendarDate(year: number, month1To12: number, day: number): boolean {
  if (year < 1990 || year > 2100) return false;
  if (month1To12 < 1 || month1To12 > 12) return false;
  const maxDays = getDaysInMonth(year, month1To12);
  return day >= 1 && day <= maxDays;
}

export function toIsoDateString(year: number, month1To12: number, day: number): string | null {
  if (!isValidCalendarDate(year, month1To12, day)) return null;
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month1To12).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Parses varied date formats (ISO, textual US/UK, numeric slash/dot/dash, RFC 2822)
 * while validating real calendar days (e.g. rejecting Feb 30) and flagging locale ambiguity.
 */
export function parseFlexibleDate(rawInput: string | null | undefined): ParsedDateResult {
  if (!rawInput || !rawInput.trim()) {
    return { dateIso: null, dateRaw: null, ambiguous: false };
  }
  const raw = rawInput.trim();

  // 1. Strict ISO 8601 YYYY-MM-DD (with optional T time or word boundary)
  const isoMatch = /(?:^|\b)(\d{4})-(\d{1,2})-(\d{1,2})(?:T|\b|\s|$)/.exec(raw);
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    const iso = toIsoDateString(year, month, day);
    return { dateIso: iso, dateRaw: raw, ambiguous: false };
  }

  // 2. Textual Month DD, YYYY (e.g. "Oct 23, 2026" or "October 23rd, 2026")
  const mdyText = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(raw);
  if (mdyText) {
    const mKey = mdyText[1].toLowerCase();
    const month = MONTH_INDEX[mKey];
    const day = Number.parseInt(mdyText[2], 10);
    const year = Number.parseInt(mdyText[3], 10);
    if (month) {
      const iso = toIsoDateString(year, month, day);
      if (iso) return { dateIso: iso, dateRaw: raw, ambiguous: false };
    }
  }

  // 3. Textual DD Month YYYY (e.g. "23 Oct 2026" or "23 October 2026" or RFC 2822 "Fri, 23 Oct 2026 10:20:00 +0000")
  const dmyText = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/.exec(raw);
  if (dmyText) {
    const day = Number.parseInt(dmyText[1], 10);
    const mKey = dmyText[2].toLowerCase();
    const month = MONTH_INDEX[mKey];
    const year = Number.parseInt(dmyText[3], 10);
    if (month) {
      const iso = toIsoDateString(year, month, day);
      if (iso) return { dateIso: iso, dateRaw: raw, ambiguous: false };
    }
  }

  // 4. Numeric DD.MM.YYYY (European dot format)
  const dotMatch = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(raw);
  if (dotMatch) {
    const d = Number.parseInt(dotMatch[1], 10);
    const m = Number.parseInt(dotMatch[2], 10);
    const y = Number.parseInt(dotMatch[3], 10);
    const iso = toIsoDateString(y, m, d);
    const ambiguous = d <= 12 && m <= 12 && d !== m;
    return { dateIso: iso, dateRaw: raw, ambiguous };
  }

  // 5. Numeric slash format MM/DD/YYYY or DD/MM/YYYY
  const slashMatch = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(raw);
  if (slashMatch) {
    const first = Number.parseInt(slashMatch[1], 10);
    const second = Number.parseInt(slashMatch[2], 10);
    const year = Number.parseInt(slashMatch[3], 10);

    if (first > 12 && second <= 12) {
      // Unambiguously DD/MM/YYYY
      return {
        dateIso: toIsoDateString(year, second, first),
        dateRaw: raw,
        ambiguous: false,
      };
    }
    if (second > 12 && first <= 12) {
      // Unambiguously MM/DD/YYYY
      return {
        dateIso: toIsoDateString(year, first, second),
        dateRaw: raw,
        ambiguous: false,
      };
    }
    // Both <= 12: default to MM/DD/YYYY (US convention) and mark ambiguous if first !== second
    const iso = toIsoDateString(year, first, second);
    return {
      dateIso: iso,
      dateRaw: raw,
      ambiguous: iso !== null && first !== second,
    };
  }

  return { dateIso: null, dateRaw: raw, ambiguous: false };
}

/**
 * Extracts a date from document body text when header date is unavailable (e.g. PDF invoices).
 */
export function extractDocumentDateFromText(text: string): ParsedDateResult {
  if (!text) return { dateIso: null, dateRaw: null, ambiguous: false };

  const labeledPatterns = [
    /\b(?:invoice date|date of issue|billing date|payment date|receipt date|date paid|date)\s*[:\-]?\s*([A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})/i,
  ];

  for (const pattern of labeledPatterns) {
    const match = pattern.exec(text);
    if (match) {
      const parsed = parseFlexibleDate(match[1]);
      if (parsed.dateIso) return parsed;
    }
  }

  // Fallback to first unambiguous date in the top 600 chars
  const head = text.slice(0, 600);
  const genericPatterns = [
    /\b\d{4}-\d{2}-\d{2}\b/,
    /\b[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b/,
    /\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\b/,
    /\b\d{1,2}[/.]\d{1,2}[/.]\d{4}\b/,
  ];

  for (const pattern of genericPatterns) {
    const match = pattern.exec(head);
    if (match) {
      const parsed = parseFlexibleDate(match[0]);
      if (parsed.dateIso) return parsed;
    }
  }

  return { dateIso: null, dateRaw: null, ambiguous: false };
}

/**
 * Extracts an explicit next renewal / next billing date from text when stated.
 */
export function extractExplicitRenewalDate(text: string): { dateIso: string | null; raw: string | null } {
  if (!text) return { dateIso: null, raw: null };

  const datePattern =
    '([A-Za-z]{3,9}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\s+[A-Za-z]{3,9}\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4})';

  const renewalMatchers = [
    new RegExp(
      `\\b(?:next billing date|next payment date|renews on|will renew on|auto-renews on|renewal date|next charge on|will be charged on|subscription renews)\\s*[:\\-]?\\s*${datePattern}`,
      'i'
    ),
    new RegExp(
      `\\b(?:automatically renew(?:s)?|charged automatically)\\s+(?:on\\s+)?${datePattern}`,
      'i'
    ),
  ];

  for (const regex of renewalMatchers) {
    const match = regex.exec(text);
    if (match && match[1]) {
      const parsed = parseFlexibleDate(match[1]);
      if (parsed.dateIso) {
        return { dateIso: parsed.dateIso, raw: match[0].trim() };
      }
    }
  }

  return { dateIso: null, raw: null };
}

/**
 * Extracts an explicit trial ending date when stated.
 */
export function extractTrialEndDate(text: string): string | null {
  if (!text) return null;
  const datePattern =
    '([A-Za-z]{3,9}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\s+[A-Za-z]{3,9}\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4})';
  const regex = new RegExp(
    `\\b(?:free trial ends|trial ends|trial period ends|trial expires)\\s*(?:on)?\\s*[:\\-]?\\s*${datePattern}`,
    'i'
  );
  const match = regex.exec(text);
  if (match && match[1]) {
    return parseFlexibleDate(match[1]).dateIso;
  }
  return null;
}

/**
 * Adds a billing interval to an ISO date (YYYY-MM-DD), clamping month-ends and leap years accurately.
 * Example: 2026-01-31 + 1 month -> 2026-02-28; 2024-01-31 + 1 month -> 2024-02-29; 2024-02-29 + 1 year -> 2025-02-28.
 */
export function addIntervalToIsoDate(baseIso: string, interval: BillingInterval): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIso);
  if (!match) return null;

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);

  if (!isValidCalendarDate(year, month, day)) return null;

  if (interval === 'weekly') {
    const dt = new Date(Date.UTC(year, month - 1, day + 7));
    return toIsoDateString(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  let monthsToAdd = 0;
  if (interval === 'monthly') monthsToAdd = 1;
  else if (interval === 'quarterly') monthsToAdd = 3;
  else if (interval === 'semiannual') monthsToAdd = 6;
  else if (interval === 'annual') monthsToAdd = 12;
  else return null;

  const totalMonths = (year * 12 + (month - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDayInTarget = getDaysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(day, maxDayInTarget);

  return toIsoDateString(targetYear, targetMonth, clampedDay);
}

/**
 * Calculates calendar days between two YYYY-MM-DD dates.
 */
export function daysBetweenIsoDates(startIso: string, endIso: string): number {
  const s = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startIso);
  const e = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endIso);
  if (!s || !e) return 0;
  const utcStart = Date.UTC(Number(s[1]), Number(s[2]) - 1, Number(s[3]));
  const utcEnd = Date.UTC(Number(e[1]), Number(e[2]) - 1, Number(e[3]));
  return Math.round((utcEnd - utcStart) / (1000 * 60 * 60 * 24));
}

export interface ParsedAmountCurrency {
  amount: number | null;
  currency: string | null;
  previousAmountMentioned: number | null;
  newAmountMentioned: number | null;
}

const SYMBOL_TO_CURRENCY: Record<string, string> = {
  '$': 'USD',
  'US$': 'USD',
  'CA$': 'CAD',
  'C$': 'CAD',
  'A$': 'AUD',
  'AU$': 'AUD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
  'CHF': 'CHF',
  '₹': 'INR',
  'R$': 'BRL',
  'PLN': 'PLN',
  'zł': 'PLN',
  'SEK': 'SEK',
  'NOK': 'NOK',
  'DKK': 'DKK',
};

/**
 * Normalizes a numeric string like "1,299.50", "1.299,50", "19,99", "19.99" into a float.
 */
export function parseLocalizedNumber(rawNum: string): number | null {
  const cleaned = rawNum.trim().replace(/\s+/g, '');
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let normalized = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      // European format: 1.299,50
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK format: 1,299.50
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    // Check if comma is decimal separator (e.g. 19,99) or thousands separator (e.g. 1,000)
    const afterComma = cleaned.slice(lastComma + 1);
    if (afterComma.length === 2 || afterComma.length === 1) {
      normalized = cleaned.replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  }

  const val = Number.parseFloat(normalized);
  if (!Number.isFinite(val) || val < 0 || val > 1000000) return null;
  return Math.round(val * 100) / 100;
}

function parseSingleCurrencyToken(token: string): { amount: number; currency: string } | null {
  // Match Prefix Currency/Symbol + Number (e.g. "$19.99", "US$ 24.00", "EUR 14,99", "£9.99")
  const prefixMatch =
    /^(US\$|CA\$|C\$|AU\$|A\$|R\$|CHF|USD|EUR|GBP|CAD|AUD|JPY|INR|PLN|SEK|NOK|DKK|[$€£¥₹])\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)$/i.exec(
      token.trim()
    );
  if (prefixMatch) {
    const rawSym = prefixMatch[1].toUpperCase();
    const currency = SYMBOL_TO_CURRENCY[rawSym] || SYMBOL_TO_CURRENCY[prefixMatch[1]] || rawSym;
    const amount = parseLocalizedNumber(prefixMatch[2]);
    if (amount !== null) return { amount, currency };
  }

  // Match Number + Suffix Currency/Symbol (e.g. "19,99 €", "29.00 USD", "149,00 PLN")
  const suffixMatch =
    /^(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(USD|EUR|GBP|CAD|AUD|JPY|CHF|INR|PLN|SEK|NOK|DKK|[$€£¥₹]|zł)$/i.exec(
      token.trim()
    );
  if (suffixMatch) {
    const rawSym = suffixMatch[2];
    const currency =
      SYMBOL_TO_CURRENCY[rawSym] || SYMBOL_TO_CURRENCY[rawSym.toUpperCase()] || rawSym.toUpperCase();
    const amount = parseLocalizedNumber(suffixMatch[1]);
    if (amount !== null) return { amount, currency };
  }

  return null;
}

/**
 * Extracts primary billing amount, currency, and any explicit old->new price increase pair from text.
 */
export function extractAmountsAndCurrency(text: string): ParsedAmountCurrency {
  if (!text) {
    return {
      amount: null,
      currency: null,
      previousAmountMentioned: null,
      newAmountMentioned: null,
    };
  }

  const currencyTokenPattern =
    '(?:(?:US\\$|CA\\$|C\\$|AU\\$|A\\$|R\\$|CHF|USD|EUR|GBP|CAD|AUD|JPY|INR|PLN|SEK|NOK|DKK|[$€£¥₹])\\s*\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{1,2})?|\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{1,2})?\\s*(?:USD|EUR|GBP|CAD|AUD|JPY|CHF|INR|PLN|SEK|NOK|DKK|[$€£¥₹]|zł))';

  // 1. Check for explicit price increase pattern: "from $9.99 to $12.99" or "increasing from €14,99/mo to €17,99/mo"
  const priceChangeRegex = new RegExp(
    `\\b(?:from|was)\\s+(${currencyTokenPattern})(?:\\s*\\/\\s*[a-z]+|\\s+per\\s+[a-z]+)?\\s+(?:to|is now|will be)\\s+(${currencyTokenPattern})`,
    'i'
  );
  let previousAmountMentioned: number | null = null;
  let newAmountMentioned: number | null = null;
  let priceChangeCurrency: string | null = null;

  const changeMatch = priceChangeRegex.exec(text);
  if (changeMatch) {
    const oldParsed = parseSingleCurrencyToken(changeMatch[1]);
    const newParsed = parseSingleCurrencyToken(changeMatch[2]);
    if (oldParsed && newParsed && oldParsed.currency === newParsed.currency && oldParsed.amount > 0) {
      previousAmountMentioned = oldParsed.amount;
      newAmountMentioned = newParsed.amount;
      priceChangeCurrency = newParsed.currency;
    }
  }

  // 2. Find all currency amounts with context scoring
  const allMatchesRegex = new RegExp(currencyTokenPattern, 'gi');
  const candidates: Array<{ amount: number; currency: string; score: number }> = [];

  let m: RegExpExecArray | null;
  while ((m = allMatchesRegex.exec(text)) !== null) {
    const parsed = parseSingleCurrencyToken(m[0]);
    if (!parsed) continue;

    const start = Math.max(0, m.index - 55);
    const end = Math.min(text.length, m.index + m[0].length + 45);
    const context = text.slice(start, end).toLowerCase();

    let score = 10;
    if (/\b(total|amount paid|amount charged|amount due|charged|grand total|plan price|subscription price|new price|renews at)\b/.test(context)) {
      score += 35;
    }
    if (/(\/mo|\/month|\/yr|\/year|per month|per year|monthly|annually|yearly)/.test(context)) {
      score += 25;
    }
    if (/\b(tax|vat|gst|sales tax|discount|saved|promo|shipping)\b/.test(context) && !/\btotal\b/.test(context)) {
      score -= 20;
    }
    if (parsed.amount === 0) {
      score -= 15;
    }

    candidates.push({ amount: parsed.amount, currency: parsed.currency, score });
  }

  if (newAmountMentioned !== null && priceChangeCurrency) {
    return {
      amount: newAmountMentioned,
      currency: priceChangeCurrency,
      previousAmountMentioned,
      newAmountMentioned,
    };
  }

  if (candidates.length === 0) {
    return {
      amount: null,
      currency: null,
      previousAmountMentioned: null,
      newAmountMentioned: null,
    };
  }

  candidates.sort((a, b) => b.score - a.score);
  return {
    amount: candidates[0].amount,
    currency: candidates[0].currency,
    previousAmountMentioned,
    newAmountMentioned,
  };
}

/**
 * Extracts explicit billing interval from text when supported.
 */
export function extractBillingInterval(text: string): {
  interval: BillingInterval;
  evidenceText: string | null;
} {
  if (!text) return { interval: 'unknown', evidenceText: null };

  const patterns: Array<{ interval: BillingInterval; regex: RegExp }> = [
    {
      interval: 'weekly',
      regex: /\b(billed weekly|weekly subscription|per week|\/week|\/wk|every week|renews weekly)\b/i,
    },
    {
      interval: 'monthly',
      regex: /\b(billed monthly|monthly subscription|monthly plan|monthly membership|per month|\/month|\/mo\b|every month|renews monthly|1 month)\b/i,
    },
    {
      interval: 'quarterly',
      regex: /\b(billed quarterly|quarterly subscription|quarterly plan|every 3 months|per quarter|\/quarter|3-month plan)\b/i,
    },
    {
      interval: 'semiannual',
      regex: /\b(every 6 months|semi-annual|semiannual|6-month plan|billed every six months)\b/i,
    },
    {
      interval: 'annual',
      regex: /\b(billed annually|billed yearly|annual subscription|annual plan|yearly plan|annual membership|per year|\/year|\/yr\b|every year|renews annually|12-month plan)\b/i,
    },
  ];

  for (const item of patterns) {
    const match = item.regex.exec(text);
    if (match) {
      return { interval: item.interval, evidenceText: match[0] };
    }
  }

  return { interval: 'unknown', evidenceText: null };
}
