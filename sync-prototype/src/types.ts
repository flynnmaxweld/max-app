export type SyncStatus = 'Saved on device' | 'Syncing' | 'Synced' | 'Reconnect';

export interface NoteRecord {
  id: string;
  title: string;
  body: string;
  deleted: boolean;
  revision: number;
  clock: number;
  updatedBy: string;
  conflicts: ConflictEntry[];
}

export interface ConflictEntry {
  opId: string;
  field: 'title' | 'body' | 'deleted';
  localValue: string | boolean;
  remoteValue: string | boolean;
  remoteDevice: string;
}

export interface ChangeOperation {
  opId: string;
  deviceId: string;
  seq: number;
  recordId: string;
  baseRevision: number;
  clock: number;
  patch: Partial<Pick<NoteRecord, 'title' | 'body' | 'deleted'>>;
}

export interface EncryptedEnvelope {
  schemaVersion: 1;
  keyEpoch: number;
  aad: string;
  ivB64: string;
  ciphertextB64: string;
}

export interface SyncAdapter {
  pushChange(deviceId: string, seq: number, envelope: EncryptedEnvelope): Promise<void>;
  listDevices(): Promise<string[]>;
  pullChanges(deviceId: string, afterSeq: number): Promise<Array<{ seq: number; envelope: EncryptedEnvelope }>>;
}
