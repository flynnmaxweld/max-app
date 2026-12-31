import type {
  AccountRecord,
  AnyMaxRecord,
  AppSettings,
  AttachmentRecord,
  BaseRecord,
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
  TransactionRecord,
  VaultMetadata,
} from '../types/domain';

export type VaultStatus = 'loading' | 'uninitialized' | 'onboarding' | 'locked' | 'unlocked';
export type QuickAddKind = 'task' | 'transaction' | 'note' | 'event' | 'journal';

export interface MissedReminderItem {
  id: string;
  recordId: string;
  kind: 'task' | 'event';
  title: string;
  dueLabel: string;
  timeIso: string;
}

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  action?: ToastAction;
}

export type NewRecordPayload<T extends AnyMaxRecord> = Omit<
  T,
  keyof BaseRecord | 'kind'
> &
  Partial<Pick<BaseRecord, 'id' | 'tags' | 'links'>>;

export interface AppContextValue {
  // Vault & encryption lifecycle
  vaultStatus: VaultStatus;
  vaultMetadata: VaultMetadata | null;
  deviceId: string;
  pendingRecoveryKey: string | null;
  setupVault: (
    passphrase: string,
    options?: { defaultCurrency?: string; googleClientId?: string }
  ) => Promise<{ recoveryKey: string }>;
  completeOnboarding: () => void;
  unlockVault: (passphrase: string) => Promise<void>;
  unlockWithRecovery: (recoveryKey: string) => Promise<void>;
  lockVault: () => void;
  changePassphrase: (currentPassphrase: string, newPassphrase: string) => Promise<void>;
  rotateDataKey: (currentPassphrase: string) => Promise<{ recoveryKey: string; keyEpoch: number }>;
  exportEncryptedBackupFile: () => Promise<string>;
  importEncryptedBackupFile: (
    jsonText: string,
    credential: string,
    mode: 'passphrase' | 'recovery'
  ) => Promise<number>;
  restoreFromDriveWithRecovery: (recoveryKey: string, clientId: string) => Promise<number>;

  // Records & CRUD
  records: AnyMaxRecord[];
  allRecords: AnyMaxRecord[];
  tasks: TaskRecord[];
  events: EventRecord[];
  accounts: AccountRecord[];
  transactions: TransactionRecord[];
  budgets: BudgetRecord[];
  notes: NoteRecord[];
  journals: JournalRecord[];
  projects: ProjectRecord[];
  habits: HabitRecord[];
  goals: GoalRecord[];
  attachments: AttachmentRecord[];
  conflicts: AnyMaxRecord[];
  createRecord: <K extends RecordKind>(
    kind: K,
    data: NewRecordPayload<Extract<AnyMaxRecord, { kind: K }>>
  ) => Promise<Extract<AnyMaxRecord, { kind: K }>>;
  updateRecord: <T extends AnyMaxRecord>(id: string, patch: Partial<T>) => Promise<T>;
  deleteRecord: (id: string) => Promise<void>;
  getRecord: (id: string) => AnyMaxRecord | undefined;
  linkRecords: (sourceId: string, targetId: string) => Promise<void>;
  unlinkRecords: (sourceId: string, targetId: string) => Promise<void>;

  // Domain helpers
  toggleTaskDone: (taskId: string) => Promise<void>;
  toggleHabitDate: (habitId: string, date: string) => Promise<void>;
  resolveConflict: (
    recordId: string,
    opId: string,
    choice: 'local' | 'remote' | 'keep-both'
  ) => Promise<void>;

  // Sync & Settings
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  syncStatus: SyncStatus;
  lastSyncError: string | null;
  syncNow: () => Promise<void>;
  connectGoogleDrive: () => Promise<void>;
  disconnectGoogleDrive: () => Promise<void>;

  // Navigation & UI state
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  focusedRecordId: string | null;
  navigateToRecord: (record: AnyMaxRecord) => void;
  clearFocusedRecord: () => void;
  quickAddOpen: boolean;
  setQuickAddOpen: (open: boolean) => void;
  quickAddInitialKind: QuickAddKind;
  openQuickAdd: (kind?: QuickAddKind) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  conflictModalOpen: boolean;
  setConflictModalOpen: (open: boolean) => void;
  reviewReportOpen: boolean;
  setReviewReportOpen: (open: boolean) => void;
  searchFocusTick: number;
  triggerSearchFocus: () => void;

  // Search, Reminders & Toasts
  searchRecords: (
    query: string,
    filters?: { kind?: RecordKind; tag?: string }
  ) => AnyMaxRecord[];
  missedReminders: MissedReminderItem[];
  dismissMissedReminders: () => void;
  testNotification: () => Promise<void>;
  toasts: ToastItem[];
  pushToast: (
    message: string,
    tone?: ToastItem['tone'],
    action?: ToastItem['action']
  ) => void;
  dismissToast: (id: string) => void;

  // PWA Updates
  needUpdate: boolean;
  updateApp: () => void;
}
