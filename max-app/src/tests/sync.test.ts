import 'fake-indexeddb/auto';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { bytesToBase64, encryptJson } from '../crypto/vaultCrypto';
import { VaultRepository } from '../data/repository';
import { LocalDriveSimulatorAdapter, SimulatedDriveCloud } from '../sync/googleDriveAdapter';
import { SyncEngine, planBackupRetention, type BackupRetentionItem } from '../sync/syncEngine';
import type { NoteRecord, TaskRecord, TransactionRecord } from '../types/domain';

function makeTask(id: string, title: string, deviceId: string): TaskRecord {
  const now = '2026-12-30T10:00:00.000Z';
  return {
    id,
    kind: 'task',
    deleted: false,
    revision: 0,
    clock: 0,
    updatedBy: deviceId,
    createdAt: now,
    updatedAt: now,
    tags: [],
    links: [],
    conflicts: [],
    title,
    notes: '',
    done: false,
    inbox: false,
    dueDate: '2026-12-31',
    priority: 'low',
    subtasks: [],
    recurrence: 'none',
    projectId: null,
    reminderTime: null,
  };
}

function makeTx(id: string, amountMinor: number, category: string, deviceId: string): TransactionRecord {
  const now = '2026-12-30T10:00:00.000Z';
  return {
    id,
    kind: 'transaction',
    deleted: false,
    revision: 0,
    clock: 0,
    updatedBy: deviceId,
    createdAt: now,
    updatedAt: now,
    tags: [],
    links: [],
    conflicts: [],
    txType: 'expense',
    amountMinor,
    accountId: 'acc-1',
    toAccountId: null,
    category,
    merchantOrNote: 'Coffee Shop',
    date: '2026-12-30',
    isRecurringBill: false,
    recurrence: 'none',
  };
}

async function setupTwoSyncedDevices(passphrase = 'sync-pass-123') {
  const cloud = new SimulatedDriveCloud();
  const repoA = new VaultRepository(`devA-${Math.random().toString(36).slice(2)}`);
  const created = await repoA.createVault(passphrase, { deviceId: 'dev-A' });
  const adapterA = new LocalDriveSimulatorAdapter(cloud);
  const engineA = new SyncEngine(repoA, adapterA);

  // Seed initial vault.json and baseline records on A, then sync
  await repoA.saveRecord(makeTask('t-disjoint', 'Original Title', 'dev-A'));
  await repoA.saveRecord(makeTask('t-conflict', 'Shared Title', 'dev-A'));
  await repoA.saveRecord(makeTask('t-del-edit', 'Keep Me', 'dev-A'));
  await repoA.saveRecord(makeTx('tx-1', 50000, 'Food', 'dev-A'));
  await engineA.sync();

  // Restore clean device B from Drive using recoveryKey
  const repoB = new VaultRepository(`devB-${Math.random().toString(36).slice(2)}`);
  const adapterB = new LocalDriveSimulatorAdapter(cloud);
  const engineB = new SyncEngine(repoB, adapterB);
  await engineB.restoreCleanDeviceFromDrive(created.recoveryKey, 'recovery', 'dev-B');

  return { cloud, repoA, adapterA, engineA, repoB, adapterB, engineB, recoveryKey: created.recoveryKey };
}

