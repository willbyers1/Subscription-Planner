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

