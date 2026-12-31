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
  Lock,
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
import type { AppSettings, NoteRecord, TaskRecord, ThemeMode } from '../../types/domain';

type SettingsTab = 'sync' | 'security' | 'backups' | 'preferences';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'JPY'];

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  desc: string;
  bg: string;
  card: string;
  accent: string;
}> = [
  { id: 'dark', label: 'Classic Sheet', desc: 'Charcoal & terracotta', bg: '#0C0C0C', card: '#202020', accent: '#D97757' },
  { id: 'quiet', label: 'Quiet', desc: 'Warm minimal matte', bg: '#1A1A18', card: '#232321', accent: '#D97757' },
  { id: 'ember', label: 'Ember', desc: 'Midnight & amber', bg: '#14141F', card: '#1F1F30', accent: '#FFB86B' },
  { id: 'hearth', label: 'Hearth', desc: 'Forest slate & gold', bg: '#141C1A', card: '#1F2A27', accent: '#E8B564' },
  { id: 'indigo-dark', label: 'Indigo Dark', desc: 'OLED black & violet', bg: '#000000', card: '#1C1C1E', accent: '#9D9AFF' },
  { id: 'indigo-light', label: 'Indigo Light', desc: 'Crisp light & indigo', bg: '#F2F2F7', card: '#FFFFFF', accent: '#4B45C6' },
  { id: 'mono', label: 'Mono', desc: 'Pure black & white', bg: '#000000', card: '#1A1A1A', accent: '#FFFFFF' },
  { id: 'system', label: 'System', desc: 'Follows device mode', bg: 'linear-gradient(135deg, #0C0C0C 50%, #F2F2F7 50%)', card: '#2C2C2B', accent: '#D97757' },
];

