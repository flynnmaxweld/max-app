import Dexie, { type Table } from 'dexie';
import type { EncryptedEnvelope, RecordKind, VaultMetadata } from '../types/domain';

export interface VaultMetaRow {
  id: 'primary';
  metadata: VaultMetadata;
}

export interface EncryptedRecordRow {
  id: string;
  kind: RecordKind;
  keyEpoch: number;
  envelope: EncryptedEnvelope;
}

export interface EncryptedOutboxRow {
  opId: string;
  seq: number;
  keyEpoch: number;
  envelope: EncryptedEnvelope;
}

export interface EncryptedSingletonRow {
  id: 'primary';
  keyEpoch: number;
  envelope: EncryptedEnvelope;
}

export class MaxDexieDb extends Dexie {
  vaultMeta!: Table<VaultMetaRow, 'primary'>;
  records!: Table<EncryptedRecordRow, string>;
  outbox!: Table<EncryptedOutboxRow, string>;
  settings!: Table<EncryptedSingletonRow, 'primary'>;
  syncState!: Table<EncryptedSingletonRow, 'primary'>;

  constructor(dbName = 'max-private-vault-v1') {
    super(dbName);
    this.version(1).stores({
      vaultMeta: 'id',
      records: 'id, kind, keyEpoch',
      outbox: 'opId, seq, keyEpoch',
      settings: 'id',
      syncState: 'id',
    });
  }
}

export async function requestPersistentStorage(): Promise<{
  supported: boolean;
  persisted: boolean;
}> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.persist !== 'function'
  ) {
    return { supported: false, persisted: false };
  }
  try {
    const already =
      typeof navigator.storage.persisted === 'function'
        ? await navigator.storage.persisted()
        : false;
    if (already) {
      return { supported: true, persisted: true };
    }
    const persisted = await navigator.storage.persist();
    return { supported: true, persisted };
  } catch {
    return { supported: true, persisted: false };
  }
}
