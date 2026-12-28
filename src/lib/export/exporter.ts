import {
  EvidenceItem,
  SourceFileRecord,
  SubscriptionCandidate,
  WorkspaceOverrides,
} from '../../types/domain';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // Mitigate CSV formula injection (=, +, -, @) while quoting safely
  const safeStr = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safeStr)) {
    return `"${safeStr.replace(/"/g, '""')}"`;
  }
  return safeStr;
}

/**
 * Generates a clean CSV summary of detected subscriptions.
 * Never includes raw message bodies.
 */
export function generateSubscriptionsCsv(
  subscriptions: SubscriptionCandidate[]
): string {
  const headers = [
    'Merchant',
    'Merchant_Origin',
    'Status',
    'Confidence',
    'Currency',
    'Current_Amount',
    'Amount_Origin',
    'Billing_Interval',
    'Interval_Origin',
    'Next_Renewal_Date',
    'Renewal_Basis',
    'Estimated_Monthly_Cost',
    'Estimated_Annual_Cost',
    'Successful_Charges',
    'Price_Change_Detected',
    'Latest_Price_Change_Delta',
    'Primary_Cancel_Or_Manage_URL',
    'Manual_Edits_Applied',
  ];

  const rows = subscriptions.map((sub) => {
    const latestPriceChange =
      sub.priceChanges.length > 0
        ? sub.priceChanges[sub.priceChanges.length - 1]
        : null;
    const priceChangeStr = latestPriceChange
      ? `${latestPriceChange.oldAmount.toFixed(2)} -> ${latestPriceChange.newAmount.toFixed(2)} (${latestPriceChange.percentageChange > 0 ? '+' : ''}${latestPriceChange.percentageChange.toFixed(1)}%)`
      : '';

    const primaryActionLink =
      sub.cancellationLinks.find(
        (l) => l.category === 'cancellation' || l.category === 'manage_plan'
      )?.url ||
      sub.cancellationLinks[0]?.url ||
      '';

    return [
      escapeCsvCell(sub.displayMerchant),
      escapeCsvCell(sub.merchantOrigin),
      escapeCsvCell(sub.status),
      escapeCsvCell(sub.confidence),
      escapeCsvCell(sub.currency),
      escapeCsvCell(sub.currentAmount !== null ? sub.currentAmount.toFixed(2) : ''),
      escapeCsvCell(sub.amountOrigin),
      escapeCsvCell(sub.billingInterval),
      escapeCsvCell(sub.intervalOrigin),
      escapeCsvCell(sub.nextRenewalDateIso),
      escapeCsvCell(sub.renewalOrigin),
      escapeCsvCell(
        sub.estimatedMonthlyCost !== null ? sub.estimatedMonthlyCost.toFixed(2) : ''
      ),
      escapeCsvCell(
        sub.estimatedAnnualCost !== null ? sub.estimatedAnnualCost.toFixed(2) : ''
      ),
      escapeCsvCell(sub.successfulChargeCount),
      escapeCsvCell(latestPriceChange ? 'Yes' : 'No'),
      escapeCsvCell(priceChangeStr),
      escapeCsvCell(primaryActionLink),
      escapeCsvCell(
        sub.userEdits?.editedFields.length
          ? sub.userEdits.editedFields.join('; ')
          : 'None'
      ),
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export interface JsonExportOptions {
  includeShortExcerpts?: boolean;
}

/**
 * Generates a structured JSON backup of the workspace.
 * Omits raw email bodies by default and optionally omits or includes short sanitized excerpts.
 */
export function generateWorkspaceJsonBackup(
  params: {
    sources: SourceFileRecord[];
    evidence: EvidenceItem[];
    subscriptions: SubscriptionCandidate[];
    overrides: WorkspaceOverrides;
  },
  options: JsonExportOptions = { includeShortExcerpts: false }
): string {
  const sanitizedEvidence = params.evidence.map((ev) => ({
    id: ev.id,
    sourceFileId: ev.sourceFileId,
    sourceFilename: ev.sourceFilename,
    sourceType: ev.sourceType,
    fingerprint: ev.fingerprint,
    documentLabel: ev.documentLabel,
    rawMerchant: ev.rawMerchant,
    normalizedMerchant: ev.normalizedMerchant,
    dateIso: ev.dateIso,
    dateAmbiguous: ev.dateAmbiguous,
    amount: ev.amount,
    currency: ev.currency,
    detectedInterval: ev.detectedInterval,
    classification: ev.classification,
    classificationReasons: ev.classificationReasons,
    explicitRenewalDateIso: ev.explicitRenewalDateIso,
    trialEndDateIso: ev.trialEndDateIso,
    receiptId: ev.receiptId,
    ambiguityFlags: ev.ambiguityFlags,
    pdfPage: ev.pdfPage,
    links: ev.links,
    excerpt: options.includeShortExcerpts
      ? ev.excerpt
      : '[Omitted by default in export for privacy]',
  }));

  const payload = {
    schemaVersion: 1,
    application: 'SilentSub-Guardian',
    exportedAt: new Date().toISOString(),
    privacyManifest: {
      rawMessageBodiesIncluded: false,
      shortExcerptsIncluded: Boolean(options.includeShortExcerpts),
      note: 'Generated locally in your browser. Raw email HTML/text bodies are never stored or exported.',
    },
    summary: {
      totalSourceFiles: params.sources.length,
      totalEvidenceItems: params.evidence.length,
      totalSubscriptions: params.subscriptions.length,
    },
    subscriptions: params.subscriptions,
    sources: params.sources,
    evidence: sanitizedEvidence,
    overrides: params.overrides,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Triggers a local browser file download from an in-memory string.
 */
export function triggerLocalFileDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
