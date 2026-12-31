export type NavTab = 'today' | 'plan' | 'money' | 'library' | 'search';
export type ThemeMode =
  | 'system'
  | 'light'
  | 'dark'
  | 'quiet'
  | 'ember'
  | 'hearth'
  | 'indigo-dark'
  | 'indigo-light'
  | 'mono';
export type SyncStatus = 'Saved on device' | 'Syncing' | 'Synced' | 'Reconnect';
export type RecordKind =
  | 'task'
  | 'event'
  | 'account'
  | 'transaction'
  | 'budget'
  | 'note'
  | 'journal'
  | 'project'
  | 'habit'
  | 'goal'
  | 'attachment';

export interface BaseRecord {
  id: string;
  kind: RecordKind;
  deleted: boolean;
  revision: number;
  clock: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  links: string[]; // linked record IDs across any module
  conflicts: ConflictEntry[];
}

export interface ConflictEntry {
  opId: string;
  field: string;
  localValue: unknown;
  remoteValue: unknown;
  remoteDevice: string;
  timestamp: string;
}

export interface SubtaskItem {
  id: string;
  title: string;
  done: boolean;
}

export type RecurrenceFreq = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface TaskRecord extends BaseRecord {
  kind: 'task';
  title: string;
  notes: string;
  done: boolean;
  inbox: boolean;
  dueDate: string | null; // YYYY-MM-DD plain calendar date
  priority: 'low' | 'medium' | 'high';
  subtasks: SubtaskItem[];
  recurrence: RecurrenceFreq;
  recurrenceRuleId?: string;
  occurrenceDate?: string;
  projectId: string | null;
  reminderTime: string | null; // HH:mm local
}

export interface EventRecord extends BaseRecord {
  kind: 'event';
  title: string;
  notes: string;
  startInstant: string; // ISO UTC
  endInstant: string; // ISO UTC
  timeZone: string;
  allDay: boolean;
  location: string;
  reminderMinutesBefore: number | null;
  recurrence: RecurrenceFreq;
}

export interface AccountRecord extends BaseRecord {
  kind: 'account';
  name: string;
  type: 'bank' | 'cash' | 'card' | 'savings' | 'debt';
  currency: string;
  openingBalanceMinor: number; // integer smallest unit (e.g. paise)
}

export interface TransactionRecord extends BaseRecord {
  kind: 'transaction';
  txType: 'expense' | 'income' | 'transfer' | 'reconcile';
  amountMinor: number; // positive integer in smallest unit
  accountId: string;
  toAccountId: string | null; // set when txType === 'transfer'
  category: string;
  merchantOrNote: string;
  date: string; // YYYY-MM-DD plain calendar date
  isRecurringBill: boolean;
  recurrence: RecurrenceFreq;
}

export interface BudgetRecord extends BaseRecord {
  kind: 'budget';
  month: string; // YYYY-MM
  category: string;
  limitMinor: number;
  currency: string;
}

export interface NoteRecord extends BaseRecord {
  kind: 'note';
  title: string;
  parentId: string | null;
  contentHtml: string;
  contentText: string;
  yjsUpdateB64: string | null; // Yjs CRDT state snapshot
  pinned: boolean;
}

export interface JournalRecord extends BaseRecord {
  kind: 'journal';
  date: string; // YYYY-MM-DD plain calendar date
  prompt: string;
  mood: 'calm' | 'focused' | 'grateful' | 'tired' | 'heavy' | null;
  contentHtml: string;
  contentText: string;
  yjsUpdateB64: string | null;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  done: boolean;
  targetDate: string | null;
}

export interface ProjectRecord extends BaseRecord {
  kind: 'project';
  title: string;
  description: string;
  status: 'active' | 'paused' | 'completed';
  targetDate: string | null;
  milestones: ProjectMilestone[];
}

export interface HabitRecord extends BaseRecord {
  kind: 'habit';
  title: string;
  cadence: 'daily' | 'weekdays' | 'weekly';
  completedDates: string[]; // YYYY-MM-DD
  routineTime: 'morning' | 'afternoon' | 'evening' | 'anytime';
}

export interface GoalRecord extends BaseRecord {
  kind: 'goal';
  title: string;
  category: 'life' | 'savings' | 'debt';
  targetMinor: number | null;
  currentMinor: number | null;
  currency: string;
  targetDate: string | null;
  notes: string;
  completed: boolean;
}

export interface AttachmentRecord extends BaseRecord {
  kind: 'attachment';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataB64: string;
  parentRecordId: string | null;
}

export type AnyMaxRecord =
  | TaskRecord
  | EventRecord
  | AccountRecord
  | TransactionRecord
  | BudgetRecord
  | NoteRecord
  | JournalRecord
  | ProjectRecord
  | HabitRecord
  | GoalRecord
  | AttachmentRecord;

export interface VaultArgon2Params {
  memorySize: number; // KiB
  iterations: number;
  parallelism: number;
  hashLength: number;
}

export interface VaultMetadata {
  schemaVersion: 1;
  keyEpoch: number;
  deviceId: string;
  createdAt: string;
  saltB64: string;
  argon2: VaultArgon2Params;
  wrappedDekByPassphrase: EncryptedEnvelope;
  wrappedDekByRecovery: EncryptedEnvelope;
}

export interface EncryptedEnvelope {
  schemaVersion: 1;
  keyEpoch: number;
  aad: string;
  ivB64: string;
  ciphertextB64: string;
}

export interface ChangeOperation {
  opId: string;
  deviceId: string;
  seq: number;
  recordId: string;
  kind: RecordKind;
  baseRevision: number;
  clock: number;
  timestamp: string;
  patch: Record<string, unknown>;
}

export interface EnabledModules {
  plan: boolean;
  money: boolean;
  library: boolean;
  habits: boolean;
  goals: boolean;
}

export interface AutoCategoryRule {
  id: string;
  keyword: string;
  category: string;
}

export interface AppSettings {
  theme: ThemeMode;
  autoLockMinutes: number;
  defaultCurrency: string;
  googleClientId: string;
  googleUserEmail: string | null;
  lastBackupAt: string | null;
  lastSyncAt: string | null;
  remindersEnabled: boolean;
  defaultReminderMinutes: number;
  onboardingCompleted: boolean;
  enabledModules: EnabledModules;
  autoCategoryRules: AutoCategoryRule[];
  dashboardWidgets: Array<'today-tasks' | 'money-pulse' | 'habits' | 'journal-prompt' | 'goals'>;
}
