import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  VaultCryptoError,
  createVault,
  decryptJson,
  encryptJson,
  rewrapPassphrase,
  rotateDataKey,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
} from '../crypto/vaultCrypto';
import { VaultRepository, recordAad } from '../data/repository';
import type { TaskRecord } from '../types/domain';

function makeTask(id: string, title: string, deviceId = 'dev-test'): TaskRecord {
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
    tags: ['work'],
    links: [],
    conflicts: [],
    title,
    notes: 'Secret local task notes',
    done: false,
    inbox: true,
    dueDate: '2026-12-31',
    priority: 'medium',
    subtasks: [],
    recurrence: 'none',
    projectId: null,
    reminderTime: null,
  };
}

describe('vaultCrypto & VaultRepository security', () => {
  it('creates vault, unlocks with passphrase and recovery key, and rejects wrong secrets', async () => {
    const created = await createVault('correct horse battery staple');
    expect(created.metadata.schemaVersion).toBe(1);
    expect(created.metadata.keyEpoch).toBe(1);
    expect(created.metadata.argon2).toEqual({
      memorySize: 19456,
      iterations: 2,
      parallelism: 1,
      hashLength: 32,
    });
    expect(created.recoveryKey.split('-').length).toBe(13);

    const byPass = await unlockWithPassphrase(created.metadata, 'correct horse battery staple');
    expect(byPass.dekRaw).toEqual(created.dekRaw);

    const byRec = await unlockWithRecoveryKey(created.metadata, created.recoveryKey.toLowerCase());
    expect(byRec.dekRaw).toEqual(created.dekRaw);

    await expect(unlockWithPassphrase(created.metadata, 'wrong-passphrase')).rejects.toBeInstanceOf(
      VaultCryptoError
    );
    await expect(
      unlockWithRecoveryKey(created.metadata, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA')
    ).rejects.toBeInstanceOf(VaultCryptoError);
  });

  it('rejects AAD swapping, AAD tampering, and ciphertext tampering', async () => {
    const created = await createVault('strong-pass-123');
    const env = await encryptJson(created.dek, { secret: 'hello' }, 'record:rec-1:epoch:1', 1);

    // Valid decrypt works
    const plain = await decryptJson<{ secret: string }>(created.dek, env, 'record:rec-1:epoch:1');
    expect(plain.secret).toBe('hello');

    // Swapping envelope to another record ID fails expectedAad check
    await expect(
      decryptJson(created.dek, env, 'record:rec-2:epoch:1')
    ).rejects.toThrowError(/AAD mismatch/);

    // Modifying envelope.aad to match record-2 fails AES-GCM authentication tag
    const tamperedAad = { ...env, aad: 'record:rec-2:epoch:1' };
    await expect(
      decryptJson(created.dek, tamperedAad, 'record:rec-2:epoch:1')
    ).rejects.toBeInstanceOf(VaultCryptoError);

    // Modifying keyEpoch fails AES-GCM authentication tag
    const tamperedEpoch = { ...env, keyEpoch: 2 };
    await expect(decryptJson(created.dek, tamperedEpoch)).rejects.toBeInstanceOf(VaultCryptoError);

    // Modifying ciphertext fails
    const flipped = env.ciphertextB64.slice(0, -4) + 'AAAA';
    await expect(
      decryptJson(created.dek, { ...env, ciphertextB64: flipped })
    ).rejects.toBeInstanceOf(VaultCryptoError);
  });

  it('supports passphrase rewrap and key rotation (keyEpoch + 1)', async () => {
    const created = await createVault('old-pass');
    const rewrapped = await rewrapPassphrase(created.metadata, created.dekRaw, 'new-pass');

    await expect(unlockWithPassphrase(rewrapped, 'old-pass')).rejects.toBeInstanceOf(
      VaultCryptoError
    );
    const unlockedNew = await unlockWithPassphrase(rewrapped, 'new-pass');
    expect(unlockedNew.dekRaw).toEqual(created.dekRaw);
    const unlockedRec = await unlockWithRecoveryKey(rewrapped, created.recoveryKey);
    expect(unlockedRec.dekRaw).toEqual(created.dekRaw);

    const rotated = await rotateDataKey(rewrapped, 'rotated-pass');
    expect(rotated.metadata.keyEpoch).toBe(2);
    expect(rotated.dekRaw).not.toEqual(created.dekRaw);
    const unlockedRot = await unlockWithPassphrase(rotated.metadata, 'rotated-pass');
    expect(unlockedRot.dekRaw).toEqual(rotated.dekRaw);
  });

  it('stores only encrypted envelopes in Dexie, wipes memory on lock, and safely restores backups', async () => {
    const dbName = `test-vault-${Math.random().toString(36).slice(2)}`;
    const repo = new VaultRepository(dbName);
    const { recoveryKey } = await repo.createVault('vault-pass-999', { deviceId: 'dev-local' });

    const task = makeTask('task-1', 'Pay electricity bill', 'dev-local');
    await repo.saveRecord(task);

    // Verify Dexie contains zero plaintext on disk
    const rawRows = await repo.db.records.toArray();
    expect(rawRows).toHaveLength(1);
    const rawSerialized = JSON.stringify(rawRows[0]);
    expect(rawSerialized).not.toContain('Pay electricity bill');
    expect(rawSerialized).not.toContain('Secret local task notes');
    expect(rawRows[0].envelope.aad).toBe(recordAad('task-1', 1));

    // Rotate data key on repository & verify re-encryption to keyEpoch 2
    const rot = await repo.rotateDataKey('vault-pass-999');
    expect(rot.metadata.keyEpoch).toBe(2);
    const rawRowsEpoch2 = await repo.db.records.toArray();
    expect(rawRowsEpoch2[0].keyEpoch).toBe(2);
    expect(rawRowsEpoch2[0].envelope.aad).toBe(recordAad('task-1', 2));

    // Export encrypted backup before locking
    const backup = await repo.exportEncryptedBackup();
    expect(JSON.stringify(backup)).not.toContain('Pay electricity bill');

    // Lock wipes in-memory state
    let lockNotified = false;
    repo.onLock(() => {
      lockNotified = true;
    });
    repo.lock();
    expect(lockNotified).toBe(true);
    expect(repo.isUnlocked()).toBe(false);
    expect(() => repo.getAllRecords()).toThrow();

    // Wrong passphrase unlock fails without damaging Dexie
    await expect(repo.unlockWithPassphrase('bad-pass')).rejects.toBeInstanceOf(VaultCryptoError);
    await repo.unlockWithPassphrase('vault-pass-999');
    expect(repo.getRecord<TaskRecord>('task-1')?.title).toBe('Pay electricity bill');

    // Restore backup onto a brand new clean device repository using recovery key
    const cleanRepo = new VaultRepository(`test-clean-${Math.random().toString(36).slice(2)}`);
    await expect(
      cleanRepo.restoreFromEncryptedBackup(backup, 'wrong-pass', 'passphrase')
    ).rejects.toBeInstanceOf(VaultCryptoError);
    expect(await cleanRepo.hasVault()).toBe(false);

    const restored = await cleanRepo.restoreFromEncryptedBackup(backup, rot.recoveryKey, 'recovery');
    expect(restored.recordCount).toBe(1);
    expect(cleanRepo.getRecord<TaskRecord>('task-1')?.title).toBe('Pay electricity bill');

    // Original recoveryKey from epoch 1 should NOT unlock epoch 2 backup
    await expect(
      cleanRepo.restoreFromEncryptedBackup(backup, recoveryKey, 'recovery')
    ).rejects.toBeInstanceOf(VaultCryptoError);
  });
});
