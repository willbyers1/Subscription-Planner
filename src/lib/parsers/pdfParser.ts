export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfExtractionResult {
  pages: PdfPageText[];
  isScannedOrNoText: boolean;
  warnings: string[];
  errorMessage?: string;
}

// Polyfill Promise.try for Node/browser environments where pdfjs-dist v5 expects ES2025 Promise.try
const promiseCtor = Promise as unknown as {
  try?: <T>(fn: (...args: unknown[]) => T | PromiseLike<T>, ...args: unknown[]) => Promise<T>;
};
if (typeof promiseCtor.try !== 'function') {
  promiseCtor.try = function <T>(
    fn: (...args: unknown[]) => T | PromiseLike<T>,
    ...args: unknown[]
  ): Promise<T> {
    return new Promise<T>((resolve) => resolve(fn(...args)));
  };
}

/**
 * Extracts text from PDF ArrayBuffer locally using pdfjs-dist when possible,
 * with a fast fallback to deterministic PDF text-stream extraction.
 * Never performs remote OCR. If a PDF is scanned or contains no selectable text, returns isScannedOrNoText = true.
 */
export async function extractPdfTextInBrowser(
  buffer: ArrayBuffer
): Promise<PdfExtractionResult> {
  if (!buffer || buffer.byteLength === 0) {
    return {
      pages: [],
      isScannedOrNoText: false,
      warnings: [],
      errorMessage: 'The PDF file is empty.',
    };
  }

  const headerBytes = new Uint8Array(buffer.slice(0, Math.min(1024, buffer.byteLength)));
  const headerAscii = Array.from(headerBytes)
    .map((b) => String.fromCharCode(b))
    .join('');

  if (!headerAscii.includes('%PDF-')) {
    return {
      pages: [],
      isScannedOrNoText: false,
      warnings: [],
      errorMessage: 'File does not have a valid %PDF- header.',
    };
  }

  // First check if deterministic uncompressed stream extraction yields clean text (instant and worker-free)
  const streamResult = extractFallbackPdfTextStreams(buffer);
  if (streamResult.pages.length > 0 && !streamResult.isScannedOrNoText) {
    return streamResult;
  }

  // In full browser environments with compressed streams, run PDF.js with a bounded timeout
  try {
    const pdfjs = await import('pdfjs-dist');
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer.slice(0)),
      useSystemFonts: true,
      disableFontFace: true,
    });

    const doc = await Promise.race([
      loadingTask.promise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('PDFJS_TIMEOUT')), 1500)
      ),
    ]);

    const pages: PdfPageText[] = [];
    let totalChars = 0;

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const strings = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .filter(Boolean);
      const pageText = strings.join(' ').replace(/\s+/g, ' ').trim();
      totalChars += pageText.length;
      if (pageText.length > 0) {
        pages.push({ pageNumber: pageNum, text: pageText });
      }
    }

    if (totalChars < 15) {
      return {
        pages: [],
        isScannedOrNoText: true,
        warnings: [
          'This PDF contains no extractable text (it appears to be a scanned image or outline-only PDF). Local-only mode does not perform cloud OCR; please import a text-based PDF or email receipt.',
        ],
      };
    }

    return {
      pages,
      isScannedOrNoText: false,
      warnings: [],
    };
  } catch {
    return streamResult;
  }
}

/**
 * Deterministic extractor for uncompressed PDF text operators `(...) Tj` and `[...] TJ`.
 * Validates PDF structure and detects scanned/image-only PDFs accurately.
 */
export function extractFallbackPdfTextStreams(buffer: ArrayBuffer): PdfExtractionResult {
  const bytes = new Uint8Array(buffer);
  let rawAscii = '';
  for (let i = 0; i < bytes.length; i++) {
    rawAscii += String.fromCharCode(bytes[i]);
  }

  if (!rawAscii.includes('%PDF-')) {
    return {
      pages: [],
      isScannedOrNoText: false,
      warnings: [],
      errorMessage: 'Invalid PDF header.',
    };
  }

  const textBlocks: string[] = [];
  const btEtRegex = /BT([\s\S]*?)ET/g;
  let match: RegExpExecArray | null;

  while ((match = btEtRegex.exec(rawAscii)) !== null) {
    const block = match[1];
    const literalRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|')?/g;
    let litMatch: RegExpExecArray | null;
    const tokens: string[] = [];
    while ((litMatch = literalRegex.exec(block)) !== null) {
      const unescaped = litMatch[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, ' ')
        .replace(/\\t/g, ' ')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\');
      tokens.push(unescaped);
    }
    if (tokens.length > 0) {
      textBlocks.push(tokens.join(' '));
    }
  }

  const combined = textBlocks.join('\n').replace(/\s+/g, ' ').trim();
  if (combined.length < 15) {
    return {
      pages: [],
      isScannedOrNoText: true,
      warnings: [
        'This PDF contains no extractable text (it appears to be a scanned image or encrypted stream). Local-only mode does not perform cloud OCR.',
      ],
    };
  }

  return {
    pages: [{ pageNumber: 1, text: combined }],
    isScannedOrNoText: false,
    warnings: [],
  };
}
