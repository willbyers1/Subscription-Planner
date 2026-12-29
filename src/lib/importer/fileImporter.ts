import {
  ErrorCategory,
  EvidenceItem,
  ImportBatchFileResult,
  SourceFileRecord,
  SourceFileType,
} from '../../types/domain';
import {
  extractEvidenceFromEmail,
  extractEvidenceFromPdfPages,
} from '../parsers/evidenceExtractor';
import {
  parseEmlFile,
  parseJsonEmailExport,
  parseMboxFile,
} from '../parsers/mimeMboxParser';
import { extractPdfTextInBrowser } from '../parsers/pdfParser';
import { computeStableHash } from '../parsers/sanitize';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB safe local browser threshold

export function detectSourceFileType(filename: string, mimeType = ''): SourceFileType {
  const lower = filename.toLowerCase().trim();
  if (lower.endsWith('.eml') || mimeType === 'message/rfc822') return 'eml';
  if (
    lower.endsWith('.mbox') ||
    lower.endsWith('.mbx') ||
    mimeType === 'application/mbox'
  ) {
    return 'mbox';
  }
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (lower.endsWith('.json') || mimeType === 'application/json') return 'json-export';
  return 'unsupported';
}

export function getUnsupportedFormatExplanation(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pst') || lower.endsWith('.ost')) {
    return 'Outlook proprietary archive (.pst/.ost) is not directly readable in-browser. Please export individual messages as .eml or convert the folder to .mbox.';
  }
  if (lower.endsWith('.msg')) {
    return 'Outlook OLE compound (.msg) format is not supported. Please save the message as standard .eml or PDF.';
  }
  if (lower.endsWith('.zip') || lower.endsWith('.tar') || lower.endsWith('.gz')) {
    return 'Compressed archives (.zip/.gz) must be unzipped locally first so you can select the .eml, .mbox, or .pdf files you wish to inspect.';
  }
  return 'Unsupported file format. SilentSub-Guardian supports .eml, .mbox, text-based .pdf invoices, and structured .json email exports.';
}

export interface ProcessSingleFileInput {
  filename: string;
  sizeBytes: number;
  mimeType?: string;
  readText: () => Promise<string>;
  readArrayBuffer: () => Promise<ArrayBuffer>;
}

export interface ProcessSingleFileOutput {
  sourceRecord: SourceFileRecord;
  newEvidence: EvidenceItem[];
  batchResult: ImportBatchFileResult;
}

/**
 * Processes a single user-selected file completely in memory on the device,
 * deduplicating against existing workspace fingerprints.
 */
