import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  GitFork,
  GitMerge,
  Info,
  Pencil,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  BillingInterval,
  DocumentClassification,
  EvidenceItem,
  LinkCategory,
  SubscriptionCandidate,
  SubscriptionStatus,
  UserSubscriptionEdits,
  ValueOrigin,
} from '../types/domain';

interface SubscriptionDetailModalProps {
  subscription: SubscriptionCandidate;
  allSubscriptions: SubscriptionCandidate[];
  evidenceItems: EvidenceItem[];
  onClose: () => void;
  onSaveEdits: (subId: string, edits: UserSubscriptionEdits) => Promise<void>;
  onResetEdits: (subId: string) => Promise<void>;
  onMergeInto: (sourceSub: SubscriptionCandidate, targetGroupKey: string) => Promise<void>;
  onSplitEvidence: (evidenceId: string, newGroupName: string) => Promise<void>;
}

export function formatOriginLabel(origin: ValueOrigin): string {
  switch (origin) {
    case 'source_fact':
      return 'Source fact';
    case 'inferred':
      return 'Inferred from pattern';
    case 'estimated':
      return 'Estimated calculation';
    case 'user_edited':
      return 'User edited';
    case 'unavailable':
      return 'Not available';
  }
}

export function formatClassificationLabel(classification: DocumentClassification): string {
  switch (classification) {
    case 'successful_payment':
      return 'Paid charge / receipt';
    case 'renewal_notice':
      return 'Upcoming renewal notice';
    case 'trial_notice':
      return 'Free trial notice (unpaid)';
    case 'price_increase_notice':
      return 'Price change notice';
    case 'refund':
      return 'Refund (excluded from charges)';
    case 'failed_payment':
      return 'Failed payment (excluded)';
    case 'one_time_purchase':
      return 'One-time purchase receipt';
    case 'marketing':
      return 'Marketing / promo';
    case 'unknown':
      return 'Unclassified document';
  }
}

export function formatLinkCategoryLabel(cat: LinkCategory): string {
  switch (cat) {
    case 'cancellation':
      return 'Subscription Cancellation Link';
    case 'manage_plan':
      return 'Manage Plan / Subscription Settings';
    case 'billing':
      return 'Billing / Invoice Portal';
    case 'marketing_unsubscribe':
      return 'Marketing Email Unsubscribe (Does NOT cancel billing)';
    case 'general':
      return 'General Reference Link';
  }
}

