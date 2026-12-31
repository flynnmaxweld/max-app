import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { getAutoPassphrase, setAutoPassphrase } from '../crypto/secureStorage';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { DEFAULT_APP_SETTINGS, VaultRepository } from '../data/repository';
import { createNextTaskOccurrence } from '../services/dates';
import {
  findMissedReminders,
  scheduleUpcomingReminders,
  sendTestReminder,
} from '../services/reminders';
import { SearchIndex } from '../services/searchIndex';
import { GoogleDriveAdapter } from '../sync/googleDriveAdapter';
import { SyncEngine } from '../sync/syncEngine';
import type {
  AccountRecord,
  AnyMaxRecord,
  AppSettings,
  AttachmentRecord,
  BudgetRecord,
  EventRecord,
  GoalRecord,
  HabitRecord,
  JournalRecord,
  NavTab,
  NoteRecord,
  ProjectRecord,
  RecordKind,
  SyncStatus,
  TaskRecord,
  ThemeMode,
  TransactionRecord,
  VaultMetadata,
} from '../types/domain';
import type {
  AppContextValue,
  MissedReminderItem,
  NewRecordPayload,
  QuickAddKind,
  ToastItem,
  VaultStatus,
} from './appTypes';

export type {
  AppContextValue,
  MissedReminderItem,
  NewRecordPayload,
  QuickAddKind,
  ToastItem,
  VaultStatus,
} from './appTypes';

const AppContext = createContext<AppContextValue | null>(null);

const LAST_REMINDER_CHECK_KEY = 'max_last_reminder_check_iso';