const WIDGET_OPTIONS: Array<{
  id: AppSettings['dashboardWidgets'][number];
  label: string;
}> = [
  { id: 'today-tasks', label: 'Today Tasks, Events & Bills' },
  { id: 'habits', label: 'Habit Check-ins' },
  { id: 'journal-prompt', label: 'Daily Journal Prompt' },
  { id: 'money-pulse', label: 'Monthly Money Pulse' },
  { id: 'goals', label: 'Active Goals' },
];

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
    lockVault,
    exportEncryptedBackupFile,
    importEncryptedBackupFile,
    testNotification,
    pushToast,
    needUpdate,
    updateApp,
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>('sync');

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

  const toggleWidget = (widgetId: AppSettings['dashboardWidgets'][number]) => {
    const exists = settings.dashboardWidgets.includes(widgetId);
    const next = exists
      ? settings.dashboardWidgets.filter((w) => w !== widgetId)
      : [...settings.dashboardWidgets, widgetId];
    void updateSettings({ dashboardWidgets: next });
  };

  const syncDotColor =
    syncStatus === 'Synced'
      ? 'var(--status-success)'
      : syncStatus === 'Syncing'
        ? 'var(--status-warning)'
        : syncStatus === 'Reconnect'
          ? 'var(--terracotta)'
          : 'var(--text-muted)';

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
      <div className="modal-dialog modal-lg settings-dialog">
        <div className="settings-header">
          <div>
            <h2 id="settings-modal-title" className="serif-heading settings-title">
              Settings
            </h2>
          </div>
          <button
            type="button"
            className="settings-close-btn"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
          >
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>

        <div className="settings-tablist-wrap">
          <div className="settings-tablist" role="tablist" aria-label="Settings sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'sync'}
              className={`settings-tab ${tab === 'sync' ? 'active' : ''}`}
              onClick={() => setTab('sync')}
            >
              <Cloud size={15} strokeWidth={1.8} />
              <span>Sync &amp; Drive</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'security'}
              className={`settings-tab ${tab === 'security' ? 'active' : ''}`}
              onClick={() => setTab('security')}
            >
              <Shield size={15} strokeWidth={1.8} />
              <span>Security</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'backups'}
              className={`settings-tab ${tab === 'backups' ? 'active' : ''}`}
              onClick={() => setTab('backups')}
            >
              <Download size={15} strokeWidth={1.8} />
              <span>Backups</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preferences'}
              className={`settings-tab ${tab === 'preferences' ? 'active' : ''}`}
              onClick={() => setTab('preferences')}
            >
              <Sliders size={15} strokeWidth={1.8} />
              <span>Preferences</span>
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
                  <div className="settings-row-info">
                    <label className="settings-row-title" htmlFor="settings-google-client-id">
                      Google OAuth Web Client ID
                    </label>
                    <div className="settings-row-desc">
                      Uses the narrow <code>drive.file</code> scope only. Web tokens refresh roughly hourly.
                    </div>
                  </div>
                  <div className="settings-inline-form">
                    <input
                      id="settings-google-client-id"
                      type="text"
                      className="input mono settings-input"
                      placeholder="1234567890-abc.apps.googleusercontent.com"
                      value={clientIdDraft}
                      onChange={(e) => setClientIdDraft(e.target.value)}
                    />
                    <button type="button" className="btn btn-secondary settings-btn" onClick={() => void handleSaveClientId()}>
                      Save ID
                    </button>
                  </div>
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
                    <div className="settings-row-title">Vault Status</div>
                    <div className="settings-row-desc mono">
                      Epoch {vaultMetadata?.keyEpoch ?? 1} · {deviceId}
                    </div>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm settings-btn" onClick={lockVault}>
                    <Lock size={14} />
                    <span>Lock now</span>
                  </button>
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <label className="settings-row-title" htmlFor="autolock-select">
                      Auto-lock timer
                    </label>
                    <div className="settings-row-desc">
                      Automatically lock the vault after inactivity.
                    </div>
                  </div>
                  <select
                    id="autolock-select"
                    className="select settings-select"
                    value={settings.autoLockMinutes}
                    onChange={(e) => void updateSettings({ autoLockMinutes: Number(e.target.value) })}
                  >
                    <option value={1}>1 min</option>
                    <option value={5}>5 min</option>
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                    <option value={0}>Never</option>
                  </select>
                </div>
              </section>

              <section className="settings-card">
                <form onSubmit={handleChangePassphrase} className="settings-row settings-row-col">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Change passphrase</div>
                    <div className="settings-row-desc">
                      Re-wraps your vault key locally with a new passphrase (8+ characters).
                    </div>
                  </div>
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

                <form onSubmit={handleRotateKey} className="settings-row settings-row-col">
                  <div className="settings-row-info">
                    <div className="settings-row-title-line">
                      <KeyRound size={15} style={{ color: 'var(--terracotta)' }} />
                      <span className="settings-row-title">Rotate Data Key</span>
                    </div>
                    <div className="settings-row-desc">
                      Generates a new 256-bit key, re-encrypts all records, and issues a fresh recovery key to revoke any lost device.
                    </div>
                  </div>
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

                <form onSubmit={handleRestoreBackup} className="settings-row settings-row-col">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Restore from backup file</div>
                    <div className="settings-row-desc">
                      Select an encrypted <code>.json</code> backup and unlock it with its passphrase or recovery key.
                    </div>
                  </div>

                  <div className="settings-form-grid">
                    <label className="field-group">
                      <span className="field-label">Backup file</span>
                      <label className="settings-file-picker">
                        <Upload size={15} style={{ flexShrink: 0 }} />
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
                <div className="settings-row settings-row-col">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Appearance &amp; Theme</div>
                    <div className="settings-row-desc">
                      Synced across PC, Android, and iOS.
                    </div>
                  </div>
                  <div className="theme-picker-grid" role="radiogroup" aria-label="Theme">
                    {THEME_OPTIONS.map((t) => {
                      const active =
                        settings.theme === t.id ||
                        (t.id === 'indigo-light' && settings.theme === 'light');
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`theme-swatch-card ${active ? 'active' : ''}`}
                          onClick={() => void updateSettings({ theme: t.id })}
                        >
                          <div className="theme-swatch-preview" style={{ background: t.bg }}>
                            <span className="theme-swatch-bar" style={{ background: t.card }} />
                            <span className="theme-swatch-dot" style={{ background: t.accent }} />
                          </div>
                          <div className="theme-swatch-text">
                            <div className="theme-swatch-label">{t.label}</div>
                            <div className="theme-swatch-desc">{t.desc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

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
                      <Bell size={14} />
                      <span>Test</span>
                    </button>
                  </div>
                </div>

                <div className="settings-row settings-row-col">
                  <div className="settings-row-info">
                    <div className="settings-row-title">Today Widgets</div>
                    <div className="settings-row-desc">
                      Choose what appears on your Today screen.
                    </div>
                  </div>
                  <div className="settings-chip-wrap">
                    {WIDGET_OPTIONS.map((w) => {
                      const active = settings.dashboardWidgets.includes(w.id);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          className={`chip settings-chip ${active ? 'active' : ''}`}
                          onClick={() => toggleWidget(w.id)}
                        >
                          {active && <Check size={13} />}
                          <span>{w.label}</span>
                        </button>
                      );
                    })}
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
