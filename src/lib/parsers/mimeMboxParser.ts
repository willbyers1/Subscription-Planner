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

  const listUnsubHeader =
    parsed.headers?.find((h) => h.key.toLowerCase() === 'list-unsubscribe')?.value || null;

  return {
    messageId,
    subject,
    fromName,
    fromAddress,
    dateHeader,
    textBody: parsed.text || '',
    htmlBody: parsed.html || '',
    listUnsubscribeHeader: listUnsubHeader,
  };
}

/**
 * Parses an .eml file (string or bytes) and validates it contains recognizable email headers or body.
 */
export async function parseEmlFile(rawText: string): Promise<EmailParseBatchOutput> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'The .eml file is empty.',
    };
  }

  // Basic sanity check that it looks like RFC 5322 headers or MIME content
  const hasHeaderLines = /^[A-Za-z0-9\-]+:\s*.+/m.test(trimmed.slice(0, 2000));
  if (!hasHeaderLines) {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'File does not contain valid RFC 5322 email headers (From, Date, Subject, or MIME headers).',
    };
  }

  try {
    const email = await parseSingleEmlContent(trimmed);
    if (!email.fromAddress && !email.fromName && !email.textBody && !email.htmlBody) {
      return {
        emails: [],
        warnings: [],
        errorMessage: 'Malformed .eml file: neither sender nor readable message body could be extracted.',
      };
    }
    return { emails: [email], warnings: [] };
  } catch {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'Failed to parse MIME structure in .eml file.',
    };
  }
}

/**
 * Parses an .mbox archive containing one or more messages.
 * Handles malformed individual messages gracefully without blocking the rest of the archive.
 */
export async function parseMboxFile(rawText: string): Promise<EmailParseBatchOutput> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'The .mbox file is empty.',
    };
  }

  const rawMessages = splitMboxMessages(trimmed);
  if (rawMessages.length === 0) {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'No valid MBOX message boundaries ("From <sender> <date>") or email headers found.',
    };
  }

  const emails: ParsedRawEmail[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < rawMessages.length; i++) {
    const segment = rawMessages[i];
    try {
      const parsed = await parseSingleEmlContent(segment);
      if (!parsed.fromAddress && !parsed.fromName && !parsed.textBody && !parsed.htmlBody) {
        warnings.push(`Skipped empty or malformed message #${i + 1} in MBOX archive.`);
        continue;
      }
      emails.push(parsed);
    } catch {
      warnings.push(`Skipped corrupted MIME message #${i + 1} in MBOX archive.`);
    }
  }

  if (emails.length === 0) {
    return {
      emails: [],
      warnings,
      errorMessage: 'All messages in the .mbox archive were malformed or unreadable.',
    };
  }

  return { emails, warnings };
}

/**
 * Parses a structured JSON email export when reliably identifiable.
 * Explains limitation clearly if the JSON structure is not a recognized email export.
 */
export function parseJsonEmailExport(rawText: string): EmailParseBatchOutput {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'The JSON export file is empty.',
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    return {
      emails: [],
      warnings: [],
      errorMessage: 'Malformed JSON file: syntax error during parsing.',
    };
  }

  const rawItems: unknown[] = Array.isArray(parsedJson)
    ? parsedJson
    : parsedJson &&
        typeof parsedJson === 'object' &&
        Array.isArray((parsedJson as Record<string, unknown>).messages)
      ? ((parsedJson as Record<string, unknown>).messages as unknown[])
      : parsedJson &&
          typeof parsedJson === 'object' &&
          Array.isArray((parsedJson as Record<string, unknown>).emails)
        ? ((parsedJson as Record<string, unknown>).emails as unknown[])
        : [];

  if (rawItems.length === 0) {
    return {
      emails: [],
      warnings: [],
      errorMessage:
        'Unrecognized JSON format. Only JSON email exports containing an array of messages (or { messages: [...] }) with subject, from/sender, date, and text/html/body fields are supported.',
    };
  }

  const emails: ParsedRawEmail[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object') {
      warnings.push(`Skipped non-object entry #${i + 1} in JSON export.`);
      continue;
    }
    const rec = item as Record<string, unknown>;
    const subject = typeof rec.subject === 'string' ? rec.subject.trim() : '';
    const fromRaw =
      typeof rec.from === 'string'
        ? rec.from.trim()
        : typeof rec.sender === 'string'
          ? rec.sender.trim()
          : '';
    const dateHeader =
      typeof rec.date === 'string'
        ? rec.date.trim()
        : typeof rec.receivedAt === 'string'
          ? rec.receivedAt.trim()
          : null;
    const textBody =
      typeof rec.text === 'string'
        ? rec.text
        : typeof rec.body === 'string'
          ? rec.body
          : typeof rec.textBody === 'string'
            ? rec.textBody
            : '';
    const htmlBody =
      typeof rec.html === 'string'
        ? rec.html
        : typeof rec.htmlBody === 'string'
          ? rec.htmlBody
          : '';
    const messageId =
      typeof rec.messageId === 'string'
        ? rec.messageId
        : typeof rec.id === 'string'
          ? rec.id
          : null;

    if (!subject && !fromRaw && !textBody && !htmlBody) {
      warnings.push(`Skipped entry #${i + 1} in JSON export: missing email fields.`);
      continue;
    }

    // Parse "Name <addr@domain.com>" if combined
    let fromName = '';
    let fromAddress = fromRaw;
    const angleMatch = /^"?([^"<]*)"?\s*<([^>]+)>$/.exec(fromRaw);
    if (angleMatch) {
      fromName = angleMatch[1].trim();
      fromAddress = angleMatch[2].trim();
    }

    emails.push({
      messageId,
      subject: subject || '(No Subject)',
      fromName,
      fromAddress,
      dateHeader,
      textBody,
      htmlBody,
      listUnsubscribeHeader: null,
    });
  }

  if (emails.length === 0) {
    return {
      emails: [],
      warnings,
      errorMessage:
        'No valid email objects with recognizable (subject, from, body/text) fields were found in the JSON file.',
    };
  }

  return { emails, warnings };
}