function generateRecordId(kind: RecordKind): string {
  const uid =
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${kind.slice(0, 3)}-${uid}`;
}

const THEME_CHROME_COLORS: Record<Exclude<ThemeMode, 'system'>, { bg: string; isLight: boolean }> = {
  dark: { bg: '#0C0C0C', isLight: false },
  quiet: { bg: '#1A1A18', isLight: false },
  ember: { bg: '#14141F', isLight: false },
  hearth: { bg: '#141C1A', isLight: false },
  'indigo-dark': { bg: '#000000', isLight: false },
  'indigo-light': { bg: '#F2F2F7', isLight: true },
  light: { bg: '#F2F2F7', isLight: true },
  mono: { bg: '#000000', isLight: false },
};

function resolveThemeMode(mode: ThemeMode): Exclude<ThemeMode, 'system'> {
  if (mode === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
      return 'indigo-light';
    }
    return 'dark';
  }
  if (mode === 'light') return 'indigo-light';
  return mode;
}

function applyThemeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const resolved = resolveThemeMode(mode);
  const chrome = THEME_CHROME_COLORS[resolved] ?? THEME_CHROME_COLORS.dark;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = chrome.isLight ? 'light' : 'dark';

  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas.forEach((meta) => {
      meta.setAttribute('content', chrome.bg);
    });
  } else {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = chrome.bg;
    document.head.appendChild(meta);
  }

  if (Capacitor.isNativePlatform()) {
    void StatusBar.setStyle({
      style: chrome.isLight ? Style.Light : Style.Dark,
    }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: chrome.bg }).catch(() => {});
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegistered(r) {
      console.log(`SW Registered: ${r}`);
    },
    onRegisterError(error) {
      console.log('SW registration error', error);
    },
  });

  const repoRef = useRef<VaultRepository | null>(null);
  if (!repoRef.current) {
    repoRef.current = new VaultRepository();
  }
  const repo = repoRef.current;

  const adapterRef = useRef<GoogleDriveAdapter | null>(null);
  if (!adapterRef.current) {
    adapterRef.current = new GoogleDriveAdapter({ clientId: '' });
  }
  const adapter = adapterRef.current;

  const syncEngineRef = useRef<SyncEngine | null>(null);
  if (!syncEngineRef.current) {
    syncEngineRef.current = new SyncEngine(repo, adapter);
  }
  const syncEngine = syncEngineRef.current;

  const searchIndexRef = useRef<SearchIndex | null>(null);
  if (!searchIndexRef.current) {
    searchIndexRef.current = new SearchIndex();
  }
  const searchIndex = searchIndexRef.current;

  // Core vault & data state
  const [vaultStatus, setVaultStatus] = useState<VaultStatus>('loading');
  const [vaultMetadata, setVaultMetadata] = useState<VaultMetadata | null>(null);
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null);
  const [allRecords, setAllRecords] = useState<AnyMaxRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('Saved on device');
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  // Navigation & modals
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [focusedRecordId, setFocusedRecordId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialKind, setQuickAddInitialKind] = useState<QuickAddKind>('task');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [reviewReportOpen, setReviewReportOpen] = useState(false);
  const [searchFocusTick, setSearchFocusTick] = useState(0);

  // Notifications & Toasts
  const [missedReminders, setMissedReminders] = useState<MissedReminderItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const syncDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushToast = useCallback(
    (message: string, tone: ToastItem['tone'] = 'default') => {
      const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-1), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2800);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Hydrate React state & search index from unlocked repository
  const refreshFromRepo = useCallback(() => {
    if (!repo.isUnlocked()) return;
    const all = repo.getAllRecords(true);
    const activeSettings = repo.getSettings();
    setAllRecords(all);
    setSettings(activeSettings);
    adapter.setClientId(activeSettings.googleClientId);
    searchIndex.rebuild(all);
  }, [repo, adapter, searchIndex]);

  // Initial vault detection — seamless auto-init / auto-unlock like a standard app
  useEffect(() => {
    let active = true;

    const getOrCreateAutoPassphrase = async (): Promise<string> => {
      let existing = await getAutoPassphrase();
      if (!existing) {
        const bytes = new Uint8Array(24);
        crypto.getRandomValues(bytes);
        existing = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        await setAutoPassphrase(existing);
      }
      return existing;
    };

    void (async () => {
      try {
        const exists = await repo.hasVault();
        if (!active) return;
        if (exists) {
          const autoPass = await getAutoPassphrase();
          if (autoPass) {
            try {
              const meta = await repo.unlockWithPassphrase(autoPass);
              if (!active) return;
              setVaultMetadata(meta);
              refreshFromRepo();
              setVaultStatus('unlocked');
              return;
            } catch {
              // User set a custom passphrase; fall back to lock screen
            }
          }
          const meta = await repo.getVaultMetadata();
          if (!active) return;
          setVaultMetadata(meta);
          setVaultStatus('locked');
        } else {
          // First launch: silently initialize encrypted vault so user goes straight to tutorials + Google sign-in
          const autoPass = await getOrCreateAutoPassphrase();
          const { metadata } = await repo.createVault(autoPass, {
            defaultCurrency: 'INR',
          });
          if (!active) return;
          setVaultMetadata(metadata);
          refreshFromRepo();
          setVaultStatus('unlocked');
        }
      } catch {
        if (active) setVaultStatus('uninitialized');
      }
    })();
    return () => {
      active = false;
    };
  }, [repo, refreshFromRepo]);

  // Apply theme whenever settings.theme or system preference changes
  useEffect(() => {
    applyThemeToDocument(settings.theme);
    if (settings.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeToDocument('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.theme]);

  const lockVault = useCallback(() => {
    if (syncDebounceRef.current) {
      clearTimeout(syncDebounceRef.current);
      syncDebounceRef.current = null;
    }
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    searchIndex.clear();
    repo.lock();
    setPendingRecoveryKey(null);
    setAllRecords([]);
    setMissedReminders([]);
    setQuickAddOpen(false);
    setCommandPaletteOpen(false);
    setSettingsOpen(false);
    setConflictModalOpen(false);
    setReviewReportOpen(false);
    setFocusedRecordId(null);
    setSyncStatus('Saved on device');
    setVaultStatus('locked');
  }, [repo, searchIndex]);

  // Subscribe to repository lock events
  useEffect(() => {
    return repo.onLock(() => {
      searchIndex.clear();
    });
  }, [repo, searchIndex]);

  // Auto-lock inactivity timer
  useEffect(() => {
    if (vaultStatus !== 'unlocked' || settings.autoLockMinutes <= 0) return;

    const resetTimer = () => {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
      inactivityTimerRef.current = setTimeout(() => {
        lockVault();
        pushToast('Vault locked after inactivity.', 'default');
      }, settings.autoLockMinutes * 60_000);
    };

    resetTimer();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart'];
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }
    return () => {
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
    };
  }, [vaultStatus, settings.autoLockMinutes, lockVault, pushToast]);

  const syncNow = useCallback(async () => {
    if (!repo.isUnlocked()) return;
    if (!adapter.isConnected()) {
      setSyncStatus(settings.googleClientId ? 'Reconnect' : 'Saved on device');
      return;
    }
    setSyncStatus('Syncing');
    setLastSyncError(null);
    try {
      const result = await syncEngine.sync();
      setSyncStatus(result.status);
      if (result.error) {
        setLastSyncError(result.error);
      }
      if (result.pulledOps > 0 || result.conflictsAdded > 0) {
        refreshFromRepo();
      }
      if (result.conflictsAdded > 0) {
        pushToast(
          `${result.conflictsAdded} sync conflict${result.conflictsAdded > 1 ? 's' : ''} detected — review safely.`,
          'warning'
        );
      }
      if (result.integrityIssues.length > 0) {
        pushToast(result.integrityIssues[0].message, 'warning');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed.';
      setLastSyncError(msg);
      setSyncStatus('Saved on device');
      pushToast(msg, 'warning');
    }
  }, [repo, adapter, settings.googleClientId, syncEngine, refreshFromRepo, pushToast]);

  const scheduleBackgroundSync = useCallback(() => {
    setSyncStatus(adapter.isConnected() ? 'Syncing' : settings.googleClientId ? 'Reconnect' : 'Saved on device');
    if (!adapter.isConnected()) return;
    if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
    syncDebounceRef.current = setTimeout(() => {
      void syncNow();
    }, 1200);
  }, [adapter, settings.googleClientId, syncNow]);

  const hydrateAfterUnlock = useCallback(
    (meta: VaultMetadata, targetStatus: VaultStatus = 'unlocked') => {
      setVaultMetadata(meta);
      refreshFromRepo();
      setVaultStatus(targetStatus);

      const unlockedTasks = repo.getRecordsByKind('task');
      const unlockedEvents = repo.getRecordsByKind('event');
      const lastCheck = localStorage.getItem(LAST_REMINDER_CHECK_KEY);
      const missed = findMissedReminders(unlockedTasks, unlockedEvents, lastCheck).map((m) => ({
        id: m.id,
        recordId: m.recordId,
        kind: m.kind,
        title: m.title,
        dueLabel: m.body,
        timeIso: m.scheduledAtIso,
      }));
      setMissedReminders(missed);
      localStorage.setItem(LAST_REMINDER_CHECK_KEY, new Date().toISOString());

      const currentSettings = repo.getSettings();
      if (currentSettings.googleClientId) {
        setSyncStatus(adapter.isConnected() ? 'Synced' : 'Reconnect');
        if (adapter.isConnected()) {
          void syncNow();
        }
      } else {
        setSyncStatus('Saved on device');
      }
    },
    [repo, adapter, refreshFromRepo, syncNow]
  );

  // Schedule upcoming reminders whenever tasks/events/settings change while unlocked
  useEffect(() => {
    if (vaultStatus !== 'unlocked' || !settings.remindersEnabled) return;
    const activeTasks = allRecords.filter((r): r is TaskRecord => !r.deleted && r.kind === 'task');
    const activeEvents = allRecords.filter((r): r is EventRecord => !r.deleted && r.kind === 'event');
    let cleanup = () => {};
    let cancelled = false;

    void scheduleUpcomingReminders(activeTasks, activeEvents, {
      onInAppAlert: (item) => {
        pushToast(`Reminder: ${item.title} (${item.body})`, 'warning');
      },
    }).then((res) => {
      if (cancelled) {
        res.cleanupTimers();
      } else {
        cleanup = res.cleanupTimers;
      }
    });

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [vaultStatus, settings.remindersEnabled, allRecords, pushToast]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, N, /, Escape)
  useEffect(() => {
    if (vaultStatus !== 'unlocked') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }

      if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        } else if (quickAddOpen) {
          setQuickAddOpen(false);
        } else if (conflictModalOpen) {
          setConflictModalOpen(false);
        } else if (reviewReportOpen) {
          setReviewReportOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        }
        return;
      }

      if (isEditing || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickAddInitialKind('task');
        setQuickAddOpen(true);
      } else if (e.key === '/') {
        e.preventDefault();
        setActiveTab('search');
        setSearchFocusTick((n) => n + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    vaultStatus,
    commandPaletteOpen,
    quickAddOpen,
    conflictModalOpen,
    reviewReportOpen,
    settingsOpen,
  ]);

  // Vault actions
  const setupVault = useCallback(
    async (
      passphrase: string,
      options?: { defaultCurrency?: string; googleClientId?: string }
    ) => {
      const created = await repo.createVault(passphrase, {
        defaultCurrency: options?.defaultCurrency,
      });
      if (options?.googleClientId) {
        await repo.updateSettings({ googleClientId: options.googleClientId });
      }
      setPendingRecoveryKey(created.recoveryKey);
      hydrateAfterUnlock(created.metadata, 'onboarding');
      return { recoveryKey: created.recoveryKey };
    },
    [repo, hydrateAfterUnlock]
  );

  const completeOnboarding = useCallback(() => {
    setPendingRecoveryKey(null);
    if (repo.isUnlocked()) {
      setVaultStatus('unlocked');
    }
  }, [repo]);

  const unlockVault = useCallback(
    async (passphrase: string) => {
      const meta = await repo.unlockWithPassphrase(passphrase);
      hydrateAfterUnlock(meta);
    },
    [repo, hydrateAfterUnlock]
  );

  const unlockWithRecovery = useCallback(
    async (recoveryKey: string) => {
      const meta = await repo.unlockWithRecoveryKey(recoveryKey);
      hydrateAfterUnlock(meta);
    },
    [repo, hydrateAfterUnlock]
  );

  const changePassphrase = useCallback(
    async (currentPassphrase: string, newPassphrase: string) => {
      const updated = await repo.changePassphrase(currentPassphrase, newPassphrase);
      setVaultMetadata(updated);
      if (adapter.isConnected()) {
        await adapter.writeText('MAX/vault.json', JSON.stringify(updated, null, 2));
      }
    },
    [repo, adapter]
  );

  const rotateDataKey = useCallback(
    async (currentPassphrase: string) => {
      const rotated = await repo.rotateDataKey(currentPassphrase);
      setVaultMetadata(rotated.metadata);
      refreshFromRepo();
      if (adapter.isConnected()) {
        await syncEngine.reuploadLocalStateToDrive();
      }
      return {
        recoveryKey: rotated.recoveryKey,
        keyEpoch: rotated.metadata.keyEpoch,
      };
    },
    [repo, adapter, syncEngine, refreshFromRepo]
  );

  const exportEncryptedBackupFile = useCallback(async () => {
    const backup = await repo.exportEncryptedBackup();
    await repo.updateSettings({ lastBackupAt: new Date().toISOString() });
    refreshFromRepo();
    return JSON.stringify(backup, null, 2);
  }, [repo, refreshFromRepo]);

  const importEncryptedBackupFile = useCallback(
    async (jsonText: string, credential: string, mode: 'passphrase' | 'recovery') => {
      const res = await repo.restoreFromEncryptedBackup(jsonText, credential, mode);
      hydrateAfterUnlock(res.metadata);
      return res.recordCount;
    },
    [repo, hydrateAfterUnlock]
  );

  const restoreFromDriveWithRecovery = useCallback(
    async (recoveryKey: string, clientId: string) => {
      adapter.setClientId(clientId);
      const { email } = await adapter.connect(true);
      const res = await syncEngine.restoreCleanDeviceFromDrive(recoveryKey, 'recovery');
      await repo.updateSettings({
        googleClientId: clientId.trim(),
        googleUserEmail: email,
        lastSyncAt: new Date().toISOString(),
      });
      hydrateAfterUnlock(res.metadata);
      setSyncStatus('Synced');
      return res.recordCount;
    },
    [adapter, syncEngine, repo, hydrateAfterUnlock]
  );

  // Record CRUD
  const createRecord = useCallback(
    async <K extends RecordKind>(
      kind: K,
      data: NewRecordPayload<Extract<AnyMaxRecord, { kind: K }>>
    ): Promise<Extract<AnyMaxRecord, { kind: K }>> => {
      type TargetRecord = Extract<AnyMaxRecord, { kind: K }>;
      const now = new Date().toISOString();
      const deviceId = repo.getDeviceId() ?? 'local';
      const draft = {
        ...data,
        id: data.id ?? generateRecordId(kind),
        kind,
        deleted: false,
        revision: 0,
        clock: 0,
        updatedBy: deviceId,
        createdAt: now,
        updatedAt: now,
        tags: data.tags ?? [],
        links: data.links ?? [],
        conflicts: [],
      } as unknown as TargetRecord;

      const { record } = await repo.saveRecord(draft);
      refreshFromRepo();
      scheduleBackgroundSync();
      return record;
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const updateRecord = useCallback(
    async <T extends AnyMaxRecord>(id: string, patch: Partial<T>): Promise<T> => {
      const existing = repo.getRecord<T>(id);
      if (!existing) {
        throw new Error(`Record not found: ${id}`);
      }
      const next = { ...existing, ...patch } as T;
      const changedFields = Object.keys(patch);
      const { record } = await repo.saveRecord(next, changedFields);
      refreshFromRepo();
      scheduleBackgroundSync();
      return record;
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const deleteRecord = useCallback(
    async (id: string) => {
      await repo.softDeleteRecord(id);
      refreshFromRepo();
      scheduleBackgroundSync();
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const getRecord = useCallback(
    (id: string) => {
      return allRecords.find((r) => !r.deleted && r.id === id);
    },
    [allRecords]
  );

  const linkRecords = useCallback(
    async (sourceId: string, targetId: string) => {
      if (sourceId === targetId) return;
      const source = repo.getRecord(sourceId);
      const target = repo.getRecord(targetId);
      if (!source || !target) return;
      if (!source.links.includes(targetId)) {
        await repo.saveRecord({ ...source, links: [...source.links, targetId] }, ['links']);
      }
      if (!target.links.includes(sourceId)) {
        await repo.saveRecord({ ...target, links: [...target.links, sourceId] }, ['links']);
      }
      refreshFromRepo();
      scheduleBackgroundSync();
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const unlinkRecords = useCallback(
    async (sourceId: string, targetId: string) => {
      const source = repo.getRecord(sourceId);
      const target = repo.getRecord(targetId);
      if (source && source.links.includes(targetId)) {
        await repo.saveRecord(
          { ...source, links: source.links.filter((l) => l !== targetId) },
          ['links']
        );
      }
      if (target && target.links.includes(sourceId)) {
        await repo.saveRecord(
          { ...target, links: target.links.filter((l) => l !== sourceId) },
          ['links']
        );
      }
      refreshFromRepo();
      scheduleBackgroundSync();
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const toggleTaskDone = useCallback(
    async (taskId: string) => {
      const task = repo.getRecord<TaskRecord>(taskId);
      if (!task || task.kind !== 'task') return;
      const nextDone = !task.done;
      await repo.saveRecord({ ...task, done: nextDone }, ['done']);

      if (nextDone && task.recurrence !== 'none') {
        const deviceId = repo.getDeviceId() ?? 'local';
        const nextOcc = createNextTaskOccurrence(task, deviceId);
        if (nextOcc && !repo.getRecord(nextOcc.id)) {
          await repo.saveRecord(nextOcc);
        }
      }
      refreshFromRepo();
      scheduleBackgroundSync();
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const toggleHabitDate = useCallback(
    async (habitId: string, date: string) => {
      const habit = repo.getRecord<HabitRecord>(habitId);
      if (!habit || habit.kind !== 'habit') return;
      const exists = habit.completedDates.includes(date);
      const nextDates = exists
        ? habit.completedDates.filter((d) => d !== date)
        : [...habit.completedDates, date].sort();
      await repo.saveRecord({ ...habit, completedDates: nextDates }, ['completedDates']);
      refreshFromRepo();
      scheduleBackgroundSync();
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const resolveConflict = useCallback(
    async (recordId: string, opId: string, choice: 'local' | 'remote' | 'keep-both') => {
      const record = repo.getRecord(recordId);
      if (!record) return;
      const conflict = record.conflicts.find((c) => c.opId === opId);
      if (!conflict) return;

      const updated = structuredClone(record) as unknown as Record<string, unknown>;
      if (choice === 'local') {
        updated[conflict.field] = conflict.localValue;
      } else if (choice === 'remote') {
        updated[conflict.field] = conflict.remoteValue;
      } else if (choice === 'keep-both') {
        const l = String(conflict.localValue ?? '');
        const r = String(conflict.remoteValue ?? '');
        updated[conflict.field] = l && r && l !== r ? `${l}\n---\n${r}` : l || r;
      }

      const remaining = record.conflicts.filter((c) => c.opId !== opId);
      updated.conflicts = remaining;

      const changedFields =
        choice === 'local' ? ['conflicts'] : [conflict.field, 'conflicts'];
      await repo.saveRecord(updated as unknown as AnyMaxRecord, changedFields);
      refreshFromRepo();
      scheduleBackgroundSync();
    },
    [repo, refreshFromRepo, scheduleBackgroundSync]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = await repo.updateSettings(patch);
      setSettings(next);
      if (patch.googleClientId !== undefined) {
        adapter.setClientId(patch.googleClientId);
        if (patch.googleClientId && !adapter.isConnected()) {
          setSyncStatus('Reconnect');
        }
      }
    },
    [repo, adapter]
  );

  const connectGoogleDrive = useCallback(async () => {
    if (!settings.googleClientId.trim()) {
      pushToast('Add your Google OAuth Client ID in Settings first.', 'warning');
      setSettingsOpen(true);
      return;
    }
    adapter.setClientId(settings.googleClientId);
    const { email } = await adapter.connect(true);
    await repo.updateSettings({ googleUserEmail: email });
    refreshFromRepo();
    await syncNow();
  }, [settings.googleClientId, adapter, repo, refreshFromRepo, syncNow, pushToast]);

  const disconnectGoogleDrive = useCallback(async () => {
    await adapter.disconnect();
    await repo.updateSettings({ googleUserEmail: null });
    refreshFromRepo();
    setSyncStatus('Saved on device');
  }, [adapter, repo, refreshFromRepo]);

  // Derived typed collections (non-deleted)
  const records = useMemo(() => allRecords.filter((r) => !r.deleted), [allRecords]);
  const tasks = useMemo(
    () => records.filter((r): r is TaskRecord => r.kind === 'task'),
    [records]
  );
  const events = useMemo(
    () => records.filter((r): r is EventRecord => r.kind === 'event'),
    [records]
  );
  const accounts = useMemo(
    () => records.filter((r): r is AccountRecord => r.kind === 'account'),
    [records]
  );
  const transactions = useMemo(
    () => records.filter((r): r is TransactionRecord => r.kind === 'transaction'),
    [records]
  );
  const budgets = useMemo(
    () => records.filter((r): r is BudgetRecord => r.kind === 'budget'),
    [records]
  );
  const notes = useMemo(
    () => records.filter((r): r is NoteRecord => r.kind === 'note'),
    [records]
  );
  const journals = useMemo(
    () => records.filter((r): r is JournalRecord => r.kind === 'journal'),
    [records]
  );
  const projects = useMemo(
    () => records.filter((r): r is ProjectRecord => r.kind === 'project'),
    [records]
  );
  const habits = useMemo(
    () => records.filter((r): r is HabitRecord => r.kind === 'habit'),
    [records]
  );
  const goals = useMemo(
    () => records.filter((r): r is GoalRecord => r.kind === 'goal'),
    [records]
  );
  const attachments = useMemo(
    () => records.filter((r): r is AttachmentRecord => r.kind === 'attachment'),
    [records]
  );
  const conflicts = useMemo(
    () => allRecords.filter((r) => r.conflicts.length > 0),
    [allRecords]
  );

  const navigateToRecord = useCallback((record: AnyMaxRecord) => {
    setFocusedRecordId(record.id);
    if (record.kind === 'task' || record.kind === 'event' || record.kind === 'project' || record.kind === 'habit' || record.kind === 'goal') {
      setActiveTab('plan');
    } else if (record.kind === 'account' || record.kind === 'transaction' || record.kind === 'budget') {
      setActiveTab('money');
    } else {
      setActiveTab('library');
    }
  }, []);

  const clearFocusedRecord = useCallback(() => setFocusedRecordId(null), []);

  const openQuickAdd = useCallback((kind: QuickAddKind = 'task') => {
    setQuickAddInitialKind(kind);
    setQuickAddOpen(true);
  }, []);

  const triggerSearchFocus = useCallback(() => {
    setSearchFocusTick((n) => n + 1);
  }, []);

  const searchRecords = useCallback(
    (query: string, filters?: { kind?: RecordKind; tag?: string }) => {
      return searchIndex
        .search(query, {
          kind: filters?.kind ?? 'all',
          tag: filters?.tag,
          limit: 120,
        })
        .map((hit) => hit.record);
    },
    [searchIndex]
  );

  const dismissMissedReminders = useCallback(() => {
    setMissedReminders([]);
    localStorage.setItem(LAST_REMINDER_CHECK_KEY, new Date().toISOString());
  }, []);

  const testNotification = useCallback(async () => {
    const res = await sendTestReminder();
    if (res.sent) {
      pushToast(`Test notification triggered (${res.channel}).`, 'success');
    } else {
      pushToast('In-app reminders active (browser notification permission denied or unavailable).', 'warning');
    }
  }, [pushToast]);

  const value: AppContextValue = {
    vaultStatus,
    vaultMetadata,
    deviceId: vaultMetadata?.deviceId ?? repo.getDeviceId() ?? 'local',
    pendingRecoveryKey,
    setupVault,
    completeOnboarding,
    unlockVault,
    unlockWithRecovery,
    lockVault,
    changePassphrase,
    rotateDataKey,
    exportEncryptedBackupFile,
    importEncryptedBackupFile,
    restoreFromDriveWithRecovery,
    records,
    allRecords,
    tasks,
    events,
    accounts,
    transactions,
    budgets,
    notes,
    journals,
    projects,
    habits,
    goals,
    attachments,
    conflicts,
    createRecord,
    updateRecord,
    deleteRecord,
    getRecord,
    linkRecords,
    unlinkRecords,
    toggleTaskDone,
    toggleHabitDate,
    resolveConflict,
    settings,
    updateSettings,
    syncStatus,
    lastSyncError,
    syncNow,
    connectGoogleDrive,
    disconnectGoogleDrive,
    activeTab,
    setActiveTab,
    focusedRecordId,
    navigateToRecord,
    clearFocusedRecord,
    quickAddOpen,
    setQuickAddOpen,
    quickAddInitialKind,
    openQuickAdd,
    commandPaletteOpen,
    setCommandPaletteOpen,
    settingsOpen,
    setSettingsOpen,
    conflictModalOpen,
    setConflictModalOpen,
    reviewReportOpen,
    setReviewReportOpen,
    searchFocusTick,
    triggerSearchFocus,
    searchRecords,
    missedReminders,
    dismissMissedReminders,
    testNotification,
    toasts,
    pushToast,
    dismissToast,
    needUpdate: needRefresh,
    updateApp: () => updateServiceWorker(true),
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>.');
  }
  return ctx;
}