export async function processSingleImportedFile(
  fileInput: ProcessSingleFileInput,
  existingFingerprints: Set<string>
): Promise<ProcessSingleFileOutput> {
  const fileType = detectSourceFileType(fileInput.filename, fileInput.mimeType);
  const importedAt = new Date().toISOString();
  const baseId = `src_${computeStableHash(`${fileInput.filename}_${fileInput.sizeBytes}_${importedAt}`)}`;

  const makeFailure = (
    errorCategory: ErrorCategory,
    errorMessage: string,
    warnings: string[] = []
  ): ProcessSingleFileOutput => {
    const sourceRecord: SourceFileRecord = {
      id: baseId,
      filename: fileInput.filename,
      fileType,
      sizeBytes: fileInput.sizeBytes,
      importedAt,
      fingerprint: baseId,
      itemCount: 0,
      duplicateCount: 0,
      status: errorCategory === 'SCANNED_PDF_NO_TEXT' ? 'warning' : 'error',
      warnings,
      errorCategory,
      errorMessage,
    };
    return {
      sourceRecord,
      newEvidence: [],
      batchResult: {
        filename: fileInput.filename,
        fileType,
        status: sourceRecord.status,
        addedEvidenceCount: 0,
        duplicateCount: 0,
        warnings,
        errorCategory,
        errorMessage,
      },
    };
  };

  if (fileType === 'unsupported') {
    return makeFailure(
      'UNSUPPORTED_FORMAT',
      getUnsupportedFormatExplanation(fileInput.filename)
    );
  }

  if (fileInput.sizeBytes === 0) {
    return makeFailure('EMPTY_FILE', 'The selected file is empty (0 bytes).');
  }

  if (fileInput.sizeBytes > MAX_FILE_SIZE_BYTES) {
    return makeFailure(
      'FILE_TOO_LARGE',
      `File exceeds the 50 MB local safety limit (${(fileInput.sizeBytes / (1024 * 1024)).toFixed(1)} MB).`
    );
  }

  try {
    let extractedCandidates: EvidenceItem[] = [];
    let fileWarnings: string[] = [];
    let contentFingerprint = baseId;

    if (fileType === 'eml') {
      const rawText = await fileInput.readText();
      contentFingerprint = `src_${computeStableHash(rawText.slice(0, 4096))}`;
      const res = await parseEmlFile(rawText);
      if (res.errorMessage) {
        return makeFailure('MALFORMED_CONTENT', res.errorMessage, res.warnings);
      }
      fileWarnings = res.warnings;
      extractedCandidates = res.emails.map((email) =>
        extractEvidenceFromEmail(email, {
          sourceFileId: baseId,
          sourceFilename: fileInput.filename,
          sourceType: 'eml',
        })
      );
    } else if (fileType === 'mbox') {
      const rawText = await fileInput.readText();
      contentFingerprint = `src_${computeStableHash(rawText.slice(0, 4096))}`;
      const res = await parseMboxFile(rawText);
      if (res.errorMessage) {
        return makeFailure('MALFORMED_CONTENT', res.errorMessage, res.warnings);
      }
      fileWarnings = res.warnings;
      extractedCandidates = res.emails.map((email) =>
        extractEvidenceFromEmail(email, {
          sourceFileId: baseId,
          sourceFilename: fileInput.filename,
          sourceType: 'mbox',
        })
      );
    } else if (fileType === 'json-export') {
      const rawText = await fileInput.readText();
      contentFingerprint = `src_${computeStableHash(rawText.slice(0, 4096))}`;
      const res = parseJsonEmailExport(rawText);
      if (res.errorMessage) {
        return makeFailure('UNSUPPORTED_FORMAT', res.errorMessage, res.warnings);
      }
      fileWarnings = res.warnings;
      extractedCandidates = res.emails.map((email) =>
        extractEvidenceFromEmail(email, {
          sourceFileId: baseId,
          sourceFilename: fileInput.filename,
          sourceType: 'json-export',
        })
      );
    } else if (fileType === 'pdf') {
      const buffer = await fileInput.readArrayBuffer();
      const pdfRes = await extractPdfTextInBrowser(buffer);
      if (pdfRes.errorMessage) {
        return makeFailure('MALFORMED_CONTENT', pdfRes.errorMessage, pdfRes.warnings);
      }
      if (pdfRes.isScannedOrNoText) {
        return makeFailure(
          'SCANNED_PDF_NO_TEXT',
          pdfRes.warnings[0] ||
            'Scanned or image-only PDF: no selectable text found. Local-only mode does not use cloud OCR.',
          pdfRes.warnings
        );
      }
      fileWarnings = pdfRes.warnings;
      extractedCandidates = extractEvidenceFromPdfPages(pdfRes.pages, {
        sourceFileId: baseId,
        sourceFilename: fileInput.filename,
      });
    }

    // Deduplicate against existing fingerprints
    const newEvidence: EvidenceItem[] = [];
    let duplicateCount = 0;

    for (const item of extractedCandidates) {
      if (existingFingerprints.has(item.fingerprint)) {
        duplicateCount += 1;
      } else {
        existingFingerprints.add(item.fingerprint);
        newEvidence.push(item);
      }
    }

    if (duplicateCount > 0) {
      fileWarnings.push(
        `Skipped ${duplicateCount} duplicate message/invoice record(s) already present in your workspace.`
      );
    }

    const status = fileWarnings.length > 0 ? 'warning' : 'parsed';
    const sourceRecord: SourceFileRecord = {
      id: baseId,
      filename: fileInput.filename,
      fileType,
      sizeBytes: fileInput.sizeBytes,
      importedAt,
      fingerprint: contentFingerprint,
      itemCount: newEvidence.length,
      duplicateCount,
      status,
      warnings: fileWarnings,
    };

    return {
      sourceRecord,
      newEvidence,
      batchResult: {
        filename: fileInput.filename,
        fileType,
        status,
        addedEvidenceCount: newEvidence.length,
        duplicateCount,
        warnings: fileWarnings,
      },
    };
  } catch {
    return makeFailure(
      'PARSE_EXCEPTION',
      'An unexpected parsing error occurred while reading this file locally.'
    );
  }
}
