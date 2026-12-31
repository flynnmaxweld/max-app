import React, { useState } from 'react';
import Dexie from 'dexie';
import * as Y from 'yjs';
import {
  AlertTriangle,
  Bell,
  Check,
  Cloud,
  Download,
  FileBarChart2,
  KeyRound,
  Play,
  RefreshCw,
  Shield,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { bytesToBase64 } from '../../crypto/vaultCrypto';
import { VaultRepository } from '../../data/repository';
import { todayPlainDate } from '../../services/dates';
import {
  exportAllToJson,
  exportTransactionsToCsv,
  exportWritingBundleMarkdown,
} from '../../services/exporters';
import { exportEventsToIcs } from '../../services/reminders';
import { LocalDriveSimulatorAdapter, SimulatedDriveCloud } from '../../sync/googleDriveAdapter';
import { SyncEngine } from '../../sync/syncEngine';
import type { NoteRecord, TaskRecord } from '../../types/domain';

type SettingsTab = 'sync' | 'security' | 'backups' | 'preferences';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'JPY'];

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface SimStepResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function runTwoDeviceSyncSelfTest(): Promise<SimStepResult[]> {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const dbA = `max-sim-a-${suffix}`;
  const dbB = `max-sim-b-${suffix}`;
  const repoA = new VaultRepository(dbA);
  const repoB = new VaultRepository(dbB);
  const cloud = new SimulatedDriveCloud();
  const steps: SimStepResult[] = [];

  try {
    const created = await repoA.createVault('sim-passphrase-2026', { deviceId: 'sim-dev-A' });
    const adapterA = new LocalDriveSimulatorAdapter(cloud);
    const engineA = new SyncEngine(repoA, adapterA);

    const now = new Date().toISOString();
    const baseTask: TaskRecord = {
      id: 'sim-task-1',
      kind: 'task',
      deleted: false,
      revision: 0,
      clock: 0,
      updatedBy: 'sim-dev-A',
      createdAt: now,
      updatedAt: now,
      tags: [],
      links: [],
      conflicts: [],
      title: 'Verify groceries',
      notes: '',
      done: false,
      inbox: false,
      dueDate: todayPlainDate(),
      priority: 'medium',
      subtasks: [],
      recurrence: 'none',
      projectId: null,
      reminderTime: null,
    };

    const ydocBase = new Y.Doc();
    ydocBase.clientID = 101;
    ydocBase.getXmlFragment('default');
    ydocBase.getText('sim').insert(0, 'Shared line');
    const baseNote: NoteRecord = {
      id: 'sim-note-1',
      kind: 'note',
      deleted: false,
      revision: 0,
      clock: 0,
      updatedBy: 'sim-dev-A',
      createdAt: now,
      updatedAt: now,
      tags: [],
      links: [],
      conflicts: [],
      title: 'Sync Note',
      parentId: null,
      contentHtml: '<p>Shared line</p>',
      contentText: 'Shared line',
      yjsUpdateB64: bytesToBase64(Y.encodeStateAsUpdate(ydocBase)),
      pinned: false,
    };

    await repoA.saveRecord(baseTask);
    await repoA.saveRecord(baseNote);
    await engineA.sync();

    const adapterB = new LocalDriveSimulatorAdapter(cloud);
    const engineB = new SyncEngine(repoB, adapterB);
    await engineB.restoreCleanDeviceFromDrive(created.recoveryKey, 'recovery', 'sim-dev-B');
    steps.push({
      name: 'Clean device recovery restore',
      passed: repoB.getAllRecords().length === 2,
      detail: `Device B restored ${repoB.getAllRecords().length} encrypted records from Drive`,
    });

    // Both go offline and edit disjoint fields + Yjs text concurrently
    adapterA.setOnline(false);
    adapterB.setOnline(false);

    const taskA = repoA.getRecord<TaskRecord>('sim-task-1')!;
    await repoA.saveRecord({ ...taskA, title: 'Verify groceries & milk' }, ['title']);

    const taskB = repoB.getRecord<TaskRecord>('sim-task-1')!;
    await repoB.saveRecord({ ...taskB, done: true }, ['done']);

    const yA = new Y.Doc();
    yA.clientID = 201;
    Y.applyUpdate(yA, Y.encodeStateAsUpdate(ydocBase));
    yA.getText('sim').insert(0, '[A] ');
    const noteA = repoA.getRecord<NoteRecord>('sim-note-1')!;
    await repoA.saveRecord(
      { ...noteA, yjsUpdateB64: bytesToBase64(Y.encodeStateAsUpdate(yA)) },
      ['yjsUpdateB64'],
    );

    const yB = new Y.Doc();
    yB.clientID = 202;
    Y.applyUpdate(yB, Y.encodeStateAsUpdate(ydocBase));
    yB.getText('sim').insert(yB.getText('sim').length, ' [B]');
    const noteB = repoB.getRecord<NoteRecord>('sim-note-1')!;
    await repoB.saveRecord(
      { ...noteB, yjsUpdateB64: bytesToBase64(Y.encodeStateAsUpdate(yB)) },
      ['yjsUpdateB64'],
    );

    // Reconnect and sync A -> B -> A
    adapterA.setOnline(true);
    adapterB.setOnline(true);
    await engineA.sync();
    await engineB.sync();
    await engineA.sync();

    const finalTaskA = repoA.getRecord<TaskRecord>('sim-task-1')!;
    const finalTaskB = repoB.getRecord<TaskRecord>('sim-task-1')!;
    const disjointMerged =
      finalTaskA.title === 'Verify groceries & milk' &&
      finalTaskA.done === true &&
      finalTaskB.title === finalTaskA.title &&
      finalTaskB.done === finalTaskA.done;

    steps.push({
      name: 'Disjoint field convergence',
      passed: disjointMerged,
      detail: `A & B converged: "${finalTaskA.title}", done=${String(finalTaskA.done)}`,
    });

    const mergedDocA = new Y.Doc();
    const finalNoteA = repoA.getRecord<NoteRecord>('sim-note-1')!;
    const finalNoteB = repoB.getRecord<NoteRecord>('sim-note-1')!;
    if (finalNoteA.yjsUpdateB64) {
      const bin = atob(finalNoteA.yjsUpdateB64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) u8[i] = bin.charCodeAt(i);
      Y.applyUpdate(mergedDocA, u8);
    }
    const mergedText = mergedDocA.getText('sim').toString();
    const yjsConverged =
      mergedText.includes('[A]') &&
      mergedText.includes('[B]') &&
      finalNoteA.yjsUpdateB64 === finalNoteB.yjsUpdateB64;

    steps.push({
      name: 'Yjs CRDT text merge',
      passed: yjsConverged,
      detail: `Merged text: "${mergedText}"`,
    });
  } finally {
    repoA.lock();
    repoB.lock();
    await Dexie.delete(dbA).catch(() => {});
    await Dexie.delete(dbB).catch(() => {});
  }

  return steps;
}

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    setReviewReportOpen,
    vaultMetadata,
    deviceId,
    records,
    tasks,
    events,
    accounts,
    transactions,
    notes,
    journals,
    settings,
    updateSettings,
    syncStatus,
    lastSyncError,
    syncNow,
    connectGoogleDrive,
    disconnectGoogleDrive,
    changePassphrase,
    rotateDataKey,
    exportEncryptedBackupFile,
    importEncryptedBackupFile,
    testNotification,
    pushToast,
    needUpdate,
    updateApp,
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>('sync');

  // Progressive disclosure toggles so every Settings tab fits calmly
  const [showOauthConfig, setShowOauthConfig] = useState(false);
  const [showPassphraseForm, setShowPassphraseForm] = useState(false);
  const [showRotateKey, setShowRotateKey] = useState(false);
  const [showRestoreForm, setShowRestoreForm] = useState(false);

  // Sync tab state
  const [clientIdDraft, setClientIdDraft] = useState(settings.googleClientId);
  const [simRunning, setSimRunning] = useState(false);
  const [simResults, setSimResults] = useState<SimStepResult[] | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  // Security tab state
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [rotatePass, setRotatePass] = useState('');
  const [rotating, setRotating] = useState(false);
  const [rotatedInfo, setRotatedInfo] = useState<{ recoveryKey: string; keyEpoch: number } | null>(null);

  // Backups tab state
  const [restoreJson, setRestoreJson] = useState('');
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoreMode, setRestoreMode] = useState<'passphrase' | 'recovery'>('passphrase');
  const [restoreCred, setRestoreCred] = useState('');
  const [restoring, setRestoring] = useState(false);

  // Swipe down to dismiss Settings sheet (MUST stay before early return!)
  const [sheetDragY, setSheetDragY] = useState(0);
  const sheetStartRef = React.useRef<number | null>(null);
  const sheetDragRef = React.useRef(0);

  if (!settingsOpen) return null;

  const today = todayPlainDate();

  const handleSaveClientId = async () => {
    await updateSettings({ googleClientId: clientIdDraft.trim() });
    pushToast('Google OAuth Client ID saved.', 'success');
  };

  const handleConnectDrive = async () => {
    if (clientIdDraft.trim() !== settings.googleClientId) {
      await updateSettings({ googleClientId: clientIdDraft.trim() });
    }
    try {
      await connectGoogleDrive();
      pushToast('Connected to Google Drive.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Drive sign-in failed.', 'warning');
    }
  };

  const handleRunSimulator = async () => {
    setSimRunning(true);
    setSimError(null);
    try {
      const steps = await runTwoDeviceSyncSelfTest();
      setSimResults(steps);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Simulator failed.');
    } finally {
      setSimRunning(false);
    }
  };

  const handleChangePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass.length < 8) {
      pushToast('New passphrase must be at least 8 characters.', 'warning');
      return;
    }
    if (newPass !== confirmPass) {
      pushToast('New passphrases do not match.', 'warning');
      return;
    }
    setChangingPass(true);
    try {
      await changePassphrase(currPass, newPass);
      setCurrPass('');
      setNewPass('');
      setConfirmPass('');
      pushToast('Passphrase updated.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not change passphrase.', 'danger');
    } finally {
      setChangingPass(false);
    }
  };

  const handleRotateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotatePass) {
      pushToast('Enter your current passphrase to rotate the Data Key.', 'warning');
      return;
    }
    setRotating(true);
    try {
      const res = await rotateDataKey(rotatePass);
      setRotatePass('');
      setRotatedInfo(res);
      pushToast(`Rotated Data Key to epoch ${res.keyEpoch}. Save your new recovery key.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Key rotation failed.', 'danger');
    } finally {
      setRotating(false);
    }
  };

  const handleDownloadEncryptedBackup = async () => {
    const json = await exportEncryptedBackupFile();
    downloadTextFile(`max-encrypted-backup-${today}.json`, json, 'application/json');
    pushToast('Encrypted backup downloaded.', 'success');
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreFileName(file.name);
    setRestoreJson(await file.text());
  };

  const handleRestoreBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreJson || !restoreCred) {
      pushToast('Choose a backup file and enter your credential.', 'warning');
      return;
    }
    setRestoring(true);
    try {
      const count = await importEncryptedBackupFile(restoreJson, restoreCred, restoreMode);
      setRestoreJson('');
      setRestoreFileName('');
      setRestoreCred('');
      pushToast(`Restored ${count} records from encrypted backup.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Backup restore failed.', 'danger');
    } finally {
      setRestoring(false);
    }
  };

  const syncDotColor =
    syncStatus === 'Synced'
      ? 'var(--status-success)'
      : syncStatus === 'Syncing'
        ? 'var(--status-warning)'
        : syncStatus === 'Reconnect'
          ? 'var(--terracotta)'
          : 'var(--text-muted)';

  const handleHeaderTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    sheetStartRef.current = t.clientY;
    sheetDragRef.current = 0;
  };
  const handleHeaderTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t || sheetStartRef.current === null) return;
    const dy = t.clientY - sheetStartRef.current;
    if (dy > 0) {
      sheetDragRef.current = dy;
      setSheetDragY(dy);
    }
  };
  const handleHeaderTouchEnd = () => {
    sheetStartRef.current = null;
    if (sheetDragRef.current > 84) setSettingsOpen(false);
    sheetDragRef.current = 0;
    setSheetDragY(0);
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettingsOpen(false);
      }}
    >
      <div
        className="modal-dialog modal-lg settings-dialog"
        style={{
          transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
          transition: sheetDragY > 0 ? 'none' : undefined,
        }}
      >
        <div
          className="settings-header"
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
          onTouchCancel={handleHeaderTouchEnd}
        >
          <div>
            <span className="arch-eyebrow">MAX · SETTINGS</span>
            <h2 id="settings-modal-title" className="serif-heading settings-title" style={{ marginTop: 2 }}>
              Settings
            </h2>
          </div>
          <button
            type="button"
            className="settings-close-btn"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
          >
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="settings-tablist-wrap">
          <div className="settings-tablist settings-tablist-4" role="tablist" aria-label="Settings sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'sync'}
              className={`settings-tab ${tab === 'sync' ? 'active' : ''}`}
              onClick={() => setTab('sync')}
            >
              <Cloud size={15} strokeWidth={1.5} />
              <span>Sync</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'security'}
              className={`settings-tab ${tab === 'security' ? 'active' : ''}`}
              onClick={() => setTab('security')}
            >
              <Shield size={15} strokeWidth={1.5} />
              <span>Security</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'backups'}
              className={`settings-tab ${tab === 'backups' ? 'active' : ''}`}
              onClick={() => setTab('backups')}
            >
              <Download size={15} strokeWidth={1.5} />
              <span>Backups</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preferences'}
              className={`settings-tab ${tab === 'preferences' ? 'active' : ''}`}
              onClick={() => setTab('preferences')}
            >
              <Sliders size={15} strokeWidth={1.5} />
              <span>Prefs</span>
            </button>
          </div>
        </div>

        <div className="settings-body">
          {/* SYNC & GOOGLE DRIVE */}
          {tab === 'sync' && (
            <div className="settings-stack">
              <section className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title-line">
                      <span
                        className="settings-status-dot"
                        style={{ background: syncDotColor }}
                        aria-hidden="true"
                      />
                      <span className="settings-row-title">Google Drive Sync</span>
                    </div>
                    <div className="settings-row-desc">
                      {syncStatus}
                      {settings.googleUserEmail ? ` · ${settings.googleUserEmail}` : ''}
                      {settings.lastSyncAt
                        ? ` · Last synced ${new Date(settings.lastSyncAt).toLocaleString()}`
                        : ' · Local edits save immediately'}
                    </div>
                  </div>
                  <div className="settings-actions">
                    <button type="button" className="btn btn-primary btn-sm settings-btn" onClick={() => void handleConnectDrive()}>
                      <Cloud size={14} />
                      <span>{syncStatus === 'Reconnect' ? 'Reconnect' : settings.googleUserEmail ? 'Re-auth' : 'Connect'}</span>
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm settings-btn" onClick={() => void syncNow()}>
                      <RefreshCw size={14} />
                      <span>Sync now</span>
                    </button>
                    {settings.googleUserEmail && (
                      <button type="button" className="btn btn-ghost btn-sm settings-btn" onClick={() => void disconnectGoogleDrive()}>
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>

                {lastSyncError && (
                  <div className="settings-inline-notice">
                    <div className="notice-banner warning">
                      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{lastSyncError}</span>
                    </div>
                  </div>
                )}

                <div className="settings-row settings-row-col">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                    <div className="settings-row-info">
                      <span className="settings-row-title">Google OAuth Client ID</span>
                      <div className="settings-row-desc">
                        {settings.googleClientId ? 'Configured · drive.file scope only' : 'Optional · configure for Drive sync'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm settings-btn"
                      onClick={() => setShowOauthConfig((v) => !v)}
                    >
                      {showOauthConfig ? 'Hide' : 'Configure'}
                    </button>
                  </div>
                  {showOauthConfig && (
                    <div className="settings-inline-form">
                      <input
                        id="settings-google-client-id"
                        type="text"
                        aria-label="Google OAuth Web Client ID"
                        className="input mono settings-input"
                        placeholder="1234567890-abc.apps.googleusercontent.com"
                        value={clientIdDraft}
                        onChange={(e) => setClientIdDraft(e.target.value)}
                      />
                      <button type="button" className="btn btn-secondary settings-btn" onClick={() => void handleSaveClientId()}>
                        Save ID
                      </button>
                    </div>
                  )}
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Offline Sync Self-Test</div>
                    <div className="settings-row-desc">
                      Runs an isolated two-device offline edit, recovery restore, and Yjs CRDT merge check.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm settings-btn"
                    disabled={simRunning}
                    onClick={() => void handleRunSimulator()}
                  >
                    <Play size={14} />
                    <span>{simRunning ? 'Running…' : 'Run self-test'}</span>
                  </button>
                </div>

                {simError && (
                  <div className="settings-inline-notice">
                    <div className="notice-banner danger">
                      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{simError}</span>
                    </div>
                  </div>
                )}

                {simResults && (
                  <div className="settings-sublist">
                    {simResults.map((step) => (
                      <div key={step.name} className="settings-subrow">
                        <div className="settings-row-info">
                          <div className="settings-row-title" style={{ fontSize: '0.88rem' }}>{step.name}</div>
                          <div className="settings-row-desc">{step.detail}</div>
                        </div>
                        <span className={`badge ${step.passed ? 'badge-sage' : 'badge-danger'}`}>
                          {step.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SECURITY */}
          {tab === 'security' && (
            <div className="settings-stack">
              <section className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Encryption Status</div>
                    <div className="settings-row-desc mono">
                      Epoch {vaultMetadata?.keyEpoch ?? 1} · {deviceId}
                    </div>
                  </div>
                  <span className="badge badge-sage">Active</span>
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-row settings-row-col">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                    <div className="settings-row-info">
                      <div className="settings-row-title">Change passphrase</div>
                      <div className="settings-row-desc">
                        Re-wrap your vault key locally with a custom passphrase.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm settings-btn"
                      onClick={() => setShowPassphraseForm((v) => !v)}
                    >
                      {showPassphraseForm ? 'Hide' : 'Change'}
                    </button>
                  </div>
                  {showPassphraseForm && (
                    <form onSubmit={handleChangePassphrase} style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
                      <div className="settings-form-grid">
                        <label className="field-group">
                          <span className="field-label">Current passphrase</span>
                          <input
                            type="password"
                            className="input settings-input"
                            autoComplete="current-password"
                            placeholder="Current passphrase"
                            value={currPass}
                            onChange={(e) => setCurrPass(e.target.value)}
                          />
                        </label>
                        <label className="field-group">
                          <span className="field-label">New passphrase</span>
                          <input
                            type="password"
                            className="input settings-input"
                            autoComplete="new-password"
                            placeholder="8+ characters"
                            value={newPass}
                            onChange={(e) => setNewPass(e.target.value)}
                          />
                        </label>
                        <label className="field-group">
                          <span className="field-label">Confirm new</span>
                          <input
                            type="password"
                            className="input settings-input"
                            autoComplete="new-password"
                            placeholder="Repeat passphrase"
                            value={confirmPass}
                            onChange={(e) => setConfirmPass(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="settings-form-footer">
                        <button type="submit" className="btn btn-primary settings-btn" disabled={changingPass}>
                          <Check size={15} />
                          <span>{changingPass ? 'Updating…' : 'Update passphrase'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                <div className="settings-row settings-row-col">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                    <div className="settings-row-info">
                      <div className="settings-row-title-line">
                        <KeyRound size={15} strokeWidth={1.5} style={{ color: 'var(--terracotta)' }} />
                        <span className="settings-row-title">Rotate Data Key</span>
                      </div>
                      <div className="settings-row-desc">
                        Re-encrypts all records with a fresh 256-bit key.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm settings-btn"
                      onClick={() => setShowRotateKey((v) => !v)}
                    >
                      {showRotateKey ? 'Hide' : 'Rotate'}
                    </button>
                  </div>
                  {(showRotateKey || rotatedInfo) && (
                    <form onSubmit={handleRotateKey} style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
                      <div className="settings-inline-form">
                        <input
                          type="password"
                          className="input settings-input"
                          autoComplete="current-password"
                          placeholder="Current passphrase to confirm"
                          value={rotatePass}
                          onChange={(e) => setRotatePass(e.target.value)}
                        />
                        <button type="submit" className="btn btn-accent settings-btn" disabled={rotating}>
                          {rotating ? 'Rotating…' : 'Rotate Key'}
                        </button>
                      </div>
                      {rotatedInfo && (
                        <div className="notice-banner sage" style={{ flexDirection: 'column', gap: 6, width: '100%' }}>
                          <strong>New Recovery Key (Epoch {rotatedInfo.keyEpoch}) — save this now:</strong>
                          <div className="recovery-box" style={{ width: '100%' }}>
                            {rotatedInfo.recoveryKey}
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* BACKUPS & PORTABLE EXPORTS */}
          {tab === 'backups' && (
            <div className="settings-stack">
              <section className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Encrypted Vault Backup</div>
                    <div className="settings-row-desc">
                      Encrypted records and wrapped key metadata.
                      {settings.lastBackupAt
                        ? ` Last backup: ${new Date(settings.lastBackupAt).toLocaleString()}`
                        : ' No backup downloaded yet.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm settings-btn"
                    onClick={() => void handleDownloadEncryptedBackup()}
                  >
                    <Download size={14} />
                    <span>Download backup</span>
                  </button>
                </div>

                <div className="settings-row settings-row-col">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                    <div className="settings-row-info">
                      <div className="settings-row-title">Restore from backup</div>
                      <div className="settings-row-desc">
                        Unlock an encrypted <code>.json</code> backup file.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm settings-btn"
                      onClick={() => setShowRestoreForm((v) => !v)}
                    >
                      {showRestoreForm ? 'Hide' : 'Restore'}
                    </button>
                  </div>

                  {showRestoreForm && (
                    <form onSubmit={handleRestoreBackup} style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
                      <div className="settings-form-grid">
                        <label className="field-group">
                          <span className="field-label">Backup file</span>
                          <label className="settings-file-picker">
                            <Upload size={15} strokeWidth={1.5} style={{ flexShrink: 0 }} />
                            <span className="settings-file-name">{restoreFileName || 'Choose .json file…'}</span>
                            <input
                              type="file"
                              accept=".json,application/json"
                              style={{ display: 'none' }}
                              onChange={handleSelectRestoreFile}
                            />
                          </label>
                        </label>
                        <label className="field-group">
                          <span className="field-label">Unlock method</span>
                          <select
                            aria-label="Restore credential type"
                            className="select settings-input"
                            value={restoreMode}
                            onChange={(e) => setRestoreMode(e.target.value as 'passphrase' | 'recovery')}
                          >
                            <option value="passphrase">Passphrase</option>
                            <option value="recovery">Recovery Key</option>
                          </select>
                        </label>
                        <label className="field-group">
                          <span className="field-label">
                            {restoreMode === 'passphrase' ? 'Backup passphrase' : 'Recovery key'}
                          </span>
                          <input
                            type="password"
                            className="input settings-input"
                            placeholder={restoreMode === 'passphrase' ? 'Enter passphrase' : 'Enter recovery key'}
                            value={restoreCred}
                            onChange={(e) => setRestoreCred(e.target.value)}
                          />
                        </label>
                      </div>

                      <div className="settings-form-footer">
                        <button
                          type="submit"
                          className="btn btn-secondary settings-btn"
                          disabled={restoring || !restoreJson}
                        >
                          {restoring ? 'Restoring…' : 'Restore backup'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-row settings-row-col">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Portable Unencrypted Exports</div>
                    <div className="settings-row-desc">
                      Plaintext files readable without your passphrase. Store them carefully.
                    </div>
                  </div>
                  <div className="settings-export-grid">
                    <button
                      type="button"
                      className="settings-export-btn"
                      onClick={() => {
                        downloadTextFile(`max-export-${today}.json`, exportAllToJson(records), 'application/json');
                        pushToast('Exported unencrypted JSON.', 'default');
                      }}
                    >
                      <Download size={15} />
                      <div>
                        <div className="settings-export-name">All records</div>
                        <div className="settings-export-ext">.json</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="settings-export-btn"
                      onClick={() => {
                        downloadTextFile(
                          `max-money-${today}.csv`,
                          exportTransactionsToCsv(transactions, accounts),
                          'text/csv;charset=utf-8',
                        );
                        pushToast('Exported unencrypted CSV.', 'default');
                      }}
                    >
                      <Download size={15} />
                      <div>
                        <div className="settings-export-name">Money</div>
                        <div className="settings-export-ext">.csv</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="settings-export-btn"
                      onClick={() => {
                        downloadTextFile(
                          `max-writing-${today}.md`,
                          exportWritingBundleMarkdown(notes, journals),
                          'text/markdown;charset=utf-8',
                        );
                        pushToast('Exported unencrypted Markdown.', 'default');
                      }}
                    >
                      <Download size={15} />
                      <div>
                        <div className="settings-export-name">Notes &amp; Journal</div>
                        <div className="settings-export-ext">.md</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="settings-export-btn"
                      onClick={() => {
                        downloadTextFile(
                          `max-calendar-${today}.ics`,
                          exportEventsToIcs(events, tasks),
                          'text/calendar;charset=utf-8',
                        );
                        pushToast('Exported unencrypted .ics calendar.', 'default');
                      }}
                    >
                      <Download size={15} />
                      <div>
                        <div className="settings-export-name">Calendar</div>
                        <div className="settings-export-ext">.ics</div>
                      </div>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* PREFERENCES */}
          {tab === 'preferences' && (
            <div className="settings-stack">
              <section className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <label className="settings-row-title" htmlFor="pref-currency">
                      Default currency
                    </label>
                    <div className="settings-row-desc">
                      Used for new accounts, budgets, and monthly summaries.
                    </div>
                  </div>
                  <select
                    id="pref-currency"
                    className="select settings-select"
                    value={settings.defaultCurrency}
                    onChange={(e) => void updateSettings({ defaultCurrency: e.target.value })}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Reminders</div>
                    <div className="settings-row-desc">
                      Exact local notifications on Android; in-app alerts on web.
                    </div>
                  </div>
                  <div className="settings-actions">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.remindersEnabled}
                      aria-label="Toggle reminders"
                      className={`settings-switch ${settings.remindersEnabled ? 'on' : ''}`}
                      onClick={() => void updateSettings({ remindersEnabled: !settings.remindersEnabled })}
                    >
                      <span className="settings-switch-thumb" />
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm settings-btn" onClick={() => void testNotification()}>
                      <Bell size={14} strokeWidth={1.5} />
                      <span>Test</span>
                    </button>
                  </div>
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Software Update</div>
                    <div className="settings-row-desc">
                      {needUpdate
                        ? `New version available (current v${__APP_VERSION__}).`
                        : `MAX OS v${__APP_VERSION__} is up to date.`}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={needUpdate ? 'btn btn-accent btn-sm settings-btn' : 'btn btn-secondary btn-sm settings-btn'}
                    onClick={() => {
                      if (needUpdate) {
                        updateApp();
                      } else {
                        pushToast('Checking for latest update…', 'default');
                        if ('serviceWorker' in navigator) {
                          void navigator.serviceWorker.getRegistration().then((reg) => {
                            if (reg) void reg.update();
                          });
                        }
                      }
                    }}
                  >
                    <RefreshCw size={14} />
                    <span>{needUpdate ? 'Update' : 'Check'}</span>
                  </button>
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Onboarding Tour</div>
                    <div className="settings-row-desc">
                      Replay guided setup for modules and banking rules.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm settings-btn"
                    onClick={() => {
                      void updateSettings({ onboardingCompleted: false });
                      setSettingsOpen(false);
                    }}
                  >
                    Replay
                  </button>
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Weekly &amp; Monthly Review</div>
                    <div className="settings-row-desc">
                      Summary of tasks, habits, money, and PDF export.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm settings-btn"
                    onClick={() => {
                      setSettingsOpen(false);
                      setReviewReportOpen(true);
                    }}
                  >
                    <FileBarChart2 size={14} />
                    <span>Open</span>
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>

        <div className="settings-footer">
          <button type="button" className="btn btn-primary settings-done-btn" onClick={() => setSettingsOpen(false)}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
