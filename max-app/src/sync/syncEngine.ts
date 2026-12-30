import * as Y from 'yjs';
import {
  VaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  computeChecksumB64,
  decryptJson,
  encryptJson,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
  wipeBytes,
} from '../crypto/vaultCrypto';
import {
  DEFAULT_APP_SETTINGS,
  appendSeenOpId,
  type PersistedSyncState,
  type RecordSyncMeta,
  type VaultRepository,
} from '../data/repository';
import type {
  AnyMaxRecord,
  ChangeOperation,
  ConflictEntry,
  EncryptedEnvelope,
  SyncStatus,
  VaultMetadata,
} from '../types/domain';
import {
  DRIVE_ROOT_FOLDER,
  SyncAuthError,
  SyncNetworkError,
  type RemoteFileMeta,
  type SyncAdapter,
} from './googleDriveAdapter';

export interface ChangeBatchPayload {
  schemaVersion: 1;
  deviceId: string;
  seq: number;
  keyEpoch: number;
  createdAt: string;
  operations: ChangeOperation[];
}

export interface SnapshotPayload {
  schemaVersion: 1;
  snapshotEpoch: number;
  keyEpoch: number;
  createdAt: string;
  records: AnyMaxRecord[];
  seenOpIds: string[];
  remoteSeqs: Record<string, number>;
  recordMeta: Record<string, RecordSyncMeta>;
  supersededSeqs: Record<string, number>;
}

export interface SnapshotManifest {
  schemaVersion: 1;
  snapshotEpoch: number;
  keyEpoch: number;
  compactingDeviceId: string | null;
  leaseExpiresAt: string | null;
  latestSnapshotPath: string | null;
  checksumB64: string | null;
  createdAt: string | null;
  supersededSeqs: Record<string, number>;
  acknowledgedBy: Record<string, number>;
  knownDevices: string[];
}

export interface DriveIntegrityIssue {
  kind: 'missing_vault' | 'missing_changes' | 'corrupted_file';
  path: string;
  message: string;
}

export interface SyncRunResult {
  status: SyncStatus;
  pushedOps: number;
  pulledOps: number;
  conflictsAdded: number;
  pendingGapDevices: string[];
  integrityIssues: DriveIntegrityIssue[];
  error?: string;
}

const VAULT_JSON_PATH = `${DRIVE_ROOT_FOLDER}/vault.json`;
const CHANGES_DIR = `${DRIVE_ROOT_FOLDER}/changes`;
const SNAPSHOTS_DIR = `${DRIVE_ROOT_FOLDER}/snapshots`;
const MANIFEST_PATH = `${SNAPSHOTS_DIR}/manifest.json`;
const BACKUPS_DIR = `${DRIVE_ROOT_FOLDER}/backups`;

export const formatChangeSeq = (seq: number): string => String(seq).padStart(6, '0');

export const parseChangeSeq = (fileName: string): number | null => {
  const m = /^(\d+)\.enc$/.exec(fileName);
  return m ? Number(m[1]) : null;
};

export const changeFileAad = (deviceId: string, seq: number, keyEpoch: number): string =>
  `change:${deviceId}:${seq}:epoch:${keyEpoch}`;

export const snapshotFileAad = (snapshotEpoch: number, keyEpoch: number): string =>
  `snapshot:${snapshotEpoch}:epoch:${keyEpoch}`;

export const backupFileAad = (backupId: string, keyEpoch: number): string =>
  `backup:${backupId}:epoch:${keyEpoch}`;

