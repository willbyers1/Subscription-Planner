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
