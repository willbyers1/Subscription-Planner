/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  HelpCircle,
  Infinity as InfinityIcon,
  Layers,
  LayoutDashboard,
  Lock,
  Moon,
  Pencil,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatOriginLabel,
  SubscriptionDetailModal,
} from './components/SubscriptionDetailModal';
import { getBrandMetadata, SubscriptionCategory } from './lib/brandHelper';
import {
  buildSubscriptionCandidates,
  summarizeCostsByCurrency,
} from './lib/detection/subscriptionDetector';
import {
  generateSubscriptionsCsv,
  generateWorkspaceJsonBackup,
  triggerLocalFileDownload,
} from './lib/export/exporter';
import {
  processSingleImportedFile,
  ProcessSingleFileInput,
} from './lib/importer/fileImporter';
import { createSampleInspectionFiles } from './lib/importer/sampleFixtures';
import { daysBetweenIsoDates } from './lib/parsers/dateAmountParser';
import {
  clearAllWorkspaceDataFromDb,
  DEFAULT_OVERRIDES,
  deleteSourceFileFromDb,
  loadWorkspaceFromDb,
  saveImportedBatchToDb,
  saveWorkspaceOverridesToDb,
} from './lib/storage/db';
import {
  ConfidenceLevel,
  EvidenceItem,
  ImportBatchFileResult,
  SourceFileRecord,
  SubscriptionCandidate,
  SubscriptionStatus,
  UserSubscriptionEdits,
  WorkspaceOverrides,
} from './types/domain';

