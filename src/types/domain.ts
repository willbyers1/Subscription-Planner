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
  currency: string | null;
  previousAmountMentioned: number | null;
  newAmountMentioned: number | null;
  detectedInterval: BillingInterval;
  intervalEvidenceText: string | null;
  classification: DocumentClassification;
  classificationReasons: string[];
  explicitRenewalDateIso: string | null;
  explicitRenewalRaw: string | null;
  trialEndDateIso: string | null;
  receiptId: string | null;
  ambiguityFlags: string[];
  excerpt: string;
  pdfPage: number | null;
  links: ExtractedLink[];
  /** Manual override if user reassigned or split this evidence item into a specific group key */
  manualGroupKey?: string;
}

export interface PriceChangeRecord {
  id: string;
  oldAmount: number;
  newAmount: number;
  currency: string;
  absoluteChange: number;
  percentageChange: number;
  oldDateIso: string | null;
  newDateIso: string | null;
  oldEvidenceId: string;
  newEvidenceId: string;
  oldSourceLabel: string;
  newSourceLabel: string;
  basis: 'historical_charge_comparison' | 'explicit_price_notice';
  ambiguityFlags: string[];
}

export type SubscriptionStatus =
  | 'confirmed'
  | 'review_needed'
  | 'trial'
  | 'cancelled_or_ended'
  | 'rejected';

export interface UserSubscriptionEdits {
  merchantName?: string;
  amount?: number;
  currency?: string;
  billingInterval?: BillingInterval;
  nextRenewalDateIso?: string | null;
  status?: SubscriptionStatus;
  notes?: string;
  editedFields: string[];
  updatedAt: string;
}

export type ValueOrigin = 'source_fact' | 'inferred' | 'estimated' | 'user_edited' | 'unavailable';

export interface SubscriptionCandidate {
  id: string;
  groupKey: string;
  displayMerchant: string;
  merchantOrigin: ValueOrigin;
  rawMerchantVariants: string[];
  status: SubscriptionStatus;
  statusOrigin: ValueOrigin;
  confidence: ConfidenceLevel;
  confidenceScore: number;
  confidenceSignals: string[];
  currency: string | null;
  currencyOrigin: ValueOrigin;
  currentAmount: number | null;
  amountOrigin: ValueOrigin;
  billingInterval: BillingInterval;
  intervalOrigin: ValueOrigin;
  intervalExplanation: string;
  nextRenewalDateIso: string | null;
  renewalOrigin: ValueOrigin;
  renewalExplanation: string;
  estimatedMonthlyCost: number | null;
  estimatedAnnualCost: number | null;
  costEstimateNotes: string[];
  priceChanges: PriceChangeRecord[];
  evidenceIds: string[];
  successfulChargeCount: number;
  renewalNoticeCount: number;
  trialCount: number;
  refundCount: number;
  failedPaymentCount: number;
  oneTimeCount: number;
  cancellationLinks: ExtractedLink[];
  userEdits?: UserSubscriptionEdits;
}

export interface WorkspaceOverrides {
  /** Keyed by SubscriptionCandidate.id */
  editsBySubscriptionId: Record<string, UserSubscriptionEdits>;
  /** Keyed by EvidenceItem.id -> custom groupKey (used for manual merge & split) */
  evidenceGroupOverrides: Record<string, string>;
}

export interface CurrencySummary {
  currency: string;
  activeSubscriptionCount: number;
  estimatedMonthlyTotal: number;
  estimatedAnnualTotal: number;
  excludedUnknownIntervalCount: number;
}

export interface ImportBatchFileResult {
  filename: string;
  fileType: SourceFileType;
  status: SourceImportStatus;
  addedEvidenceCount: number;
  duplicateCount: number;
  warnings: string[];
  errorCategory?: ErrorCategory;
  errorMessage?: string;
}
