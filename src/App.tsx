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

