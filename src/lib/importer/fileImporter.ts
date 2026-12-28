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