function compareLogicalOrder(
  aClock: number,
  aDevice: string,
  bClock: number,
  bDevice: string
): number {
  if (aClock !== bClock) return aClock - bClock;
  if (aDevice === bDevice) return 0;
  return aDevice < bDevice ? -1 : 1;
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

function createEmptyRecordShell(op: ChangeOperation): AnyMaxRecord {
  const base = {
    id: op.recordId,
    kind: op.kind,
    deleted: Boolean(op.patch.deleted),
    revision: 0,
    clock: op.clock,
    updatedBy: op.deviceId,
    createdAt: typeof op.patch.createdAt === 'string' ? op.patch.createdAt : op.timestamp,
    updatedAt: op.timestamp,
    tags: Array.isArray(op.patch.tags) ? (op.patch.tags as string[]) : [],
    links: Array.isArray(op.patch.links) ? (op.patch.links as string[]) : [],
    conflicts: [] as ConflictEntry[],
  };
  return {
    ...base,
    ...op.patch,
    id: op.recordId,
    kind: op.kind,
  } as AnyMaxRecord;
}

function mergeYjsBase64(localB64: string, remoteB64: string): string {
  const localBytes = base64ToBytes(localB64);
  const remoteBytes = base64ToBytes(remoteB64);
  const merged = Y.mergeUpdates([localBytes, remoteBytes]);
  return bytesToBase64(merged);
}

export interface BackupRetentionItem {
  name: string;
  path: string;
  dateStr: string; // YYYY-MM-DD
  timestampMs: number;
}

function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Computes which backups to keep under the 7 daily + 4 weekly + 12 monthly retention policy
 * (PRD 12.4, maximum 23 retained backups).
 */
export function planBackupRetention<T extends BackupRetentionItem>(
  items: T[]
): { keep: T[]; delete: T[] } {
  const sorted = [...items].sort((a, b) => b.timestampMs - a.timestampMs);
  const keepPaths = new Set<string>();

  // 7 most recent distinct days
  const dailySeen = new Set<string>();
  for (const item of sorted) {
    if (dailySeen.size >= 7) break;
    if (!dailySeen.has(item.dateStr)) {
      dailySeen.add(item.dateStr);
      keepPaths.add(item.path);
    }
  }

  // 4 most recent distinct ISO weeks
  const weeklySeen = new Set<string>();
  for (const item of sorted) {
    if (weeklySeen.size >= 4) break;
    const weekKey = getIsoWeekKey(item.dateStr);
    if (!weeklySeen.has(weekKey)) {
      weeklySeen.add(weekKey);
      keepPaths.add(item.path);
    }
  }

  // 12 most recent distinct months
  const monthlySeen = new Set<string>();
  for (const item of sorted) {
    if (monthlySeen.size >= 12) break;
    const monthKey = item.dateStr.slice(0, 7);
    if (!monthlySeen.has(monthKey)) {
      monthlySeen.add(monthKey);
      keepPaths.add(item.path);
    }
  }

  const keep: T[] = [];
  const del: T[] = [];
  for (const item of sorted) {
    if (keepPaths.has(item.path)) {
      keep.push(item);
    } else {
      del.push(item);
    }
  }
  return { keep, delete: del };
}

export function extractDateFromBackupName(name: string): { dateStr: string; timestampMs: number } | null {
  const match = /^backup-(\d{4}-\d{2}-\d{2})(?:T(\d{2})-(\d{2})-(\d{2})Z)?/.exec(name);
  if (!match) return null;
  const dateStr = match[1];
  const hh = match[2] ?? '00';
  const mm = match[3] ?? '00';
  const ss = match[4] ?? '00';
  const ts = Date.parse(`${dateStr}T${hh}:${mm}:${ss}Z`);
  return {
    dateStr,
    timestampMs: Number.isFinite(ts) ? ts : Date.parse(`${dateStr}T00:00:00Z`),
  };
}

export class SyncEngine {
  readonly repo: VaultRepository;
  readonly adapter: SyncAdapter;
  private syncing = false;

  constructor(repo: VaultRepository, adapter: SyncAdapter) {
    this.repo = repo;
    this.adapter = adapter;
  }

  isSyncing(): boolean {
    return this.syncing;
  }

  async sync(): Promise<SyncRunResult> {
    if (!this.repo.isUnlocked()) {
      return {
        status: 'Saved on device',
        pushedOps: 0,
        pulledOps: 0,
        conflictsAdded: 0,
        pendingGapDevices: [],
        integrityIssues: [],
        error: 'Vault is locked',
      };
    }

    if (!this.adapter.isConnected()) {
      return {
        status: 'Reconnect',
        pushedOps: 0,
        pulledOps: 0,
        conflictsAdded: 0,
        pendingGapDevices: [],
        integrityIssues: [],
      };
    }

    if (this.syncing) {
      return {
        status: 'Syncing',
        pushedOps: 0,
        pulledOps: 0,
        conflictsAdded: 0,
        pendingGapDevices: [],
        integrityIssues: [],
      };
    }

    this.syncing = true;
    try {
      const metadata = (await this.repo.getVaultMetadata())!;
      const dek = this.repo.getDek();
      const deviceId = metadata.deviceId;
      let syncState = this.repo.getSyncState();
      const integrityIssues: DriveIntegrityIssue[] = [];

      await this.adapter.ensureLayout(deviceId);

      // 1. Check / upload vault.json
      const remoteVaultText = await this.adapter.readText(VAULT_JSON_PATH);
      if (!remoteVaultText) {
        if (syncState.hasSyncedWithCloud) {
          integrityIssues.push({
            kind: 'missing_vault',
            path: VAULT_JSON_PATH,
            message: 'vault.json was deleted from Drive. Local data kept; you can re-upload.',
          });
        }
        await this.adapter.writeText(VAULT_JSON_PATH, JSON.stringify(metadata, null, 2));
      } else {
        try {
          const remoteMeta = JSON.parse(remoteVaultText) as VaultMetadata;
          if (remoteMeta.keyEpoch > metadata.keyEpoch) {
            throw new Error(
              `Remote vault keyEpoch (${remoteMeta.keyEpoch}) is newer than local (${metadata.keyEpoch}). Re-unlock with updated key.`
            );
          }
          // If local rotated keyEpoch ahead of remote, publish new vault.json
          if (metadata.keyEpoch > remoteMeta.keyEpoch) {
            await this.adapter.writeText(VAULT_JSON_PATH, JSON.stringify(metadata, null, 2));
          }
        } catch (err) {
          if (err instanceof SyntaxError) {
            integrityIssues.push({
              kind: 'corrupted_file',
              path: VAULT_JSON_PATH,
              message: 'vault.json in Drive was corrupted. Local data kept.',
            });
          } else {
            throw err;
          }
        }
      }

      // Detect if previously uploaded local change files were deleted externally in Drive
      const existingOwnFiles = await this.adapter.listFiles(`${CHANGES_DIR}/${deviceId}`);
      const existingOwnSeqs = new Set<number>();
      for (const f of existingOwnFiles) {
        const parsed = parseChangeSeq(f.name);
        if (parsed !== null) existingOwnSeqs.add(parsed);
      }

      const manifest = await this.readManifest();
      const supersededOwn = manifest?.supersededSeqs[deviceId] ?? 0;
      if (syncState.lastUploadedSeq > supersededOwn && !existingOwnSeqs.has(syncState.lastUploadedSeq)) {
        integrityIssues.push({
          kind: 'missing_changes',
          path: `${CHANGES_DIR}/${deviceId}/${formatChangeSeq(syncState.lastUploadedSeq)}.enc`,
          message:
            'Some uploaded change files were deleted in Drive. Local data kept; re-upload available.',
        });
      }

      // 2. Push pending local outbox as an append-only numbered .enc file
      const outboxOps = await this.repo.getOutboxOps();
      let pushedOps = 0;
      if (outboxOps.length > 0) {
        const maxRemoteOwnSeq =
          existingOwnSeqs.size > 0 ? Math.max(...existingOwnSeqs) : 0;
        let nextBatchSeq = Math.max(syncState.lastUploadedSeq, maxRemoteOwnSeq) + 1;

        // Check if a previous interrupted upload actually landed at lastUploadedSeq + 1
        const candidateSeq = syncState.lastUploadedSeq + 1;
        if (existingOwnSeqs.has(candidateSeq)) {
          const candidatePath = `${CHANGES_DIR}/${deviceId}/${formatChangeSeq(candidateSeq)}.enc`;
          const candidateText = await this.adapter.readText(candidatePath);
          if (candidateText) {
            try {
              const env = JSON.parse(candidateText) as EncryptedEnvelope;
              const payload = await decryptJson<ChangeBatchPayload>(
                dek,
                env,
                changeFileAad(deviceId, candidateSeq, env.keyEpoch)
              );
              const uploadedOpIds = new Set(payload.operations.map((o) => o.opId));
              const alreadyUploaded = outboxOps
                .filter((o) => uploadedOpIds.has(o.opId))
                .map((o) => o.opId);
              if (alreadyUploaded.length > 0) {
                await this.repo.removeOutboxOps(alreadyUploaded);
                syncState = {
                  ...syncState,
                  lastUploadedSeq: Math.max(syncState.lastUploadedSeq, candidateSeq),
                };
                await this.repo.saveSyncState(syncState);
              }
            } catch {
              // Ignore undecryptable candidate; proceed with nextBatchSeq
            }
          }
        }

        const remainingOps = await this.repo.getOutboxOps();
        if (remainingOps.length > 0) {
          nextBatchSeq =
            Math.max(
              syncState.lastUploadedSeq,
              existingOwnSeqs.size > 0 ? Math.max(...existingOwnSeqs) : 0
            ) + 1;
          const batchPayload: ChangeBatchPayload = {
            schemaVersion: 1,
            deviceId,
            seq: nextBatchSeq,
            keyEpoch: metadata.keyEpoch,
            createdAt: new Date().toISOString(),
            operations: remainingOps,
          };
          const envelope = await encryptJson(
            dek,
            batchPayload,
            changeFileAad(deviceId, nextBatchSeq, metadata.keyEpoch),
            metadata.keyEpoch
          );
          const path = `${CHANGES_DIR}/${deviceId}/${formatChangeSeq(nextBatchSeq)}.enc`;
          await this.adapter.writeText(path, JSON.stringify(envelope));
          await this.repo.removeOutboxOps(remainingOps.map((o) => o.opId));
          pushedOps = remainingOps.length;
          syncState = {
            ...syncState,
            lastUploadedSeq: nextBatchSeq,
            hasSyncedWithCloud: true,
          };
          await this.repo.saveSyncState(syncState);
        }
      }

      // 3. Pull remote changes from all other devices with contiguous sequence tracking
      const deviceFolders = await this.adapter.listSubfolders(CHANGES_DIR);
      const knownDevicesSet = new Set<string>([...syncState.knownDevices, deviceId, ...deviceFolders]);
      syncState = { ...syncState, knownDevices: Array.from(knownDevicesSet) };

      let pulledOps = 0;
      let conflictsAdded = 0;
      const pendingGapDevices: string[] = [];
      const dirtyRecords = new Map<string, AnyMaxRecord>();

      // If this device is far behind and there is a valid snapshot newer than our lastSnapshotEpoch,
      // optionally acknowledge snapshot if we have all data, or apply snapshot if brand-new.
      if (manifest && manifest.latestSnapshotPath && manifest.snapshotEpoch > syncState.lastSnapshotEpoch) {
        // Acknowledge snapshot epoch once we've synced past its supersededSeqs
        const canAck = Object.entries(manifest.supersededSeqs).every(([dev, supSeq]) => {
          if (dev === deviceId) return syncState.lastUploadedSeq >= supSeq;
          return (syncState.remoteSeqs[dev] ?? 0) >= supSeq;
        });
        if (canAck) {
          syncState = {
            ...syncState,
            lastSnapshotEpoch: manifest.snapshotEpoch,
            acknowledgedSnapshotEpoch: manifest.snapshotEpoch,
          };
        }
      }

      for (const remoteDevice of deviceFolders) {
        if (remoteDevice === deviceId) continue;

        const files = await this.adapter.listFiles(`${CHANGES_DIR}/${remoteDevice}`);
        const seqFiles = files
          .map((f) => ({ file: f, seq: parseChangeSeq(f.name) }))
          .filter((x): x is { file: RemoteFileMeta; seq: number } => x.seq !== null)
          .sort((a, b) => a.seq - b.seq);

        const seqMap = new Map<number, RemoteFileMeta>(seqFiles.map((x) => [x.seq, x.file]));
        let contiguous = syncState.remoteSeqs[remoteDevice] ?? 0;

        // If older changes were compacted into a snapshot we already have, start after superseded
        const maxAvailable = seqFiles.length > 0 ? seqFiles[seqFiles.length - 1].seq : contiguous;

        while (contiguous < maxAvailable) {
          const nextSeq = contiguous + 1;
          const fileMeta = seqMap.get(nextSeq);
          if (!fileMeta) {
            // Gap detected! Do not advance contiguous seq past the gap so missing file is retried next sync.
            pendingGapDevices.push(remoteDevice);
            break;
          }

          const rawText = await this.adapter.readText(fileMeta.path);
          if (!rawText) {
            pendingGapDevices.push(remoteDevice);
            break;
          }

          try {
            const envelope = JSON.parse(rawText) as EncryptedEnvelope;
            const payload = await decryptJson<ChangeBatchPayload>(
              dek,
              envelope,
              changeFileAad(remoteDevice, nextSeq, envelope.keyEpoch)
            );

            for (const op of payload.operations) {
              const res = this.applyRemoteOperationInMemory(op, dirtyRecords, syncState);
              syncState = res.syncState;
              if (res.applied) pulledOps += 1;
              conflictsAdded += res.conflictsAdded;
            }
            contiguous = nextSeq;
          } catch (err) {
            integrityIssues.push({
              kind: 'corrupted_file',
              path: fileMeta.path,
              message:
                err instanceof Error
                  ? `Failed to decrypt ${fileMeta.path}: ${err.message}`
                  : `Corrupted change file ${fileMeta.path}`,
            });
            break;
          }
        }

        syncState = {
          ...syncState,
          remoteSeqs: {
            ...syncState.remoteSeqs,
            [remoteDevice]: contiguous,
          },
        };
      }

      syncState = {
        ...syncState,
        hasSyncedWithCloud: true,
      };

      await this.repo.applySyncedRecords(Array.from(dirtyRecords.values()), syncState);
      await this.repo.updateSettings({ lastSyncAt: new Date().toISOString() });

      // Acknowledge latest snapshot epoch if caught up
      if (manifest && manifest.snapshotEpoch > 0) {
        const caughtUp = Object.entries(manifest.supersededSeqs).every(([dev, supSeq]) => {
          if (dev === deviceId) return syncState.lastUploadedSeq >= supSeq;
          return (syncState.remoteSeqs[dev] ?? 0) >= supSeq;
        });
        if (caughtUp && (manifest.acknowledgedBy[deviceId] ?? 0) < manifest.snapshotEpoch) {
          await this.acknowledgeSnapshotEpoch(manifest.snapshotEpoch);
        }
      }

      return {
        status: 'Synced',
        pushedOps,
        pulledOps,
        conflictsAdded,
        pendingGapDevices,
        integrityIssues,
      };
    } catch (err) {
      if (err instanceof SyncAuthError) {
        return {
          status: 'Reconnect',
          pushedOps: 0,
          pulledOps: 0,
          conflictsAdded: 0,
          pendingGapDevices: [],
          integrityIssues: [],
          error: err.message,
        };
      }
      if (err instanceof SyncNetworkError) {
        return {
          status: 'Saved on device',
          pushedOps: 0,
          pulledOps: 0,
          conflictsAdded: 0,
          pendingGapDevices: [],
          integrityIssues: [],
          error: err.message,
        };
      }
      throw err;
    } finally {
      this.syncing = false;
    }
  }

  private applyRemoteOperationInMemory(
    op: ChangeOperation,
    dirtyRecords: Map<string, AnyMaxRecord>,
    syncState: PersistedSyncState
  ): { applied: boolean; conflictsAdded: number; syncState: PersistedSyncState } {
    const res = this.applyRemoteOperationCore(
      op,
      dirtyRecords.get(op.recordId) ?? this.repo.getRecord(op.recordId),
      syncState
    );
    if (res.record) {
      dirtyRecords.set(op.recordId, res.record);
    }
    return {
      applied: res.applied,
      conflictsAdded: res.conflictsAdded,
      syncState: res.syncState,
    };
  }

  private applyRemoteOperationCore(
    op: ChangeOperation,
    existing: AnyMaxRecord | undefined,
    syncState: PersistedSyncState
  ): {
    applied: boolean;
    conflictsAdded: number;
    record: AnyMaxRecord | null;
    syncState: PersistedSyncState;
  } {
    if (syncState.seenOpIds.includes(op.opId)) {
      return { applied: false, conflictsAdded: 0, record: null, syncState };
    }

    const prevMeta: RecordSyncMeta = syncState.recordMeta[op.recordId] ?? {
      appliedOpIds: [],
      fieldVersions: {},
      deletedAtRevision: null,
      lastEditedAtRevision: 0,
    };

    if (prevMeta.appliedOpIds.includes(op.opId)) {
      return { applied: false, conflictsAdded: 0, record: null, syncState };
    }

    const nextClock = Math.max(syncState.localClock, op.clock) + 1;

    let nextRecord: AnyMaxRecord;
    let conflictsAdded = 0;
    const nextFieldVersions = { ...prevMeta.fieldVersions };
    let nextDeletedAtRev = prevMeta.deletedAtRevision;
    let nextEditedAtRev = prevMeta.lastEditedAtRevision;

    if (!existing) {
      nextRecord = createEmptyRecordShell(op);
      nextRecord.revision = 1;
      nextRecord.clock = op.clock;
      nextRecord.updatedBy = op.deviceId;
      nextRecord.updatedAt = op.timestamp;
      for (const field of Object.keys(op.patch)) {
        if (field.startsWith('__')) continue;
        nextFieldVersions[field] = {
          clock: op.clock,
          deviceId: op.deviceId,
          revision: 1,
          opId: op.opId,
        };
      }
      if (op.patch.deleted === true) {
        nextDeletedAtRev = 1;
      } else {
        nextEditedAtRev = 1;
      }
    } else {
      const nextRev = existing.revision + 1;
      const working = structuredClone(existing) as unknown as Record<string, unknown>;
      let nextConflicts: ConflictEntry[] = [...existing.conflicts];

      // Apply conflict resolutions if remote resolved a conflict
      const resolvedIds = op.patch.__resolvedConflictOpIds;
      if (Array.isArray(resolvedIds) && resolvedIds.length > 0) {
        const resolvedSet = new Set(resolvedIds.map(String));
        nextConflicts = nextConflicts.filter((c) => !resolvedSet.has(c.opId));
      }

      const patchEntries = Object.entries(op.patch).filter(([k]) => !k.startsWith('__'));
      const isRemoteDelete = op.patch.deleted === true;
      const isRemoteNonDeleteEdit = patchEntries.some(([k]) => k !== 'deleted');

      // Delete vs Edit rule (PRD 7.3): Keep the edit and flag it
      if (isRemoteDelete && !existing.deleted && prevMeta.lastEditedAtRevision > op.baseRevision) {
        working.deleted = false;
        nextConflicts = addConflictUnique(nextConflicts, {
          opId: op.opId,
          field: 'deleted',
          localValue: false,
          remoteValue: true,
          remoteDevice: op.deviceId,
          timestamp: op.timestamp,
        });
        conflictsAdded += 1;
      } else if (
        !isRemoteDelete &&
        isRemoteNonDeleteEdit &&
        existing.deleted &&
        prevMeta.deletedAtRevision !== null &&
        prevMeta.deletedAtRevision > op.baseRevision
      ) {
        working.deleted = false;
        nextConflicts = addConflictUnique(nextConflicts, {
          opId: op.opId,
          field: 'deleted',
          localValue: true,
          remoteValue: false,
          remoteDevice: op.deviceId,
          timestamp: op.timestamp,
        });
        conflictsAdded += 1;
      }

      const isConcurrentTransactionEdit =
        op.kind === 'transaction' &&
        existing.revision > op.baseRevision &&
        !isRemoteDelete &&
        patchEntries.length > 0;

      for (const [field, remoteVal] of patchEntries) {
        if (field === 'deleted' && isRemoteDelete && !existing.deleted && prevMeta.lastEditedAtRevision > op.baseRevision) {
          continue; // already handled above: keep edit & flag
        }

        // Yjs CRDT merge for Note / Journal rich text
        if (
          field === 'yjsUpdateB64' &&
          typeof working[field] === 'string' &&
          typeof remoteVal === 'string' &&
          working[field] &&
          remoteVal
        ) {
          working[field] = mergeYjsBase64(working[field] as string, remoteVal);
          nextFieldVersions[field] = {
            clock: Math.max(op.clock, prevMeta.fieldVersions[field]?.clock ?? 0),
            deviceId: op.deviceId,
            revision: nextRev,
            opId: op.opId,
          };
          continue;
        }

        const prevFieldVer = prevMeta.fieldVersions[field];
        const fieldModifiedConcurrently =
          prevFieldVer !== undefined && prevFieldVer.revision > op.baseRevision;

        if (!fieldModifiedConcurrently && !isConcurrentTransactionEdit) {
          working[field] = remoteVal;
          nextFieldVersions[field] = {
            clock: op.clock,
            deviceId: op.deviceId,
            revision: nextRev,
            opId: op.opId,
          };
        } else if (deepEqual(working[field], remoteVal)) {
          // Both devices wrote the exact same value; update metadata without conflict
          if (
            !prevFieldVer ||
            compareLogicalOrder(op.clock, op.deviceId, prevFieldVer.clock, prevFieldVer.deviceId) > 0
          ) {
            nextFieldVersions[field] = {
              clock: op.clock,
              deviceId: op.deviceId,
              revision: nextRev,
              opId: op.opId,
            };
          }
        } else {
          // Concurrent conflict: record ConflictEntry AND pick deterministic tie-breaker so
          // both devices converge to the exact same state regardless of sync order.
          const currentVer = prevFieldVer ?? {
            clock: existing.clock,
            deviceId: existing.updatedBy,
            revision: existing.revision,
            opId: '',
          };

          nextConflicts = addConflictUnique(nextConflicts, {
            opId: op.opId,
            field,
            localValue: working[field],
            remoteValue: remoteVal,
            remoteDevice: op.deviceId,
            timestamp: op.timestamp,
          });
          conflictsAdded += 1;

          const cmp = compareLogicalOrder(
            op.clock,
            op.deviceId,
            currentVer.clock,
            currentVer.deviceId
          );
          if (cmp > 0) {
            working[field] = remoteVal;
            nextFieldVersions[field] = {
              clock: op.clock,
              deviceId: op.deviceId,
              revision: nextRev,
              opId: op.opId,
            };
          } else {
            nextFieldVersions[field] = {
              ...currentVer,
              revision: nextRev,
            };
          }
        }
      }

      if (isRemoteDelete && working.deleted === true) {
        nextDeletedAtRev = nextRev;
      } else if (isRemoteNonDeleteEdit) {
        nextEditedAtRev = nextRev;
      }

      // Deterministic metadata convergence
      const useOpAsLatest =
        compareLogicalOrder(op.clock, op.deviceId, existing.clock, existing.updatedBy) > 0;

      working.revision = nextRev;
      working.clock = Math.max(existing.clock, op.clock);
      working.updatedBy = useOpAsLatest ? op.deviceId : existing.updatedBy;
      working.updatedAt = op.timestamp > existing.updatedAt ? op.timestamp : existing.updatedAt;
      working.conflicts = nextConflicts;

      nextRecord = working as unknown as AnyMaxRecord;
    }

    const nextSyncState: PersistedSyncState = {
      ...syncState,
      localClock: nextClock,
      seenOpIds: appendSeenOpId(syncState.seenOpIds, op.opId),
      knownDevices: syncState.knownDevices.includes(op.deviceId)
        ? syncState.knownDevices
        : [...syncState.knownDevices, op.deviceId],
      recordMeta: {
        ...syncState.recordMeta,
        [op.recordId]: {
          appliedOpIds: appendSeenOpId(prevMeta.appliedOpIds, op.opId),
          fieldVersions: nextFieldVersions,
          deletedAtRevision: nextDeletedAtRev,
          lastEditedAtRevision: nextEditedAtRev,
        },
      },
    };

    return { applied: true, conflictsAdded, record: nextRecord, syncState: nextSyncState };
  }

  async readManifest(): Promise<SnapshotManifest | null> {
    const text = await this.adapter.readText(MANIFEST_PATH);
    if (!text) return null;
    try {
      return JSON.parse(text) as SnapshotManifest;
    } catch {
      return null;
    }
  }

  private async acknowledgeSnapshotEpoch(epoch: number): Promise<void> {
    const deviceId = this.repo.getDeviceId();
    if (!deviceId) return;
    const manifest = await this.readManifest();
    if (!manifest) return;
    const nextManifest: SnapshotManifest = {
      ...manifest,
      acknowledgedBy: {
        ...manifest.acknowledgedBy,
        [deviceId]: Math.max(manifest.acknowledgedBy[deviceId] ?? 0, epoch),
      },
      knownDevices: manifest.knownDevices.includes(deviceId)
        ? manifest.knownDevices
        : [...manifest.knownDevices, deviceId],
    };
    await this.adapter.writeText(MANIFEST_PATH, JSON.stringify(nextManifest, null, 2));
    await this.pruneSupersededChangesIfSafe(nextManifest);
  }

  /**
   * PRD 7.2 Compaction Rule:
   * Only one device compacts at a time via manifest lease; write new snapshot, verify decryption
   * & checksum, mark old changes as superseded, and delete old changes ONLY after all known
   * devices acknowledge the snapshot epoch.
   */
  async compactSnapshot(forceLeaseSteal = false): Promise<{
    compacted: boolean;
    snapshotEpoch: number;
    prunedFiles: number;
    reason?: string;
  }> {
    if (!this.repo.isUnlocked()) {
      throw new Error('Vault must be unlocked to compact snapshots.');
    }
    const metadata = (await this.repo.getVaultMetadata())!;
    const dek = this.repo.getDek();
    const deviceId = metadata.deviceId;
    const syncState = this.repo.getSyncState();
    const now = Date.now();

    const currentManifest: SnapshotManifest = (await this.readManifest()) ?? {
      schemaVersion: 1,
      snapshotEpoch: 0,
      keyEpoch: metadata.keyEpoch,
      compactingDeviceId: null,
      leaseExpiresAt: null,
      latestSnapshotPath: null,
      checksumB64: null,
      createdAt: null,
      supersededSeqs: {},
      acknowledgedBy: {},
      knownDevices: syncState.knownDevices,
    };

    if (
      !forceLeaseSteal &&
      currentManifest.compactingDeviceId &&
      currentManifest.compactingDeviceId !== deviceId &&
      currentManifest.leaseExpiresAt &&
      Date.parse(currentManifest.leaseExpiresAt) > now
    ) {
      return {
        compacted: false,
        snapshotEpoch: currentManifest.snapshotEpoch,
        prunedFiles: 0,
        reason: `Lease held by ${currentManifest.compactingDeviceId}`,
      };
    }

    // Acquire lease
    const leaseManifest: SnapshotManifest = {
      ...currentManifest,
      compactingDeviceId: deviceId,
      leaseExpiresAt: new Date(now + 60_000).toISOString(),
    };
    await this.adapter.writeText(MANIFEST_PATH, JSON.stringify(leaseManifest, null, 2));

    const nextEpoch = currentManifest.snapshotEpoch + 1;
    const snapshotPath = `${SNAPSHOTS_DIR}/snapshot-${formatChangeSeq(nextEpoch)}.enc`;

    const supersededSeqs: Record<string, number> = {
      ...currentManifest.supersededSeqs,
      ...syncState.remoteSeqs,
      [deviceId]: syncState.lastUploadedSeq,
    };

    const payload: SnapshotPayload = {
      schemaVersion: 1,
      snapshotEpoch: nextEpoch,
      keyEpoch: metadata.keyEpoch,
      createdAt: new Date().toISOString(),
      records: this.repo.getAllRecords(true),
      seenOpIds: syncState.seenOpIds,
      remoteSeqs: syncState.remoteSeqs,
      recordMeta: syncState.recordMeta,
      supersededSeqs,
    };

    const envelope = await encryptJson(
      dek,
      payload,
      snapshotFileAad(nextEpoch, metadata.keyEpoch),
      metadata.keyEpoch
    );
    const serializedEnvelope = JSON.stringify(envelope);
    const expectedChecksum = await computeChecksumB64(serializedEnvelope);
    await this.adapter.writeText(snapshotPath, serializedEnvelope);

    // Verify written snapshot by reading back, checking checksum, and decrypting
    const readBackText = await this.adapter.readText(snapshotPath);
    if (!readBackText) {
      throw new Error('Snapshot verification failed: uploaded snapshot missing.');
    }
    const actualChecksum = await computeChecksumB64(readBackText);
    if (actualChecksum !== expectedChecksum) {
      throw new Error('Snapshot verification failed: checksum mismatch.');
    }
    const readBackEnv = JSON.parse(readBackText) as EncryptedEnvelope;
    await decryptJson<SnapshotPayload>(
      dek,
      readBackEnv,
      snapshotFileAad(nextEpoch, readBackEnv.keyEpoch)
    );

    const remoteDevices = await this.adapter.listSubfolders(CHANGES_DIR);
    const knownDevices = Array.from(
      new Set([
        ...currentManifest.knownDevices,
        ...syncState.knownDevices,
        ...remoteDevices,
        deviceId,
      ])
    );

    const updatedManifest: SnapshotManifest = {
      schemaVersion: 1,
      snapshotEpoch: nextEpoch,
      keyEpoch: metadata.keyEpoch,
      compactingDeviceId: null,
      leaseExpiresAt: null,
      latestSnapshotPath: snapshotPath,
      checksumB64: expectedChecksum,
      createdAt: payload.createdAt,
      supersededSeqs,
      acknowledgedBy: {
        ...currentManifest.acknowledgedBy,
        [deviceId]: nextEpoch,
      },
      knownDevices,
    };
    await this.adapter.writeText(MANIFEST_PATH, JSON.stringify(updatedManifest, null, 2));

    await this.repo.saveSyncState({
      ...syncState,
      lastSnapshotEpoch: nextEpoch,
      acknowledgedSnapshotEpoch: nextEpoch,
    });

    const prunedFiles = await this.pruneSupersededChangesIfSafe(updatedManifest);
    return { compacted: true, snapshotEpoch: nextEpoch, prunedFiles };
  }

  private async pruneSupersededChangesIfSafe(manifest: SnapshotManifest): Promise<number> {
    if (manifest.knownDevices.length === 0) return 0;
    const allAcknowledged = manifest.knownDevices.every(
      (dev) => (manifest.acknowledgedBy[dev] ?? 0) >= manifest.snapshotEpoch
    );
    if (!allAcknowledged) return 0;

    let pruned = 0;
    for (const [dev, maxSuperseded] of Object.entries(manifest.supersededSeqs)) {
      const files = await this.adapter.listFiles(`${CHANGES_DIR}/${dev}`);
      for (const f of files) {
        const seq = parseChangeSeq(f.name);
        if (seq !== null && seq <= maxSuperseded) {
          await this.adapter.deleteFile(f.path);
          pruned += 1;
        }
      }
    }
    return pruned;
  }

  /**
   * Creates a dated encrypted backup in MAX/backups/ and enforces 7 daily / 4 weekly / 12 monthly retention.
   */
  async createDriveBackup(now = new Date()): Promise<{ path: string; deletedCount: number }> {
    if (!this.repo.isUnlocked()) {
      throw new Error('Vault must be unlocked to create a backup.');
    }
    const backup = await this.repo.exportEncryptedBackup();
    const stamp = now.toISOString().replace(/:/g, '-').slice(0, 19) + 'Z';
    const path = `${BACKUPS_DIR}/backup-${stamp}.enc`;
    await this.adapter.writeText(path, JSON.stringify(backup));
    await this.repo.updateSettings({ lastBackupAt: now.toISOString() });

    const deletedCount = await this.enforceBackupRetention();
    return { path, deletedCount };
  }

  async enforceBackupRetention(): Promise<number> {
    const files = await this.adapter.listFiles(BACKUPS_DIR);
    const parsed: BackupRetentionItem[] = [];
    for (const f of files) {
      const info = extractDateFromBackupName(f.name);
      if (info) {
        parsed.push({
          name: f.name,
          path: f.path,
          dateStr: info.dateStr,
          timestampMs: info.timestampMs,
        });
      }
    }
    const plan = planBackupRetention(parsed);
    for (const item of plan.delete) {
      await this.adapter.deleteFile(item.path);
    }
    return plan.delete.length;
  }

  /**
   * Re-uploads full local vault metadata + records as a fresh change batch/snapshot
   * if the user accidentally deleted files in Google Drive.
   */
  async reuploadLocalStateToDrive(): Promise<void> {
    if (!this.repo.isUnlocked()) {
      throw new Error('Vault must be unlocked to re-upload.');
    }
    const metadata = (await this.repo.getVaultMetadata())!;
    await this.adapter.ensureLayout(metadata.deviceId);
    await this.adapter.writeText(VAULT_JSON_PATH, JSON.stringify(metadata, null, 2));
    await this.compactSnapshot(true);
  }

  /**
   * Restores a clean device using Google Drive + passphrase or recovery key.
   */
  async restoreCleanDeviceFromDrive(
    secret: string,
    mode: 'passphrase' | 'recovery' = 'recovery',
    newDeviceId?: string
  ): Promise<{ recordCount: number; metadata: VaultMetadata }> {
    const vaultText = await this.adapter.readText(VAULT_JSON_PATH);
    if (!vaultText) {
      throw new Error('No MAX/vault.json found in Google Drive.');
    }
    const remoteMeta = JSON.parse(vaultText) as VaultMetadata;
    const unlocked =
      mode === 'recovery'
        ? await unlockWithRecoveryKey(remoteMeta, secret)
        : await unlockWithPassphrase(remoteMeta, secret);

    try {
      const localDeviceId = newDeviceId ?? `dev-${globalThis.crypto.randomUUID?.() ?? Date.now()}`;
      const localMeta: VaultMetadata = { ...remoteMeta, deviceId: localDeviceId };
      await this.adapter.ensureLayout(localDeviceId);

      const recordMap = new Map<string, AnyMaxRecord>();
      let seenOpIds: string[] = [];
      let remoteSeqs: Record<string, number> = {};
      let recordMeta: Record<string, RecordSyncMeta> = {};
      let lastSnapshotEpoch = 0;
      let supersededSeqs: Record<string, number> = {};

      // Load latest snapshot if present
      const manifest = await this.readManifest();
      if (manifest?.latestSnapshotPath) {
        const snapText = await this.adapter.readText(manifest.latestSnapshotPath);
        if (snapText) {
          if (manifest.checksumB64) {
            const actual = await computeChecksumB64(snapText);
            if (actual !== manifest.checksumB64) {
              throw new VaultCryptoError('TAMPERED_OR_INVALID_ENVELOPE', 'Snapshot checksum mismatch.');
            }
          }
          const snapEnv = JSON.parse(snapText) as EncryptedEnvelope;
          const snapPayload = await decryptJson<SnapshotPayload>(
            unlocked.dek,
            snapEnv,
            snapshotFileAad(manifest.snapshotEpoch, snapEnv.keyEpoch)
          );
          for (const rec of snapPayload.records) {
            recordMap.set(rec.id, rec);
          }
          seenOpIds = [...snapPayload.seenOpIds];
          remoteSeqs = { ...snapPayload.remoteSeqs };
          recordMeta = structuredClone(snapPayload.recordMeta);
          lastSnapshotEpoch = snapPayload.snapshotEpoch;
          supersededSeqs = { ...snapPayload.supersededSeqs };
        }
      }

      let syncState: PersistedSyncState = {
        deviceId: localDeviceId,
        localClock: 0,
        localSeq: 0,
        remoteSeqs,
        seenOpIds,
        recordMeta,
        lastSnapshotEpoch,
        acknowledgedSnapshotEpoch: lastSnapshotEpoch,
        knownDevices: [localDeviceId],
        hasSyncedWithCloud: true,
        lastUploadedSeq: 0,
      };

      // Replay all remote changes after snapshot superseded seqs
      const deviceFolders = await this.adapter.listSubfolders(CHANGES_DIR);
      for (const dev of deviceFolders) {
        const files = await this.adapter.listFiles(`${CHANGES_DIR}/${dev}`);
        const seqFiles = files
          .map((f) => ({ file: f, seq: parseChangeSeq(f.name) }))
          .filter((x): x is { file: RemoteFileMeta; seq: number } => x.seq !== null)
          .sort((a, b) => a.seq - b.seq);

        let contiguous = supersededSeqs[dev] ?? 0;
        const seqMap = new Map<number, RemoteFileMeta>(seqFiles.map((x) => [x.seq, x.file]));
        const maxSeq = seqFiles.length > 0 ? seqFiles[seqFiles.length - 1].seq : contiguous;

        while (contiguous < maxSeq) {
          const nextSeq = contiguous + 1;
          const metaFile = seqMap.get(nextSeq);
          if (!metaFile) break;
          const txt = await this.adapter.readText(metaFile.path);
          if (!txt) break;
          const env = JSON.parse(txt) as EncryptedEnvelope;
          const payload = await decryptJson<ChangeBatchPayload>(
            unlocked.dek,
            env,
            changeFileAad(dev, nextSeq, env.keyEpoch)
          );
          for (const op of payload.operations) {
            const res = this.applyRemoteOperationCore(op, recordMap.get(op.recordId), syncState);
            if (res.record) {
              recordMap.set(op.recordId, res.record);
            }
            syncState = res.syncState;
          }
          contiguous = nextSeq;
        }
        syncState.remoteSeqs[dev] = contiguous;
      }

      const records = Array.from(recordMap.values());
      await this.repo.restoreFromCloudSnapshot(
        localMeta,
        unlocked.dek,
        unlocked.dekRaw,
        records,
        syncState,
        DEFAULT_APP_SETTINGS
      );

      return { recordCount: records.length, metadata: localMeta };
    } catch (err) {
      wipeBytes(unlocked.dekRaw);
      throw err;
    }
  }
}

function addConflictUnique(list: ConflictEntry[], entry: ConflictEntry): ConflictEntry[] {
  if (list.some((c) => c.opId === entry.opId && c.field === entry.field)) {
    return list;
  }
  return [...list, entry];
}
