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

