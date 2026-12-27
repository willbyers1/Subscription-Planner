/**
 * Domain types for SilentSub-Guardian.
 * Strictly separates source facts, inferred results, estimates, and user edits.
 */

export type SourceFileType = 'eml' | 'mbox' | 'pdf' | 'json-export' | 'unsupported';

export type SourceImportStatus = 'parsed' | 'warning' | 'error';

export type ErrorCategory =
  | 'UNSUPPORTED_FORMAT'
  | 'FILE_TOO_LARGE'
  | 'EMPTY_FILE'
  | 'MALFORMED_CONTENT'
  | 'SCANNED_PDF_NO_TEXT'
  | 'PARSE_EXCEPTION';

export interface SourceFileRecord {
  id: string;
  filename: string;
  fileType: SourceFileType;
  sizeBytes: number;
  importedAt: string;
  fingerprint: string;
  itemCount: number;
  duplicateCount: number;
  status: SourceImportStatus;
  warnings: string[];
  errorCategory?: ErrorCategory;
  errorMessage?: string;
}

export type DocumentClassification =
  | 'successful_payment'
  | 'renewal_notice'
  | 'trial_notice'
  | 'price_increase_notice'
  | 'refund'
  | 'failed_payment'
  | 'marketing'
  | 'one_time_purchase'
  | 'unknown';

export type BillingInterval =
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'unknown';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type LinkCategory =
  | 'cancellation'
  | 'manage_plan'
  | 'billing'
  | 'marketing_unsubscribe'
  | 'general';

export interface ExtractedLink {
  id: string;
  url: string;
  displayHost: string;
  protocol: string;
  anchorOrContext: string;
  category: LinkCategory;
  sourceEvidenceId: string;
  sourceFilename: string;
  sourceDocumentLabel: string;
  sourcePage: number | null;
  suspiciousFlags: string[];
}

export interface EvidenceItem {
  id: string;
  sourceFileId: string;
  sourceFilename: string;
  sourceType: 'eml' | 'mbox' | 'pdf' | 'json-export';
  fingerprint: string;
  documentLabel: string;
  rawMerchant: string;
  normalizedMerchant: string;
  merchantDomain: string;
  senderAddress: string;
  senderDomain: string;
  dateIso: string | null;
  dateRaw: string | null;
  dateAmbiguous: boolean;
  amount: number | null;