type ActiveSection =
  | 'dashboard'
  | 'subscriptions'
  | 'review_queue'
  | 'import_sources'
  | 'privacy_export';

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('dashboard');
  const [isLoadingDb, setIsLoadingDb] = useState<boolean>(true);
  const [dbError, setDbError] = useState<string | null>(null);

  const [sources, setSources] = useState<SourceFileRecord[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [overrides, setOverrides] = useState<WorkspaceOverrides>(DEFAULT_OVERRIDES);

  // Batch import progress & report state
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [lastBatchResults, setLastBatchResults] = useState<ImportBatchFileResult[]>([]);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  // Search and filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<SubscriptionStatus | 'all'>('all');
  const [confidenceFilter, setConfidenceFilter] = useState<ConfidenceLevel | 'all'>('all');
  const [renewalWindowDays, setRenewalWindowDays] = useState<number | 'all'>('all');
  const [priceChangeOnly, setPriceChangeOnly] = useState<boolean>(false);
  const [selectedCurrency, setSelectedCurrency] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('All categories');
  const [viewCadence, setViewCadence] = useState<'monthly' | 'annual'>('monthly');

  // Selected subscription for modal inspection/edit/merge/split
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);

  // Privacy & Export controls
  const [includeExcerptsInJson, setIncludeExcerptsInJson] = useState<boolean>(false);
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load workspace from local IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    loadWorkspaceFromDb()
      .then((state) => {
        if (!mounted) return;
        setSources(state.sources);
        setEvidence(state.evidence);
        setOverrides(state.overrides);
        setIsLoadingDb(false);
      })
      .catch(() => {
        if (!mounted) return;
        setDbError(
          'Local IndexedDB storage could not be initialized in this browser context. Operating in session memory mode.'
        );
        setIsLoadingDb(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Deterministic subscription computation
  const subscriptions = useMemo(
    () => buildSubscriptionCandidates(evidence, overrides),
    [evidence, overrides]
  );

  // Per-currency cost summaries
  const currencySummaries = useMemo(
    () => summarizeCostsByCurrency(subscriptions),
    [subscriptions]
  );

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const sub of subscriptions) {
      if (sub.currency) set.add(sub.currency);
    }
    return Array.from(set).sort();
  }, [subscriptions]);

  const reviewQueueItems = useMemo(
    () => subscriptions.filter((s) => s.status === 'review_needed' || s.status === 'trial'),
    [subscriptions]
  );

  const subscriptionsWithPriceChanges = useMemo(
    () => subscriptions.filter((s) => s.priceChanges.length > 0 && s.status !== 'rejected'),
    [subscriptions]
  );

  // Reference "today" ISO date for renewal window calculations
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const upcomingRenewals = useMemo(() => {
    return subscriptions
      .filter(
        (s) =>
          (s.status === 'confirmed' || s.status === 'review_needed' || s.status === 'trial') &&
          s.nextRenewalDateIso !== null
      )
      .map((s) => ({
        sub: s,
        daysUntil: daysBetweenIsoDates(todayIso, s.nextRenewalDateIso!),
      }))
      .filter((item) => item.daysUntil >= -7 && item.daysUntil <= 90)
      .sort((a, b) => a.daysUntil - b.daysUntil);
  }, [subscriptions, todayIso]);

  // Total active monthly spend calculation
  const totalMonthlySpend = useMemo(() => {
    let sum = 0;
    for (const sub of subscriptions) {
      if (sub.status === 'confirmed' || sub.status === 'review_needed') {
        if (selectedCurrency !== 'all' && sub.currency !== selectedCurrency) continue;
        if (sub.estimatedMonthlyCost !== null) {
          sum += sub.estimatedMonthlyCost;
        } else if (sub.currentAmount !== null) {
          sum += sub.currentAmount;
        }
      }
    }
    return sum;
  }, [subscriptions, selectedCurrency]);

  const activeSubscriptionCount = useMemo(() => {
    return subscriptions.filter(
      (s) => s.status === 'confirmed' || s.status === 'review_needed' || s.status === 'trial'
    ).length;
  }, [subscriptions]);

  // Filtered subscription list
  const filteredSubscriptions = useMemo(() => {
    return subscriptions.filter((sub) => {
      if (activeSection === 'review_queue') {
        if (sub.status !== 'review_needed' && sub.status !== 'trial') return false;
      } else if (statusFilter !== 'all' && sub.status !== statusFilter) {
        return false;
      }

      if (confidenceFilter !== 'all' && sub.confidence !== confidenceFilter) {
        return false;
      }

      if (selectedCurrency !== 'all' && sub.currency !== selectedCurrency) {
        return false;
      }

      const brandMeta = getBrandMetadata(sub.displayMerchant);
      if (selectedCategory !== 'All categories' && brandMeta.category !== selectedCategory) {
        return false;
      }

      if (priceChangeOnly && sub.priceChanges.length === 0) {
        return false;
      }

      if (renewalWindowDays !== 'all') {
        if (!sub.nextRenewalDateIso) return false;
        const diff = daysBetweenIsoDates(todayIso, sub.nextRenewalDateIso);
        if (diff < 0 || diff > renewalWindowDays) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchesName = sub.displayMerchant.toLowerCase().includes(q);
        const matchesRaw = sub.rawMerchantVariants.some((v) =>
          v.toLowerCase().includes(q)
        );
        if (!matchesName && !matchesRaw) return false;
      }

      return true;
    });
  }, [
    subscriptions,
    activeSection,
    statusFilter,
    confidenceFilter,
    selectedCurrency,
    selectedCategory,
    priceChangeOnly,
    renewalWindowDays,
    searchQuery,
    todayIso,
  ]);

  const selectedSubscription = useMemo(
    () => subscriptions.find((s) => s.id === selectedSubId) || null,
    [subscriptions, selectedSubId]
  );

  const selectedSubEvidence = useMemo(() => {
    if (!selectedSubscription) return [];
    const idSet = new Set(selectedSubscription.evidenceIds);
    return evidence.filter((ev) => idSet.has(ev.id));
  }, [selectedSubscription, evidence]);

  // Batch import handler
  const runBatchImport = useCallback(
    async (inputs: ProcessSingleFileInput[]) => {
      if (inputs.length === 0) return;
      setIsImporting(true);
      setImportProgress({ current: 0, total: inputs.length });

      const existingFingerprints = new Set(evidence.map((e) => e.fingerprint));
      const newSourceRecords: SourceFileRecord[] = [];
      const newEvidenceItems: EvidenceItem[] = [];
      const batchResults: ImportBatchFileResult[] = [];

      for (let i = 0; i < inputs.length; i++) {
        setImportProgress({ current: i + 1, total: inputs.length });
        const output = await processSingleImportedFile(
          inputs[i],
          existingFingerprints
        );
        newSourceRecords.push(output.sourceRecord);
        newEvidenceItems.push(...output.newEvidence);
        batchResults.push(output.batchResult);
      }

      const updatedSources = [...newSourceRecords, ...sources];
      const updatedEvidence = [...evidence, ...newEvidenceItems];

      setSources(updatedSources);
      setEvidence(updatedEvidence);
      setLastBatchResults(batchResults);

      try {
        await saveImportedBatchToDb(newSourceRecords, newEvidenceItems);
      } catch {
        setDbError('Could not persist imported batch to IndexedDB; kept in session memory.');
      } finally {
        setIsImporting(false);
      }
    },
    [evidence, sources]
  );

  const handleBrowserFilesSelected = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const inputs: ProcessSingleFileInput[] = Array.from(fileList).map((file) => ({
        filename: file.name,
        sizeBytes: file.size,
        mimeType: file.type,
        readText: () => file.text(),
        readArrayBuffer: () => file.arrayBuffer(),
      }));
      await runBatchImport(inputs);
    },
    [runBatchImport]
  );

