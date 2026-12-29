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
