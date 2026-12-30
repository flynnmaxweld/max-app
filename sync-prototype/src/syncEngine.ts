import { decryptJson, encryptJson } from './crypto';
import type { ChangeOperation, EncryptedEnvelope, NoteRecord, SyncAdapter } from './types';

/**
 * In-memory stand-in for Google Drive `MAX/changes/<device>/<seq>.enc`.
 * Swap with a GoogleDriveAdapter using `drive.file` scope for live testing.
 */
export class InMemoryDriveAdapter implements SyncAdapter {
  private buckets = new Map<string, Map<number, EncryptedEnvelope>>();

  async pushChange(deviceId: string, seq: number, envelope: EncryptedEnvelope): Promise<void> {
    let bucket = this.buckets.get(deviceId);
    if (!bucket) {
      bucket = new Map();
      this.buckets.set(deviceId, bucket);
    }
    if (!bucket.has(seq)) {
      bucket.set(seq, envelope);
    }
  }

  async listDevices(): Promise<string[]> {
    return Array.from(this.buckets.keys());
  }

  async pullChanges(deviceId: string, afterSeq: number) {
    const bucket = this.buckets.get(deviceId);
    if (!bucket) return [];
    return Array.from(bucket.entries())
      .filter(([seq]) => seq > afterSeq)
      .sort(([a], [b]) => a - b)
      .map(([seq, envelope]) => ({ seq, envelope }));
  }

  getTotalFiles(): number {
    let count = 0;
    for (const b of this.buckets.values()) count += b.size;
    return count;
  }
}

export class SyncDevice {
  readonly deviceId: string;
  private key: CryptoKey;
  private adapter: SyncAdapter;
  private notes = new Map<string, NoteRecord>();
  private appliedOps = new Set<string>();
  private pendingOps: ChangeOperation[] = [];
  private seenSeq = new Map<string, number>();
  private localSeq = 0;
  private clock = 0;

  constructor(deviceId: string, key: CryptoKey, adapter: SyncAdapter) {
    this.deviceId = deviceId;
    this.key = key;
    this.adapter = adapter;
  }

  getNotes(): NoteRecord[] {
    return Array.from(this.notes.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  getPendingCount(): number {
    return this.pendingOps.length;
  }

  upsertNote(id: string, patch: Partial<Pick<NoteRecord, 'title' | 'body' | 'deleted'>>): void {
    const current = this.notes.get(id);
    const nextClock = ++this.clock;
    const op: ChangeOperation = {
      opId: `${this.deviceId}-${++this.localSeq}-${crypto.randomUUID().slice(0, 8)}`,
      deviceId: this.deviceId,
      seq: this.localSeq,
      recordId: id,
      baseRevision: current?.revision ?? 0,
      clock: nextClock,
      patch,
    };
    this.applyOperation(op);
    this.pendingOps.push(op);
  }

  async sync(): Promise<void> {
    // 1. Push local pending encrypted operations
    while (this.pendingOps.length > 0) {
      const op = this.pendingOps[0];
      const aad = `changes/${this.deviceId}/${String(op.seq).padStart(6, '0')}.enc`;
      const env = await encryptJson(this.key, op, aad, 1);
      await this.adapter.pushChange(this.deviceId, op.seq, env);
      this.seenSeq.set(this.deviceId, Math.max(this.seenSeq.get(this.deviceId) ?? 0, op.seq));
      this.pendingOps.shift();
    }

    // 2. Pull remote operations from all other devices
    const devices = await this.adapter.listDevices();
    for (const remoteDevice of devices) {
      if (remoteDevice === this.deviceId) continue;
      const after = this.seenSeq.get(remoteDevice) ?? 0;
      const items = await this.adapter.pullChanges(remoteDevice, after);
      for (const { seq, envelope } of items) {
        const aad = `changes/${remoteDevice}/${String(seq).padStart(6, '0')}.enc`;
        const op = await decryptJson<ChangeOperation>(this.key, envelope, aad);
        this.applyOperation(op);
        this.seenSeq.set(remoteDevice, Math.max(this.seenSeq.get(remoteDevice) ?? 0, seq));
      }
    }
  }

  private applyOperation(op: ChangeOperation): void {
    if (this.appliedOps.has(op.opId)) return; // idempotent
    this.appliedOps.add(op.opId);
    this.clock = Math.max(this.clock, op.clock);

    const existing = this.notes.get(op.recordId);
    if (!existing) {
      this.notes.set(op.recordId, {
        id: op.recordId,
        title: op.patch.title ?? '',
        body: op.patch.body ?? '',
        deleted: op.patch.deleted ?? false,
        revision: 1,
        clock: op.clock,
        updatedBy: op.deviceId,
        conflicts: [],
      });
      return;
    }

    const isConcurrent = op.baseRevision < existing.revision && op.deviceId !== existing.updatedBy;
    const next: NoteRecord = { ...existing, conflicts: [...existing.conflicts] };

    for (const field of ['title', 'body', 'deleted'] as const) {
      if (op.patch[field] === undefined) continue;
      const incoming = op.patch[field]!;
      const current = existing[field];

      if (isConcurrent && incoming !== current) {
        // Delete vs edit: keep the edit and flag it
        if (field === 'deleted' && incoming === true && current === false) {
          next.conflicts.push({
            opId: op.opId,
            field,
            localValue: current,
            remoteValue: incoming,
            remoteDevice: op.deviceId,
          });
          continue;
        }
        // Same-field conflict: flag both values instead of silently overwriting
        next.conflicts.push({
          opId: op.opId,
          field,
          localValue: current,
          remoteValue: incoming,
          remoteDevice: op.deviceId,
        });
      }

      if (field === 'title') next.title = incoming as string;
      if (field === 'body') next.body = incoming as string;
      if (field === 'deleted') next.deleted = incoming as boolean;
    }

    next.revision = existing.revision + 1;
    next.clock = Math.max(existing.clock, op.clock);
    next.updatedBy = op.deviceId;
    this.notes.set(op.recordId, next);
  }
}