describe('Two-device offline sync convergence & compaction', () => {
  it('converges identically in any sync order for disjoint edits, same-field conflicts, transaction conflicts, delete-vs-edit, and Yjs notes', async () => {
    // Run Order 1 (A syncs first, then B, then A) and Order 2 (B syncs first, then A, then B)
    const runScenario = async (order: 'A-then-B' | 'B-then-A') => {
      const { repoA, adapterA, engineA, repoB, adapterB, engineB } = await setupTwoSyncedDevices();

      // Create a shared Yjs note first
      const ydocBase = new Y.Doc();
      ydocBase.clientID = 1000;
      ydocBase.getText('content').insert(0, 'Base ');
      const baseNote: NoteRecord = {
        id: 'note-1',
        kind: 'note',
        deleted: false,
        revision: 0,
        clock: 0,
        updatedBy: 'dev-A',
        createdAt: '2026-12-30T10:00:00.000Z',
        updatedAt: '2026-12-30T10:00:00.000Z',
        tags: [],
        links: [],
        conflicts: [],
        title: 'Shared Note',
        parentId: null,
        contentHtml: '<p>Base </p>',
        contentText: 'Base ',
        yjsUpdateB64: bytesToBase64(Y.encodeStateAsUpdate(ydocBase)),
        pinned: false,
      };
      await repoA.saveRecord(baseNote);
      await engineA.sync();
      await engineB.sync();

      // Both devices go offline
      adapterA.setOnline(false);
      adapterB.setOnline(false);

      // 1. Disjoint fields on t-disjoint
      const tDisjA = repoA.getRecord<TaskRecord>('t-disjoint')!;
      await repoA.saveRecord({ ...tDisjA, title: 'Updated By A' });
      const tDisjB = repoB.getRecord<TaskRecord>('t-disjoint')!;
      await repoB.saveRecord({ ...tDisjB, priority: 'high' });

      // 2. Same field conflict on t-conflict
      const tConfA = repoA.getRecord<TaskRecord>('t-conflict')!;
      await repoA.saveRecord({ ...tConfA, title: 'Title from A' });
      const tConfB = repoB.getRecord<TaskRecord>('t-conflict')!;
      await repoB.saveRecord({ ...tConfB, title: 'Title from B' });

      // 3. Same transaction edited (different fields, must STILL flag conflict!)
      const txA = repoA.getRecord<TransactionRecord>('tx-1')!;
      await repoA.saveRecord({ ...txA, amountMinor: 65000 });
      const txB = repoB.getRecord<TransactionRecord>('tx-1')!;
      await repoB.saveRecord({ ...txB, category: 'Dining' });

      // 4. Delete vs Edit on t-del-edit
      await repoA.softDeleteRecord('t-del-edit');
      const tDelB = repoB.getRecord<TaskRecord>('t-del-edit')!;
      await repoB.saveRecord({ ...tDelB, notes: 'Edited offline on B' });

      // 5. Concurrent Yjs text edits on note-1
      const noteA = repoA.getRecord<NoteRecord>('note-1')!;
      const docA = new Y.Doc();
      docA.clientID = 1001;
      Y.applyUpdate(docA, Uint8Array.from(atob(noteA.yjsUpdateB64!), (c) => c.charCodeAt(0)));
      docA.getText('content').insert(5, 'Alpha ');
      await repoA.saveRecord({ ...noteA, yjsUpdateB64: bytesToBase64(Y.encodeStateAsUpdate(docA)) });

      const noteB = repoB.getRecord<NoteRecord>('note-1')!;
      const docB = new Y.Doc();
      docB.clientID = 1002;
      Y.applyUpdate(docB, Uint8Array.from(atob(noteB.yjsUpdateB64!), (c) => c.charCodeAt(0)));
      docB.getText('content').insert(5, 'Beta ');
      await repoB.saveRecord({ ...noteB, yjsUpdateB64: bytesToBase64(Y.encodeStateAsUpdate(docB)) });

      // Reconnect and sync in chosen order
      adapterA.setOnline(true);
      adapterB.setOnline(true);

      if (order === 'A-then-B') {
        await engineA.sync();
        await engineB.sync();
        await engineA.sync();
      } else {
        await engineB.sync();
        await engineA.sync();
        await engineB.sync();
      }

      const snapA = repoA.getAllRecords(true).sort((a, b) => a.id.localeCompare(b.id));
      const snapB = repoB.getAllRecords(true).sort((a, b) => a.id.localeCompare(b.id));

      // Compare core converged fields between A and B
      expect(snapA.map((r) => r.id)).toEqual(snapB.map((r) => r.id));

      const disjA = repoA.getRecord<TaskRecord>('t-disjoint')!;
      const disjB = repoB.getRecord<TaskRecord>('t-disjoint')!;
      expect(disjA.title).toBe('Updated By A');
      expect(disjA.priority).toBe('high');
      expect(disjB.title).toBe('Updated By A');
      expect(disjB.priority).toBe('high');
      expect(disjA.conflicts).toHaveLength(0);
      expect(disjB.conflicts).toHaveLength(0);

      const confA = repoA.getRecord<TaskRecord>('t-conflict')!;
      const confB = repoB.getRecord<TaskRecord>('t-conflict')!;
      expect(confA.title).toBe(confB.title);
      expect(confA.conflicts.length).toBeGreaterThanOrEqual(1);
      expect(confB.conflicts.length).toBeGreaterThanOrEqual(1);

      const txResA = repoA.getRecord<TransactionRecord>('tx-1')!;
      const txResB = repoB.getRecord<TransactionRecord>('tx-1')!;
      expect(txResA.amountMinor).toBe(txResB.amountMinor);
      expect(txResA.category).toBe(txResB.category);
      expect(txResA.conflicts.length).toBeGreaterThanOrEqual(1);
      expect(txResB.conflicts.length).toBeGreaterThanOrEqual(1);

      const delResA = repoA.getRecord<TaskRecord>('t-del-edit')!;
      const delResB = repoB.getRecord<TaskRecord>('t-del-edit')!;
      expect(delResA.deleted).toBe(false);
      expect(delResB.deleted).toBe(false);
      expect(delResA.notes).toBe('Edited offline on B');
      expect(delResB.notes).toBe('Edited offline on B');
      expect(delResA.conflicts.some((c) => c.field === 'deleted')).toBe(true);
      expect(delResB.conflicts.some((c) => c.field === 'deleted')).toBe(true);

      // Verify Yjs merged text contains both Alpha and Beta identically on both devices
      const mergedDocA = new Y.Doc();
      const mergedDocB = new Y.Doc();
      Y.applyUpdate(
        mergedDocA,
        Uint8Array.from(atob(repoA.getRecord<NoteRecord>('note-1')!.yjsUpdateB64!), (c) =>
          c.charCodeAt(0)
        )
      );
      Y.applyUpdate(
        mergedDocB,
        Uint8Array.from(atob(repoB.getRecord<NoteRecord>('note-1')!.yjsUpdateB64!), (c) =>
          c.charCodeAt(0)
        )
      );
      const textA = mergedDocA.getText('content').toString();
      const textB = mergedDocB.getText('content').toString();
      expect(textA).toBe(textB);
      expect(textA).toContain('Alpha');
      expect(textA).toContain('Beta');

      return {
        disjTitle: disjA.title,
        confTitle: confA.title,
        txAmount: txResA.amountMinor,
        txCategory: txResA.category,
        yjsText: textA,
      };
    };

    const res1 = await runScenario('A-then-B');
    const res2 = await runScenario('B-then-A');
    expect(res1).toEqual(res2);
  });

  it('handles duplicate/interrupted uploads and contiguous seq gaps cleanly', async () => {
    const { cloud, repoA, adapterA, engineA, repoB, engineB } = await setupTwoSyncedDevices();

    // Simulate network failure on upload after creating a task
    await repoA.saveRecord(makeTask('t-gap-1', 'Batch 1', 'dev-A'));
    adapterA.failNextWriteFor(/000002\.enc/);
    const failedRes = await engineA.sync();
    expect(failedRes.status).toBe('Saved on device');

    // Retry sync -> succeeds cleanly without duplicates
    const retryRes = await engineA.sync();
    expect(retryRes.status).toBe('Synced');
    expect(retryRes.pushedOps).toBe(1);

    // Simulate a gap on Drive: write 000004.enc for dev-A without 000003.enc
    const dek = repoA.getDek();
    const gapPayload = {
      schemaVersion: 1 as const,
      deviceId: 'dev-A',
      seq: 4,
      keyEpoch: 1,
      createdAt: '2026-12-30T11:00:00.000Z',
      operations: [
        {
          opId: 'dev-A:op-seq4',
          deviceId: 'dev-A',
          seq: 4,
          recordId: 't-seq-4',
          kind: 'task' as const,
          baseRevision: 0,
          clock: 99,
          timestamp: '2026-12-30T11:00:00.000Z',
          patch: makeTask('t-seq-4', 'From Seq 4', 'dev-A') as unknown as Record<string, unknown>,
        },
      ],
    };
    const env4 = await encryptJson(dek, gapPayload, 'change:dev-A:4:epoch:1', 1);
    cloud.writeBytes(
      'MAX/changes/dev-A/000004.enc',
      new TextEncoder().encode(JSON.stringify(env4))
    );

    const bGapSync = await engineB.sync();
    expect(bGapSync.pendingGapDevices).toContain('dev-A');
    expect(repoB.getRecord('t-seq-4')).toBeUndefined();

    // Now supply missing 000003.enc -> B applies 3 and 4 in order
    const seq3Payload = {
      schemaVersion: 1 as const,
      deviceId: 'dev-A',
      seq: 3,
      keyEpoch: 1,
      createdAt: '2026-12-30T10:59:00.000Z',
      operations: [
        {
          opId: 'dev-A:op-seq3',
          deviceId: 'dev-A',
          seq: 3,
          recordId: 't-seq-3',
          kind: 'task' as const,
          baseRevision: 0,
          clock: 98,
          timestamp: '2026-12-30T10:59:00.000Z',
          patch: makeTask('t-seq-3', 'From Seq 3', 'dev-A') as unknown as Record<string, unknown>,
        },
      ],
    };
    const env3 = await encryptJson(dek, seq3Payload, 'change:dev-A:3:epoch:1', 1);
    cloud.writeBytes(
      'MAX/changes/dev-A/000003.enc',
      new TextEncoder().encode(JSON.stringify(env3))
    );

    const bRecovered = await engineB.sync();
    expect(bRecovered.pendingGapDevices).toHaveLength(0);
    expect(repoB.getRecord<TaskRecord>('t-seq-3')?.title).toBe('From Seq 3');
    expect(repoB.getRecord<TaskRecord>('t-seq-4')?.title).toBe('From Seq 4');

    // Re-syncing is idempotent (0 pulled)
    const idempotent = await engineB.sync();
    expect(idempotent.pulledOps).toBe(0);
  });

  it('compacts snapshots safely and prunes old changes only after all known devices acknowledge', async () => {
    const { cloud, engineA, engineB } = await setupTwoSyncedDevices();
    const beforeFiles = cloud.listFiles('MAX/changes/dev-A');
    expect(beforeFiles.length).toBeGreaterThan(0);

    // Compact on A -> B has not acknowledged yet, so change files MUST NOT be pruned!
    const compactRes = await engineA.compactSnapshot();
    expect(compactRes.compacted).toBe(true);
    expect(compactRes.prunedFiles).toBe(0);
    expect(cloud.listFiles('MAX/changes/dev-A').length).toBe(beforeFiles.length);

    // Once B syncs, B acknowledges snapshot epoch and old superseded changes are pruned!
    await engineB.sync();
    expect(cloud.listFiles('MAX/changes/dev-A').length).toBe(0);
  });

  it('detects missing Drive files without losing local data and supports backup retention (7d/4w/12m)', async () => {
    const { cloud, repoA, engineA } = await setupTwoSyncedDevices();
    cloud.deletePath('MAX/vault.json');

    const res = await engineA.sync();
    expect(res.integrityIssues.some((i) => i.kind === 'missing_vault')).toBe(true);
    expect(repoA.getRecord('t-disjoint')).toBeDefined();

    // Test 7 daily / 4 weekly / 12 monthly backup retention planner across 400 daily backups
    const items: BackupRetentionItem[] = [];
    const start = Date.UTC(2025, 0, 1);
    for (let d = 0; d < 400; d++) {
      const dt = new Date(start + d * 86_400_000);
      const dateStr = dt.toISOString().slice(0, 10);
      items.push({
        name: `backup-${dateStr}T00-00-00Z.enc`,
        path: `MAX/backups/backup-${dateStr}T00-00-00Z.enc`,
        dateStr,
        timestampMs: dt.getTime(),
      });
    }
    const plan = planBackupRetention(items);
    expect(plan.keep.length).toBeLessThanOrEqual(23);
    expect(plan.keep.length).toBeGreaterThanOrEqual(12);
    expect(plan.keep.length + plan.delete.length).toBe(400);
  });
});