export const SubscriptionDetailModal: React.FC<SubscriptionDetailModalProps> = ({
  subscription,
  allSubscriptions,
  evidenceItems,
  onClose,
  onSaveEdits,
  onResetEdits,
  onMergeInto,
  onSplitEvidence,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'evidence' | 'links' | 'edit' | 'merge_split'>('overview');

  // Edit form state
  const [merchantName, setMerchantName] = useState(subscription.displayMerchant);
  const [amountStr, setAmountStr] = useState(
    subscription.currentAmount !== null ? String(subscription.currentAmount) : ''
  );
  const [currency, setCurrency] = useState(subscription.currency || 'USD');
  const [billingInterval, setBillingInterval] = useState<BillingInterval>(
    subscription.billingInterval
  );
  const [nextRenewalDateIso, setNextRenewalDateIso] = useState(
    subscription.nextRenewalDateIso || ''
  );
  const [status, setStatus] = useState<SubscriptionStatus>(subscription.status);
  const [notes, setNotes] = useState(subscription.userEdits?.notes || '');
  const [targetMergeGroup, setTargetMergeGroup] = useState('');
  const [splitCustomName, setSplitCustomName] = useState('');
  const [saving, setSaving] = useState(false);

  const otherSubscriptions = allSubscriptions.filter(
    (s) => s.id !== subscription.id
  );

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const editedFields: string[] = [];
      const parsedAmount = amountStr.trim() ? Number.parseFloat(amountStr) : undefined;

      if (merchantName.trim() !== subscription.displayMerchant) {
        editedFields.push('merchantName');
      }
      if (parsedAmount !== undefined && parsedAmount !== subscription.currentAmount) {
        editedFields.push('amount');
      }
      if (currency.trim().toUpperCase() !== (subscription.currency || '')) {
        editedFields.push('currency');
      }
      if (billingInterval !== subscription.billingInterval) {
        editedFields.push('billingInterval');
      }
      if ((nextRenewalDateIso.trim() || null) !== subscription.nextRenewalDateIso) {
        editedFields.push('nextRenewalDateIso');
      }
      if (status !== subscription.status) {
        editedFields.push('status');
      }
      if (notes.trim()) {
        editedFields.push('notes');
      }

      const combinedEdited = Array.from(
        new Set([...(subscription.userEdits?.editedFields || []), ...editedFields])
      );

      await onSaveEdits(subscription.id, {
        merchantName: merchantName.trim() || subscription.displayMerchant,
        amount:
          parsedAmount !== undefined && Number.isFinite(parsedAmount)
            ? parsedAmount
            : subscription.currentAmount ?? undefined,
        currency: currency.trim().toUpperCase() || subscription.currency || 'USD',
        billingInterval,
        nextRenewalDateIso: nextRenewalDateIso.trim() || null,
        status,
        notes: notes.trim() || undefined,
        editedFields: combinedEdited.length > 0 ? combinedEdited : ['status'],
        updatedAt: new Date().toISOString(),
      });
      setActiveTab('overview');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-sub-title"
    >
      <div className="w-full max-w-4xl bg-[#111625] border border-[#1E263B] rounded-2xl shadow-2xl overflow-hidden my-8 text-slate-100">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#1E263B] bg-[#141B2D]">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#8E9BAE] mb-1">
              <span>Merchant origin: {formatOriginLabel(subscription.merchantOrigin)}</span>
              <span aria-hidden="true">·</span>
              <span>Confidence: {subscription.confidence.toUpperCase()} ({subscription.confidenceScore}/100)</span>
              <span aria-hidden="true">·</span>
              <span>Status: {subscription.status.replace(/_/g, ' ')} ({formatOriginLabel(subscription.statusOrigin)})</span>
            </div>
            <h2 id="modal-sub-title" className="text-xl font-bold text-white font-serif-title">
              {subscription.displayMerchant}
            </h2>
            {subscription.rawMerchantVariants.length > 0 && (
              <p className="text-xs text-[#7C8BA1] mt-0.5">
                Source merchant strings: {subscription.rawMerchantVariants.join(' / ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details dialog"
            className="p-2 text-[#8E9BAE] hover:text-white rounded-lg hover:bg-[#1A2236] transition-colors focus-visible:outline-2 focus-visible:outline-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs inside Modal */}
        <div className="flex items-center gap-1 px-6 py-2 bg-[#0B0F17] border-b border-[#1E263B] overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'overview'
                ? 'bg-[#1E273E] text-white shadow-xs'
                : 'text-[#8E9BAE] hover:text-white'
            }`}
          >
            Overview & Signals
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('evidence')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'evidence'
                ? 'bg-[#1E273E] text-white shadow-xs'
                : 'text-[#8E9BAE] hover:text-white'
            }`}
          >
            Evidence & Provenance ({evidenceItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('links')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'links'
                ? 'bg-[#1E273E] text-white shadow-xs'
                : 'text-[#8E9BAE] hover:text-white'
            }`}
          >
            Cancellation & Billing Links ({subscription.cancellationLinks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('edit')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'edit'
                ? 'bg-[#1E273E] text-white shadow-xs'
                : 'text-[#8E9BAE] hover:text-white'
            }`}
          >
            Edit Fields {subscription.userEdits ? '(Edited)' : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('merge_split')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'merge_split'
                ? 'bg-[#1E273E] text-white shadow-xs'
                : 'text-[#8E9BAE] hover:text-white'
            }`}
          >
            Merge / Split Group
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-6">
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Fact vs Inferred vs Estimate Breakdown */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-6 border-b border-[#1E263B]">
                <div className="p-4 bg-[#141B2D] border border-[#1E263B] rounded-xl">
                  <div className="text-xs text-[#8E9BAE]">
                    Current Amount · <span className="font-medium text-slate-300">{formatOriginLabel(subscription.amountOrigin)}</span>
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-white mt-1">
                    {subscription.currentAmount !== null && subscription.currency
                      ? `${subscription.currency} ${subscription.currentAmount.toFixed(2)}`
                      : 'Amount unknown'}
                  </div>
                  <div className="text-xs text-[#7C8BA1] mt-1">
                    Cadence: {subscription.billingInterval} ({formatOriginLabel(subscription.intervalOrigin)})
                  </div>
                </div>

                <div className="p-4 bg-[#141B2D] border border-[#1E263B] rounded-xl">
                  <div className="text-xs text-[#8E9BAE]">
                    Next Renewal Date · <span className="font-medium text-slate-300">{formatOriginLabel(subscription.renewalOrigin)}</span>
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-white mt-1">
                    {subscription.nextRenewalDateIso || 'Not established'}
                  </div>
                  <div className="text-xs text-[#7C8BA1] mt-1">
                    {subscription.renewalExplanation}
                  </div>
                </div>

                <div className="p-4 bg-[#141B2D] border border-[#1E263B] rounded-xl">
                  <div className="text-xs text-[#8E9BAE]">
                    Cost Projections · <span className="font-medium text-slate-300">Estimated calculation</span>
                  </div>
                  <div className="text-sm font-mono tabular-nums text-white mt-1 font-semibold">
                    Monthly est:{' '}
                    {subscription.estimatedMonthlyCost !== null && subscription.currency
                      ? `${subscription.currency} ${subscription.estimatedMonthlyCost.toFixed(2)}/mo`
                      : 'Unavailable'}
                  </div>
                  <div className="text-sm font-mono tabular-nums text-slate-300 mt-0.5">
                    Annual est:{' '}
                    {subscription.estimatedAnnualCost !== null && subscription.currency
                      ? `${subscription.currency} ${subscription.estimatedAnnualCost.toFixed(2)}/yr`
                      : 'Unavailable'}
                  </div>
                  {subscription.costEstimateNotes.map((note, idx) => (
                    <p key={idx} className="text-xs text-[#7C8BA1] mt-1">
                      {note}
                    </p>
                  ))}
                </div>
              </div>

              {/* Detection Explanation Signals */}
              <div className="p-5 bg-[#141B2D] border border-[#1E263B] rounded-xl">
                <h3 className="text-sm font-semibold text-white mb-3">
                  Why This Candidate Was Detected (Explainable Signals)
                </h3>
                <ul className="space-y-2 text-sm text-slate-300">
                  {subscription.confidenceSignals.map((sig, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>{sig}</span>
                    </li>
                  ))}
                  <li className="flex items-start gap-2">
                    <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>Interval basis: {subscription.intervalExplanation}</span>
                  </li>
                </ul>
                <div className="mt-4 pt-3 border-t border-[#1E263B] text-xs text-[#7C8BA1]">
                  Evidence breakdown: {subscription.successfulChargeCount} paid charge(s) ·{' '}
                  {subscription.renewalNoticeCount} renewal/price notice(s) ·{' '}
                  {subscription.trialCount} trial notice(s) ·{' '}
                  {subscription.refundCount} refund(s) (excluded) ·{' '}
                  {subscription.failedPaymentCount} failed payment(s) (excluded)
                </div>
              </div>

              {/* Price History & Changes */}
              {subscription.priceChanges.length > 0 && (
                <div className="pt-2">
                  <h3 className="text-sm font-semibold text-white mb-3">
                    Detected Price Changes ({subscription.priceChanges.length})
                  </h3>
                  <div className="overflow-x-auto border border-[#1E263B] rounded-xl bg-[#141B2D]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E263B] bg-[#161D2E] text-[#8E9BAE]">
                          <th className="py-2.5 px-3 font-medium">Basis</th>
                          <th className="py-2.5 px-3 font-medium text-right">Old Amount</th>
                          <th className="py-2.5 px-3 font-medium text-right">New Amount</th>
                          <th className="py-2.5 px-3 font-medium text-right">Change</th>
                          <th className="py-2.5 px-3 font-medium">Dates & Source</th>
                          <th className="py-2.5 px-3 font-medium">Review Flags</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E263B]">
                        {subscription.priceChanges.map((pc) => (
                          <tr key={pc.id}>
                            <td className="py-2.5 px-3 text-slate-300">
                              {pc.basis === 'explicit_price_notice'
                                ? 'Explicit price notice'
                                : 'Dated charge comparison'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400">
                              {pc.currency} {pc.oldAmount.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-white">
                              {pc.currency} {pc.newAmount.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-400 font-medium">
                              {pc.absoluteChange > 0 ? '+' : ''}
                              {pc.absoluteChange.toFixed(2)} ({pc.percentageChange > 0 ? '+' : ''}
                              {pc.percentageChange.toFixed(1)}%)
                            </td>
                            <td className="py-2.5 px-3 text-[#8E9BAE]">
                              <span className="font-mono tabular-nums text-slate-200">
                                {pc.oldDateIso || 'N/A'} → {pc.newDateIso || 'N/A'}
                              </span>
                              <div className="text-[#64748B] truncate max-w-xs">
                                {pc.newSourceLabel}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-[#8E9BAE]">
                              {pc.ambiguityFlags.length > 0
                                ? pc.ambiguityFlags.join('; ')
                                : 'No tax/promo ambiguity detected'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'evidence' && (
            <div className="space-y-4">
              <p className="text-xs text-[#8E9BAE]">
                All excerpts are sanitized plain text extracted locally on your device. Raw HTML and scripts are never rendered.
              </p>
              <div className="divide-y divide-[#1E263B] border border-[#1E263B] rounded-xl bg-[#141B2D]">
                {evidenceItems.map((ev) => (
                  <div key={ev.id} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-sm text-white flex items-center gap-2">
                        <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>{ev.documentLabel}</span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-300">
                        {ev.dateIso || 'No date'}{' '}
                        {ev.dateAmbiguous && (
                          <span className="text-amber-400 font-sans">
                            (Ambiguous format)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#8E9BAE]">
                      <span>Source file: <strong className="font-medium text-slate-200">{ev.sourceFilename}</strong></span>
                      {ev.pdfPage !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>PDF Page {ev.pdfPage}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Classification: <strong className="font-medium text-slate-200">{formatClassificationLabel(ev.classification)}</strong></span>
                      {ev.amount !== null && ev.currency && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums font-semibold text-white">
                            {ev.currency} {ev.amount.toFixed(2)}
                          </span>
                        </>
                      )}
                      {ev.receiptId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-300">Receipt ID: {ev.receiptId}</span>
                        </>
                      )}
                    </div>

                    <div className="text-xs text-[#7C8BA1]">
                      Reasons: {ev.classificationReasons.join('; ')}
                      {ev.ambiguityFlags.length > 0 && ` · Notes: ${ev.ambiguityFlags.join(', ')}`}
                    </div>

                    <div className="p-3 bg-[#0B0F17] border border-[#1E263B] rounded-lg text-xs text-slate-300 font-mono whitespace-pre-wrap">
                      {ev.excerpt || '(No text excerpt available)'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'links' && (
            <div className="space-y-4">
              <div className="p-3.5 bg-[#141B2D] border border-[#1E263B] rounded-xl text-xs text-[#8E9BAE]">
                <strong className="text-white">Untrusted Link Safety Policy:</strong> Links are extracted from your imported documents and are never opened automatically. Inspect the destination domain carefully before clicking. Marketing unsubscribe links only stop newsletters and do not cancel paid subscriptions.
              </div>

              {subscription.cancellationLinks.length === 0 ? (
                <div className="p-6 text-center border border-[#1E263B] rounded-xl text-sm text-[#8E9BAE]">
                  No cancellation, billing, or unsubscribe links were found in the evidence for this subscription.
                </div>
              ) : (
                <div className="divide-y divide-[#1E263B] border border-[#1E263B] rounded-xl bg-[#141B2D]">
                  {subscription.cancellationLinks.map((lnk) => (
                    <div key={lnk.id} className="p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-white">
                          {formatLinkCategoryLabel(lnk.category)}
                        </div>
                        <div className="text-xs text-[#7C8BA1]">
                          Source: {lnk.sourceFilename}
                          {lnk.sourcePage !== null ? ` (Page ${lnk.sourcePage})` : ''}
                        </div>
                      </div>

                      <div className="text-xs font-mono text-slate-200 break-all bg-[#0B0F17] p-2.5 rounded-lg border border-[#1E263B]">
                        Destination Host: <strong>{lnk.displayHost}</strong> — {lnk.url}
                      </div>

                      <div className="text-xs text-[#8E9BAE]">
                        Context: {lnk.anchorOrContext}
                      </div>

                      {lnk.suspiciousFlags.length > 0 && (
                        <div className="flex items-start gap-2 text-xs text-amber-300 bg-amber-950/40 border border-amber-800/60 p-2.5 rounded-lg">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                          <div>
                            <span className="font-semibold">Caution — Domain/URL advisories: </span>
                            {lnk.suspiciousFlags.join(' · ')}
                          </div>
                        </div>
                      )}

                      <div className="pt-1">
                        <a
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E273E] border border-[#2B3754] rounded-lg hover:bg-[#283452] transition-colors focus-visible:outline-2 focus-visible:outline-white"
                        >
                          <span>Open {lnk.displayHost} in new tab</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'edit' && (
            <form onSubmit={handleSaveForm} className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#8E9BAE]">
                  Manual edits override inferred fields and are explicitly marked as <strong>User edited</strong> across the workspace and exports.
                </p>
                {subscription.userEdits && (
                  <button
                    type="button"
                    onClick={() => onResetEdits(subscription.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#1E273E] rounded-lg hover:bg-[#283452]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Revert Manual Edits</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="edit-merchant" className="block text-xs font-medium text-slate-300 mb-1">
                    Merchant Name
                  </label>
                  <input
                    id="edit-merchant"
                    type="text"
                    value={merchantName}
                    onChange={(e) => setMerchantName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="edit-status" className="block text-xs font-medium text-slate-300 mb-1">
                    Subscription Status
                  </label>
                  <select
                    id="edit-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
                    className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                  >
                    <option value="confirmed">Confirmed Recurring Subscription</option>
                    <option value="review_needed">Needs Review (Candidate)</option>
                    <option value="trial">Active Free Trial</option>
                    <option value="cancelled_or_ended">Cancelled or Ended</option>
                    <option value="rejected">Rejected (Not a Subscription)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="edit-amount" className="block text-xs font-medium text-slate-300 mb-1">
                    Billing Amount
                  </label>
                  <input
                    id="edit-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                  />
                </div>

                <div>
                  <label htmlFor="edit-currency" className="block text-xs font-medium text-slate-300 mb-1">
                    Currency (ISO Code)
                  </label>
                  <input
                    id="edit-currency"
                    type="text"
                    maxLength={5}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-sm font-mono uppercase bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                  />
                </div>

                <div>
                  <label htmlFor="edit-interval" className="block text-xs font-medium text-slate-300 mb-1">
                    Billing Interval
                  </label>
                  <select
                    id="edit-interval"
                    value={billingInterval}
                    onChange={(e) => setBillingInterval(e.target.value as BillingInterval)}
                    className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                  >
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly (Every 3 Months)</option>
                    <option value="semiannual">Semiannual (Every 6 Months)</option>
                    <option value="annual">Annual (Yearly)</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="edit-renewal" className="block text-xs font-medium text-slate-300 mb-1">
                    Next Renewal Date (YYYY-MM-DD)
                  </label>
                  <input
                    id="edit-renewal"
                    type="date"
                    value={nextRenewalDateIso}
                    onChange={(e) => setNextRenewalDateIso(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-notes" className="block text-xs font-medium text-slate-300 mb-1">
                  Personal Audit Notes (stored locally)
                </label>
                <textarea
                  id="edit-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional note (e.g. shared family plan, cancel before November)..."
                  className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg focus:outline-2 focus:outline-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('overview')}
                  className="px-4 py-2 text-xs font-medium text-slate-300 bg-[#1E273E] rounded-lg hover:bg-[#283452]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-white rounded-lg hover:bg-slate-200 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving…' : 'Save Manual Edits'}</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'merge_split' && (
            <div className="space-y-6">
              {/* Merge Section */}
              <div className="space-y-3 pb-6 border-b border-[#1E263B]">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-amber-400" />
                  <span>Merge This Group Into Another Subscription</span>
                </h3>
                <p className="text-xs text-[#8E9BAE]">
                  If the same service used two different sender names or billing descriptors, you can merge all {evidenceItems.length} evidence item(s) from <strong>{subscription.displayMerchant}</strong> into another candidate.
                </p>
                {otherSubscriptions.length === 0 ? (
                  <p className="text-xs text-[#7C8BA1]">No other subscription groups available to merge into.</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      aria-label="Select target subscription to merge into"
                      value={targetMergeGroup}
                      onChange={(e) => setTargetMergeGroup(e.target.value)}
                      className="px-3 py-2 text-xs bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg"
                    >
                      <option value="">Select target subscription…</option>
                      {otherSubscriptions.map((other) => (
                        <option key={other.id} value={other.groupKey}>
                          {other.displayMerchant} ({other.currency || 'No currency'} · {other.evidenceIds.length} item(s))
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!targetMergeGroup}
                      onClick={async () => {
                        if (!targetMergeGroup) return;
                        await onMergeInto(subscription, targetMergeGroup);
                        onClose();
                      }}
                      className="px-4 py-2 text-xs font-semibold text-[#0B0F17] bg-white rounded-lg hover:bg-slate-200 disabled:opacity-40"
                    >
                      Merge Evidence Items
                    </button>
                  </div>
                )}
              </div>

              {/* Split Section */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <GitFork className="w-4 h-4 text-amber-400" />
                  <span>Split Individual Evidence Items Into a Separate Group</span>
                </h3>
                <p className="text-xs text-[#8E9BAE]">
                  If two distinct plans or services were grouped together, enter a group label below and split any individual document into its own candidate.
                </p>
                <div className="max-w-sm">
                  <label htmlFor="split-group-label" className="block text-xs font-medium text-slate-300 mb-1">
                    New Split Group Suffix / Plan Name (optional)
                  </label>
                  <input
                    id="split-group-label"
                    type="text"
                    value={splitCustomName}
                    onChange={(e) => setSplitCustomName(e.target.value)}
                    placeholder="e.g. separate-plan-tier"
                    className="w-full px-3 py-1.5 text-xs bg-[#0B0F17] border border-[#1E263B] text-white rounded-lg"
                  />
                </div>
                <div className="divide-y divide-[#1E263B] border border-[#1E263B] rounded-xl bg-[#141B2D]">
                  {evidenceItems.map((ev) => (
                    <div key={ev.id} className="p-3 flex items-center justify-between gap-4 text-xs">
                      <div>
                        <div className="font-medium text-white">{ev.documentLabel}</div>
                        <div className="text-[#8E9BAE] font-mono tabular-nums">
                          {ev.dateIso || 'No date'} · {ev.currency || ''} {ev.amount !== null ? ev.amount.toFixed(2) : 'N/A'} · {ev.sourceFilename}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={evidenceItems.length <= 1}
                        onClick={async () => {
                          const slug =
                            splitCustomName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') ||
                            `split-${ev.id.slice(0, 8)}`;
                          await onSplitEvidence(
                            ev.id,
                            `${slug}__${(ev.currency || 'USD').toUpperCase()}`
                          );
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#1E273E] rounded-lg hover:bg-[#283452] disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        Split Out Item
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer with Quick Review Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 bg-[#141B2D] border-t border-[#1E263B]">
          <div className="flex items-center gap-2">
            {subscription.status !== 'confirmed' && (
              <button
                type="button"
                onClick={async () => {
                  await onSaveEdits(subscription.id, {
                    ...subscription.userEdits,
                    status: 'confirmed',
                    editedFields: Array.from(
                      new Set([...(subscription.userEdits?.editedFields || []), 'status'])
                    ),
                    updatedAt: new Date().toISOString(),
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-950/50 border border-emerald-800 rounded-lg hover:bg-emerald-900/60"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Confirm Subscription</span>
              </button>
            )}
            {subscription.status !== 'rejected' && (
              <button
                type="button"
                onClick={async () => {
                  await onSaveEdits(subscription.id, {
                    ...subscription.userEdits,
                    status: 'rejected',
                    editedFields: Array.from(
                      new Set([...(subscription.userEdits?.editedFields || []), 'status'])
                    ),
                    updatedAt: new Date().toISOString(),
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-950/50 border border-rose-800 rounded-lg hover:bg-rose-900/60"
              >
                <XCircle className="w-3.5 h-3.5 text-rose-400" />
                <span>Reject Candidate</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-300 bg-[#1E273E] border border-[#2B3754] rounded-lg hover:bg-[#283452] transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
