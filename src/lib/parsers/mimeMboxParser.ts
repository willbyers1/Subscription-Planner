import PostalMime from 'postal-mime';

export interface ParsedRawEmail {
  messageId: string | null;
  subject: string;
  fromName: string;
  fromAddress: string;
  dateHeader: string | null;
  textBody: string;
  htmlBody: string;
  listUnsubscribeHeader: string | null;
}

export interface EmailParseBatchOutput {
  emails: ParsedRawEmail[];
  warnings: string[];
  errorMessage?: string;
}

/**
 * Splits an MBOX stream/text into raw RFC 5322 messages using standard `From <sender> <date>` envelope lines,
 * unescaping `>From ` lines inside message bodies.
 */
export function splitMboxMessages(mboxContent: string): string[] {
  if (!mboxContent || !mboxContent.trim()) return [];
  const normalized = mboxContent.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  const messages: string[] = [];
  let currentLines: string[] = [];
  let insideMessage = false;

  // Standard MBOX separator line starts with "From " followed by non-whitespace address/token and a date/timestamp
  // e.g. "From billing@streaming.example Fri Oct 23 09:15:00 2026"
  const mboxDelimiterRegex = /^From\s+\S+\s+.+$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (mboxDelimiterRegex.test(line)) {
      if (insideMessage && currentLines.length > 0) {
        messages.push(currentLines.join('\n').trim());
      }
      currentLines = [];
      insideMessage = true;
    } else {
      if (!insideMessage) {
        // If file starts directly with headers instead of From_ line, still capture it if it looks like headers
        if (/^[A-Za-z0-9\-]+:\s+/.test(line)) {
          insideMessage = true;
          currentLines.push(line);
        }
      } else {
        // Unescape MBOX >From quoting
        if (/^>+From\s/.test(line)) {
          currentLines.push(line.slice(1));
        } else {
          currentLines.push(line);
        }
      }
    }
  }

  if (insideMessage && currentLines.length > 0) {
    messages.push(currentLines.join('\n').trim());
  }

  return messages.filter((msg) => msg.length > 10);
}

/**
 * Parses a single raw RFC 5322 (.eml) string or ArrayBuffer using postal-mime.
 */
export async function parseSingleEmlContent(
  rawContent: string | ArrayBuffer | Uint8Array
): Promise<ParsedRawEmail> {
  const parsed = await PostalMime.parse(rawContent);

  const fromName = parsed.from?.name?.trim() || '';
  const fromAddress = parsed.from?.address?.trim() || '';
  const subject = parsed.subject?.trim() || '(No Subject)';
  const dateHeader = parsed.date || null;
  const messageId = parsed.messageId || null;

