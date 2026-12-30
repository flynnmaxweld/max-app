import {
  VaultCryptoError,
  createVault as cryptoCreateVault,
  decryptJson,
  encryptJson,
  rewrapPassphrase,
  rotateDataKey as cryptoRotateDataKey,
  unlockWithPassphrase as cryptoUnlockWithPassphrase,
  unlockWithRecoveryKey as cryptoUnlockWithRecoveryKey,
  wipeBytes,
} from '../crypto/vaultCrypto';
import type {
  AnyMaxRecord,
  AppSettings,
  ChangeOperation,
  EncryptedEnvelope,
  RecordKind,
  VaultMetadata,
} from '../types/domain';
import { DEFAULT_AUTO_CATEGORY_RULES } from '../services/smsParser';
import {
  MaxDexieDb,
  requestPersistentStorage,
  type EncryptedOutboxRow,
  type EncryptedRecordRow,
} from './dexieDb';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  autoLockMinutes: 15,
  defaultCurrency: 'INR',
  googleClientId: '',
  googleUserEmail: null,
  lastBackupAt: null,
  lastSyncAt: null,
  remindersEnabled: true,
  defaultReminderMinutes: 15,
  onboardingCompleted: false,
  enabledModules: {
    plan: true,
    money: true,
    library: true,
    habits: true,
    goals: true,
  },
  autoCategoryRules: DEFAULT_AUTO_CATEGORY_RULES,
  dashboardWidgets: ['today-tasks', 'money-pulse', 'habits', 'journal-prompt', 'goals'],
};

export interface FieldVersionMeta {
  clock: number;
  deviceId: string;
  revision: number;
  opId: string;
}

export interface RecordSyncMeta {
  appliedOpIds: string[];
  fieldVersions: Record<string, FieldVersionMeta>;
  deletedAtRevision: number | null;
  lastEditedAtRevision: number;
}

export interface PersistedSyncState {
  deviceId: string;
  localClock: number;
  localSeq: number;
  remoteSeqs: Record<string, number>; // remoteDeviceId -> highest contiguous seq applied
  seenOpIds: string[];
  recordMeta: Record<string, RecordSyncMeta>;
  lastSnapshotEpoch: number;
  acknowledgedSnapshotEpoch: number;
  knownDevices: string[];
  hasSyncedWithCloud: boolean;
  lastUploadedSeq: number;
}

export interface EncryptedVaultBackup {
  format: 'max-encrypted-backup-v1';
  exportedAt: string;
  metadata: VaultMetadata;
  records: Array<{
    id: string;
    kind: RecordKind;
    envelope: EncryptedEnvelope;
  }>;
  settings: EncryptedEnvelope | null;
}

export const recordAad = (recordId: string, keyEpoch: number): string =>
  `record:${recordId}:epoch:${keyEpoch}`;

export const outboxAad = (opId: string, keyEpoch: number): string =>
  `outbox:${opId}:epoch:${keyEpoch}`;

export const settingsAad = (keyEpoch: number): string => `settings:primary:epoch:${keyEpoch}`;

export const syncStateAad = (keyEpoch: number): string => `syncstate:primary:epoch:${keyEpoch}`;

function generateOpId(deviceId: string): string {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return `${deviceId}:${globalThis.crypto.randomUUID()}`;
  }
  return `${deviceId}:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
    if (!deepEqual(objA[k], objB[k])) return false;
  }
  return true;
}

const SYSTEM_MANAGED_FIELDS = new Set([
  'id',
  'kind',
  'revision',
  'clock',
  'updatedBy',
  'updatedAt',
  'conflicts',
]);

function createDefaultSyncState(deviceId: string): PersistedSyncState {
  return {
    deviceId,
    localClock: 0,
    localSeq: 0,
    remoteSeqs: {},
    seenOpIds: [],
    recordMeta: {},
    lastSnapshotEpoch: 0,
    acknowledgedSnapshotEpoch: 0,
    knownDevices: [deviceId],
    hasSyncedWithCloud: false,
    lastUploadedSeq: 0,
  };
}

export class VaultRepository {
  readonly db: MaxDexieDb;
  private metadata: VaultMetadata | null = null;
  private dek: CryptoKey | null = null;
  private dekRaw: Uint8Array | null = null;
  private unlocked = false;
  private records = new Map<string, AnyMaxRecord>();
  private settings: AppSettings = { ...DEFAULT_APP_SETTINGS };
  private syncState: PersistedSyncState | null = null;
  private lockListeners = new Set<() => void>();

  constructor(dbOrName?: MaxDexieDb | string) {
    if (typeof dbOrName === 'string') {
      this.db = new MaxDexieDb(dbOrName);
    } else if (dbOrName) {
      this.db = dbOrName;
    } else {
      this.db = new MaxDexieDb();
    }
  }

  onLock(listener: () => void): () => void {
    this.lockListeners.add(listener);
    return () => {
      this.lockListeners.delete(listener);
    };
  }

  isUnlocked(): boolean {
    return this.unlocked && this.dek !== null && this.metadata !== null;
  }

  getDeviceId(): string | null {
    return this.metadata?.deviceId ?? this.syncState?.deviceId ?? null;
  }

  getKeyEpoch(): number {
    return this.metadata?.keyEpoch ?? 1;
  }

  getDek(): CryptoKey {
    if (!this.unlocked || !this.dek) {
      throw new Error('Vault is locked.');
    }
    return this.dek;
  }

  async hasVault(): Promise<boolean> {
    const row = await this.db.vaultMeta.get('primary');
    return Boolean(row?.metadata);
  }

  async getVaultMetadata(): Promise<VaultMetadata | null> {
    if (this.metadata) return this.metadata;
    const row = await this.db.vaultMeta.get('primary');
    return row?.metadata ?? null;
  }

  private assertUnlocked(): {
    metadata: VaultMetadata;
    dek: CryptoKey;
    dekRaw: Uint8Array;
    syncState: PersistedSyncState;
  } {
    if (!this.unlocked || !this.metadata || !this.dek || !this.dekRaw || !this.syncState) {
      throw new Error('Vault is locked. Unlock before accessing records.');
    }
    return {
      metadata: this.metadata,
      dek: this.dek,
      dekRaw: this.dekRaw,
      syncState: this.syncState,
    };
  }

  async createVault(
    passphrase: string,
    options?: {
      deviceId?: string;
      defaultCurrency?: string;
    }
  ): Promise<{ metadata: VaultMetadata; recoveryKey: string }> {
    const existing = await this.hasVault();
    if (existing) {
      throw new Error('A vault already exists on this device.');
    }

    const created = await cryptoCreateVault(passphrase, { deviceId: options?.deviceId });
    const initialSettings: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      defaultCurrency: options?.defaultCurrency ?? DEFAULT_APP_SETTINGS.defaultCurrency,
    };
    const initialSyncState = createDefaultSyncState(created.metadata.deviceId);

    const settingsEnvelope = await encryptJson(
      created.dek,
      initialSettings,
      settingsAad(created.metadata.keyEpoch),
      created.metadata.keyEpoch
    );
    const syncStateEnvelope = await encryptJson(
      created.dek,
      initialSyncState,
      syncStateAad(created.metadata.keyEpoch),
      created.metadata.keyEpoch
    );

    await this.db.transaction(
      'rw',
      this.db.vaultMeta,
      this.db.records,
      this.db.outbox,
      this.db.settings,
      this.db.syncState,
      async () => {
        await this.db.vaultMeta.put({ id: 'primary', metadata: created.metadata });
        await this.db.settings.put({
          id: 'primary',
          keyEpoch: created.metadata.keyEpoch,
          envelope: settingsEnvelope,
        });
        await this.db.syncState.put({
          id: 'primary',
          keyEpoch: created.metadata.keyEpoch,
          envelope: syncStateEnvelope,
        });
      }
    );

    this.metadata = created.metadata;
    this.dek = created.dek;
    this.dekRaw = created.dekRaw;
    this.records.clear();
    this.settings = initialSettings;
    this.syncState = initialSyncState;
    this.unlocked = true;

    void requestPersistentStorage();

    return { metadata: created.metadata, recoveryKey: created.recoveryKey };
  }

  async unlockWithPassphrase(passphrase: string): Promise<VaultMetadata> {
    const metaRow = await this.db.vaultMeta.get('primary');
    if (!metaRow) {
      throw new Error('No vault found on this device.');
    }
    const unlockedMaterial = await cryptoUnlockWithPassphrase(metaRow.metadata, passphrase);
    try {
      await this.hydrateUnlockedState(metaRow.metadata, unlockedMaterial.dek, unlockedMaterial.dekRaw);
      return metaRow.metadata;
    } catch (err) {
      wipeBytes(unlockedMaterial.dekRaw);
      throw err;
    }
  }

  async unlockWithRecoveryKey(recoveryKey: string): Promise<VaultMetadata> {
    const metaRow = await this.db.vaultMeta.get('primary');
    if (!metaRow) {
      throw new Error('No vault found on this device.');
    }
    const unlockedMaterial = await cryptoUnlockWithRecoveryKey(metaRow.metadata, recoveryKey);
    try {
      await this.hydrateUnlockedState(metaRow.metadata, unlockedMaterial.dek, unlockedMaterial.dekRaw);
      return metaRow.metadata;
    } catch (err) {
      wipeBytes(unlockedMaterial.dekRaw);
      throw err;
    }
  }

  private async hydrateUnlockedState(
    metadata: VaultMetadata,
    dek: CryptoKey,
    dekRaw: Uint8Array
  ): Promise<void> {
    const [recordRows, settingsRow, syncStateRow] = await Promise.all([
      this.db.records.toArray(),
      this.db.settings.get('primary'),
      this.db.syncState.get('primary'),
    ]);

    const nextMap = new Map<string, AnyMaxRecord>();
    for (const row of recordRows) {
      const expectedAad = recordAad(row.id, row.envelope.keyEpoch);
      const record = await decryptJson<AnyMaxRecord>(dek, row.envelope, expectedAad);
      nextMap.set(record.id, record);
    }

    const nextSettings = settingsRow
      ? await decryptJson<AppSettings>(
          dek,
          settingsRow.envelope,
          settingsAad(settingsRow.envelope.keyEpoch)
        )
      : { ...DEFAULT_APP_SETTINGS };

    const nextSyncState = syncStateRow
      ? await decryptJson<PersistedSyncState>(
          dek,
          syncStateRow.envelope,
          syncStateAad(syncStateRow.envelope.keyEpoch)
        )
      : createDefaultSyncState(metadata.deviceId);

    this.metadata = metadata;
    this.dek = dek;
    this.dekRaw = dekRaw;
    this.records = nextMap;
    this.settings = { ...DEFAULT_APP_SETTINGS, ...nextSettings };
    this.syncState = nextSyncState;
    this.unlocked = true;

    void requestPersistentStorage();
  }

  lock(): void {
    this.records.clear();
    this.dek = null;
    wipeBytes(this.dekRaw);
    this.dekRaw = null;
    this.syncState = null;
    this.settings = { ...DEFAULT_APP_SETTINGS };
    this.unlocked = false;

    for (const listener of this.lockListeners) {
      try {
        listener();
      } catch {
        // Never allow a listener error to keep the vault unlocked
      }
    }
  }

  async changePassphrase(currentPassphrase: string, newPassphrase: string): Promise<VaultMetadata> {
    const { metadata } = this.assertUnlocked();
    // Verify current passphrase before re-wrapping
    const verified = await cryptoUnlockWithPassphrase(metadata, currentPassphrase);
    try {
      const updated = await rewrapPassphrase(metadata, verified.dekRaw, newPassphrase);
      await this.db.vaultMeta.put({ id: 'primary', metadata: updated });
      this.metadata = updated;
      return updated;
    } finally {
      wipeBytes(verified.dekRaw);
    }
  }

  async rotateDataKey(
    passphrase: string,
    newRecoveryKey?: string
  ): Promise<{ metadata: VaultMetadata; recoveryKey: string }> {
    const { metadata, dek: oldDek, dekRaw: oldDekRaw, syncState } = this.assertUnlocked();
    const rotated = await cryptoRotateDataKey(metadata, passphrase, newRecoveryKey);
    const nextEpoch = rotated.metadata.keyEpoch;

    const outboxRows = await this.db.outbox.toArray();
    const decryptedOutbox: ChangeOperation[] = [];
    for (const row of outboxRows) {
      const op = await decryptJson<ChangeOperation>(
        oldDek,
        row.envelope,
        outboxAad(row.opId, row.envelope.keyEpoch)
      );
      decryptedOutbox.push(op);
    }

    const newRecordRows: EncryptedRecordRow[] = [];
    for (const record of this.records.values()) {
      const envelope = await encryptJson(
        rotated.dek,
        record,
        recordAad(record.id, nextEpoch),
        nextEpoch
      );
      newRecordRows.push({
        id: record.id,
        kind: record.kind,
        keyEpoch: nextEpoch,
        envelope,
      });
    }

    const newOutboxRows: EncryptedOutboxRow[] = [];
    for (const op of decryptedOutbox) {
      const envelope = await encryptJson(rotated.dek, op, outboxAad(op.opId, nextEpoch), nextEpoch);
      newOutboxRows.push({
        opId: op.opId,
        seq: op.seq,
        keyEpoch: nextEpoch,
        envelope,
      });
    }

    const newSettingsEnv = await encryptJson(
      rotated.dek,
      this.settings,
      settingsAad(nextEpoch),
      nextEpoch
    );
    const newSyncStateEnv = await encryptJson(
      rotated.dek,
      syncState,
      syncStateAad(nextEpoch),
      nextEpoch
    );

    await this.db.transaction(
      'rw',
      this.db.vaultMeta,
      this.db.records,
      this.db.outbox,
      this.db.settings,
      this.db.syncState,
      async () => {
        await this.db.vaultMeta.put({ id: 'primary', metadata: rotated.metadata });
        await this.db.records.clear();
        if (newRecordRows.length > 0) await this.db.records.bulkPut(newRecordRows);
        await this.db.outbox.clear();
        if (newOutboxRows.length > 0) await this.db.outbox.bulkPut(newOutboxRows);
        await this.db.settings.put({ id: 'primary', keyEpoch: nextEpoch, envelope: newSettingsEnv });
        await this.db.syncState.put({ id: 'primary', keyEpoch: nextEpoch, envelope: newSyncStateEnv });
      }
    );

    wipeBytes(oldDekRaw);
    this.metadata = rotated.metadata;
    this.dek = rotated.dek;
    this.dekRaw = rotated.dekRaw;

    return { metadata: rotated.metadata, recoveryKey: rotated.recoveryKey };
  }

  getRecord<T extends AnyMaxRecord = AnyMaxRecord>(id: string): T | undefined {
    this.assertUnlocked();
    return this.records.get(id) as T | undefined;
  }

  getAllRecords(includeDeleted = false): AnyMaxRecord[] {
    this.assertUnlocked();
    const list: AnyMaxRecord[] = [];
    for (const rec of this.records.values()) {
      if (includeDeleted || !rec.deleted) {
        list.push(rec);
      }
    }
    return list;
  }

  getRecordsByKind<K extends RecordKind>(
    kind: K,
    includeDeleted = false
  ): Array<Extract<AnyMaxRecord, { kind: K }>> {
    this.assertUnlocked();
    const out: Array<Extract<AnyMaxRecord, { kind: K }>> = [];
    for (const rec of this.records.values()) {
      if (rec.kind === kind && (includeDeleted || !rec.deleted)) {
        out.push(rec as Extract<AnyMaxRecord, { kind: K }>);
      }
    }
    return out;
  }

  async saveRecord<T extends AnyMaxRecord>(
    input: T,
    explicitChangedFields?: string[]
  ): Promise<{ record: T; op: ChangeOperation }> {
    const { metadata, dek, syncState } = this.assertUnlocked();
    const existing = this.records.get(input.id);
    const now = new Date().toISOString();

    const nextClock = syncState.localClock + 1;
    const baseRevision = existing ? existing.revision : 0;
    const nextRevision = baseRevision + 1;
    const nextSeq = syncState.localSeq + 1;
    const opId = generateOpId(metadata.deviceId);

    const patch: Record<string, unknown> = {};
    const recordObj = input as unknown as Record<string, unknown>;
    const existingObj = existing as unknown as Record<string, unknown> | undefined;

    if (!existingObj) {
      for (const [k, v] of Object.entries(recordObj)) {
        if (!SYSTEM_MANAGED_FIELDS.has(k)) {
          patch[k] = v;
        }
      }
    } else if (explicitChangedFields && explicitChangedFields.length > 0) {
      for (const field of explicitChangedFields) {
        patch[field] = recordObj[field];
      }
    } else {
      const allKeys = new Set([...Object.keys(existingObj), ...Object.keys(recordObj)]);
      for (const k of allKeys) {
        if (SYSTEM_MANAGED_FIELDS.has(k)) continue;
        if (!deepEqual(existingObj[k], recordObj[k])) {
          patch[k] = recordObj[k];
        }
      }
    }

    // Track resolved conflicts if caller cleared any ConflictEntry items
    if (existing && existing.conflicts.length > input.conflicts.length) {
      const remainingOpIds = new Set(input.conflicts.map((c) => c.opId));
      const resolvedOpIds = existing.conflicts
        .filter((c) => !remainingOpIds.has(c.opId))
        .map((c) => c.opId);
      if (resolvedOpIds.length > 0) {
        patch.__resolvedConflictOpIds = resolvedOpIds;
      }
    }

    const updatedRecord: T = {
      ...input,
      revision: nextRevision,
      clock: nextClock,
      updatedBy: metadata.deviceId,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    };

    const op: ChangeOperation = {
      opId,
      deviceId: metadata.deviceId,
      seq: nextSeq,
      recordId: updatedRecord.id,
      kind: updatedRecord.kind,
      baseRevision,
      clock: nextClock,
      timestamp: now,
      patch,
    };

    // Update sync state metadata for conflict detection
    const nextSyncState: PersistedSyncState = {
      ...syncState,
      localClock: nextClock,
      localSeq: nextSeq,
      seenOpIds: appendSeenOpId(syncState.seenOpIds, opId),
      recordMeta: { ...syncState.recordMeta },
    };

    const prevMeta = nextSyncState.recordMeta[updatedRecord.id] ?? {
      appliedOpIds: [],
      fieldVersions: {},
      deletedAtRevision: null,
      lastEditedAtRevision: 0,
    };
    const nextFieldVersions = { ...prevMeta.fieldVersions };
    for (const field of Object.keys(patch)) {
      if (field.startsWith('__')) continue;
      nextFieldVersions[field] = {
        clock: nextClock,
        deviceId: metadata.deviceId,
        revision: nextRevision,
        opId,
      };
    }
    const isDelete = patch.deleted === true;
    nextSyncState.recordMeta[updatedRecord.id] = {
      appliedOpIds: appendSeenOpId(prevMeta.appliedOpIds, opId),
      fieldVersions: nextFieldVersions,
      deletedAtRevision: isDelete ? nextRevision : prevMeta.deletedAtRevision,
      lastEditedAtRevision: isDelete ? prevMeta.lastEditedAtRevision : nextRevision,
    };

    const recordEnvelope = await encryptJson(
      dek,
      updatedRecord,
      recordAad(updatedRecord.id, metadata.keyEpoch),
      metadata.keyEpoch
    );
    const outboxEnvelope = await encryptJson(
      dek,
      op,
      outboxAad(op.opId, metadata.keyEpoch),
      metadata.keyEpoch
    );
    const syncStateEnvelope = await encryptJson(
      dek,
      nextSyncState,
      syncStateAad(metadata.keyEpoch),
      metadata.keyEpoch
    );

    await this.db.transaction(
      'rw',
      this.db.records,
      this.db.outbox,
      this.db.syncState,
      async () => {
        await this.db.records.put({
          id: updatedRecord.id,
          kind: updatedRecord.kind,
          keyEpoch: metadata.keyEpoch,
          envelope: recordEnvelope,
        });
        await this.db.outbox.put({
          opId: op.opId,
          seq: op.seq,
          keyEpoch: metadata.keyEpoch,
          envelope: outboxEnvelope,
        });
        await this.db.syncState.put({
          id: 'primary',
          keyEpoch: metadata.keyEpoch,
          envelope: syncStateEnvelope,
        });
      }
    );

    this.records.set(updatedRecord.id, updatedRecord);
    this.syncState = nextSyncState;
    return { record: updatedRecord, op };
  }

  async softDeleteRecord(id: string): Promise<{ record: AnyMaxRecord; op: ChangeOperation } | null> {
    const existing = this.getRecord(id);
    if (!existing) return null;
    if (existing.deleted) return null;
    return this.saveRecord({ ...existing, deleted: true }, ['deleted']);
  }

  getSettings(): AppSettings {
    this.assertUnlocked();
    return { ...this.settings };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const { metadata, dek } = this.assertUnlocked();
    const nextSettings: AppSettings = {
      ...this.settings,
      ...patch,
    };
    const envelope = await encryptJson(
      dek,
      nextSettings,
      settingsAad(metadata.keyEpoch),
      metadata.keyEpoch
    );
    await this.db.settings.put({
      id: 'primary',
      keyEpoch: metadata.keyEpoch,
      envelope,
    });
    this.settings = nextSettings;
    return { ...nextSettings };
  }

  getSyncState(): PersistedSyncState {
    const { syncState } = this.assertUnlocked();
    return structuredClone(syncState);
  }

  async saveSyncState(next: PersistedSyncState): Promise<void> {
    const { metadata, dek } = this.assertUnlocked();
    const envelope = await encryptJson(
      dek,
      next,
      syncStateAad(metadata.keyEpoch),
      metadata.keyEpoch
    );
    await this.db.syncState.put({
      id: 'primary',
      keyEpoch: metadata.keyEpoch,
      envelope,
    });
    this.syncState = next;
  }

  async getOutboxOps(): Promise<ChangeOperation[]> {
    const { dek } = this.assertUnlocked();
    const rows = await this.db.outbox.orderBy('seq').toArray();
    const ops: ChangeOperation[] = [];
    for (const row of rows) {
      const op = await decryptJson<ChangeOperation>(
        dek,
        row.envelope,
        outboxAad(row.opId, row.envelope.keyEpoch)
      );
      ops.push(op);
    }
    return ops;
  }

  async removeOutboxOps(opIds: string[]): Promise<void> {
    this.assertUnlocked();
    if (opIds.length === 0) return;
    await this.db.outbox.bulkDelete(opIds);
  }

  /**
   * Used by SyncEngine to persist merged remote records without generating new outbox changes.
   */
  async applySyncedRecords(
    recordsToSave: AnyMaxRecord[],
    nextSyncState: PersistedSyncState
  ): Promise<void> {
    const { metadata, dek } = this.assertUnlocked();
    const rows: EncryptedRecordRow[] = [];
    for (const rec of recordsToSave) {
      const envelope = await encryptJson(
        dek,
        rec,
        recordAad(rec.id, metadata.keyEpoch),
        metadata.keyEpoch
      );
      rows.push({
        id: rec.id,
        kind: rec.kind,
        keyEpoch: metadata.keyEpoch,
        envelope,
      });
    }
    const syncStateEnv = await encryptJson(
      dek,
      nextSyncState,
      syncStateAad(metadata.keyEpoch),
      metadata.keyEpoch
    );

    await this.db.transaction('rw', this.db.records, this.db.syncState, async () => {
      if (rows.length > 0) {
        await this.db.records.bulkPut(rows);
      }
      await this.db.syncState.put({
        id: 'primary',
        keyEpoch: metadata.keyEpoch,
        envelope: syncStateEnv,
      });
    });

    for (const rec of recordsToSave) {
      this.records.set(rec.id, rec);
    }
    this.syncState = nextSyncState;
  }

  async exportEncryptedBackup(): Promise<EncryptedVaultBackup> {
    const { metadata } = this.assertUnlocked();
    const [recordRows, settingsRow] = await Promise.all([
      this.db.records.toArray(),
      this.db.settings.get('primary'),
    ]);
    return {
      format: 'max-encrypted-backup-v1',
      exportedAt: new Date().toISOString(),
      metadata,
      records: recordRows.map((r) => ({
        id: r.id,
        kind: r.kind,
        envelope: r.envelope,
      })),
      settings: settingsRow?.envelope ?? null,
    };
  }

  /**
   * Verifies every envelope in the backup BEFORE overwriting local Dexie tables,
   * so a wrong passphrase/recovery key or tampered backup never damages local data.
   */
  async restoreFromEncryptedBackup(
    backupInput: EncryptedVaultBackup | string,
    secret: string,
    mode: 'passphrase' | 'recovery' = 'passphrase'
  ): Promise<{ metadata: VaultMetadata; recordCount: number }> {
    const backup: EncryptedVaultBackup =
      typeof backupInput === 'string' ? (JSON.parse(backupInput) as EncryptedVaultBackup) : backupInput;

    if (!backup || backup.format !== 'max-encrypted-backup-v1' || !backup.metadata) {
      throw new VaultCryptoError('TAMPERED_OR_INVALID_ENVELOPE', 'Invalid encrypted backup format.');
    }

    const unlocked =
      mode === 'recovery'
        ? await cryptoUnlockWithRecoveryKey(backup.metadata, secret)
        : await cryptoUnlockWithPassphrase(backup.metadata, secret);

    const verifiedRecords = new Map<string, AnyMaxRecord>();
    try {
      for (const item of backup.records) {
        const expectedAad = recordAad(item.id, item.envelope.keyEpoch);
        const rec = await decryptJson<AnyMaxRecord>(unlocked.dek, item.envelope, expectedAad);
        if (rec.id !== item.id) {
          throw new VaultCryptoError('AAD_MISMATCH', 'Backup record ID mismatch.');
        }
        verifiedRecords.set(rec.id, rec);
      }

      const restoredSettings = backup.settings
        ? await decryptJson<AppSettings>(
            unlocked.dek,
            backup.settings,
            settingsAad(backup.settings.keyEpoch)
          )
        : { ...DEFAULT_APP_SETTINGS };

      const restoredSyncState = createDefaultSyncState(backup.metadata.deviceId);
      const syncStateEnv = await encryptJson(
        unlocked.dek,
        restoredSyncState,
        syncStateAad(backup.metadata.keyEpoch),
        backup.metadata.keyEpoch
      );

      await this.db.transaction(
        'rw',
        this.db.vaultMeta,
        this.db.records,
        this.db.outbox,
        this.db.settings,
        this.db.syncState,
        async () => {
          await this.db.vaultMeta.put({ id: 'primary', metadata: backup.metadata });
          await this.db.records.clear();
          if (backup.records.length > 0) {
            await this.db.records.bulkPut(
              backup.records.map((r) => ({
                id: r.id,
                kind: r.kind,
                keyEpoch: r.envelope.keyEpoch,
                envelope: r.envelope,
              }))
            );
          }
          await this.db.outbox.clear();
          if (backup.settings) {
            await this.db.settings.put({
              id: 'primary',
              keyEpoch: backup.settings.keyEpoch,
              envelope: backup.settings,
            });
          } else {
            await this.db.settings.clear();
          }
          await this.db.syncState.put({
            id: 'primary',
            keyEpoch: backup.metadata.keyEpoch,
            envelope: syncStateEnv,
          });
        }
      );

      wipeBytes(this.dekRaw);
      this.metadata = backup.metadata;
      this.dek = unlocked.dek;
      this.dekRaw = unlocked.dekRaw;
      this.records = verifiedRecords;
      this.settings = { ...DEFAULT_APP_SETTINGS, ...restoredSettings };
      this.syncState = restoredSyncState;
      this.unlocked = true;

      return { metadata: backup.metadata, recordCount: verifiedRecords.size };
    } catch (err) {
      wipeBytes(unlocked.dekRaw);
      throw err;
    }
  }

  /**
   * Restores a clean device from cloud vault metadata + decrypted records/syncState
   * (e.g. after signing into Google Drive and unlocking with Recovery Key).
   */
  async restoreFromCloudSnapshot(
    metadata: VaultMetadata,
    dek: CryptoKey,
    dekRaw: Uint8Array,
    records: AnyMaxRecord[],
    syncState: PersistedSyncState,
    settings?: AppSettings | null
  ): Promise<void> {
    const nextSettings: AppSettings = { ...DEFAULT_APP_SETTINGS, ...(settings ?? {}) };
    const recordRows: EncryptedRecordRow[] = [];
    for (const rec of records) {
      const envelope = await encryptJson(
        dek,
        rec,
        recordAad(rec.id, metadata.keyEpoch),
        metadata.keyEpoch
      );
      recordRows.push({
        id: rec.id,
        kind: rec.kind,
        keyEpoch: metadata.keyEpoch,
        envelope,
      });
    }
    const settingsEnv = await encryptJson(
      dek,
      nextSettings,
      settingsAad(metadata.keyEpoch),
      metadata.keyEpoch
    );
    const syncStateEnv = await encryptJson(
      dek,
      syncState,
      syncStateAad(metadata.keyEpoch),
      metadata.keyEpoch
    );

    await this.db.transaction(
      'rw',
      this.db.vaultMeta,
      this.db.records,
      this.db.outbox,
      this.db.settings,
      this.db.syncState,
      async () => {
        await this.db.vaultMeta.put({ id: 'primary', metadata });
        await this.db.records.clear();
        if (recordRows.length > 0) await this.db.records.bulkPut(recordRows);
        await this.db.outbox.clear();
        await this.db.settings.put({ id: 'primary', keyEpoch: metadata.keyEpoch, envelope: settingsEnv });
        await this.db.syncState.put({
          id: 'primary',
          keyEpoch: metadata.keyEpoch,
          envelope: syncStateEnv,
        });
      }
    );

    wipeBytes(this.dekRaw);
    this.metadata = metadata;
    this.dek = dek;
    this.dekRaw = dekRaw;
    this.records = new Map(records.map((r) => [r.id, r]));
    this.settings = nextSettings;
    this.syncState = syncState;
    this.unlocked = true;
  }
}

export function appendSeenOpId(existing: string[], opId: string, maxSize = 10000): string[] {
  if (existing.includes(opId)) return existing;
  const next = [...existing, opId];
  if (next.length > maxSize) {
    return next.slice(next.length - maxSize);
  }
  return next;
}
