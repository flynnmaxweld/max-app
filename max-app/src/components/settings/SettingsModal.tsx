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

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
      <div className="modal-dialog modal-lg">
        <div className="modal-header">
          <h2 id="settings-modal-title" style={{ fontSize: '1.25rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Settings
          </h2>
          <button
            type="button"
            className="btn-icon"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Top iOS Software Update Card — always visible */}
          <div className="apple-group" style={{ marginBottom: 14 }}>
            <div className="apple-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="apple-row-icon">
                  <RefreshCw size={16} />
                </span>
                <div>
                  <strong style={{ display: 'block', fontSize: '0.94rem' }}>
                    Software Update · v{__APP_VERSION__}
                  </strong>
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    {needUpdate
                      ? 'New version ready to install.'
                      : 'MAX OS is up to date.'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={needUpdate ? 'btn btn-accent btn-sm' : 'btn btn-secondary btn-sm'}
                onClick={() => {
                  if (needUpdate) {
                    updateApp();
                  } else {
                    pushToast('Checking for latest update…', 'default');
                    if ('serviceWorker' in navigator) {
                      void navigator.serviceWorker.getRegistration().then((reg) => {
                        if (reg) {
                          void reg.update();
                        }
                      });
                    }
                  }
                }}
              >
                {needUpdate ? 'Update & Reload' : 'Check Now'}
              </button>
            </div>
          </div>

          <div className="pill-tabs" role="tablist" aria-label="Settings sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'sync'}
              className={`pill-tab ${tab === 'sync' ? 'active' : ''}`}
              onClick={() => setTab('sync')}
            >
              <Cloud size={14} style={{ marginRight: 6 }} />
              Sync &amp; Drive
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'security'}
              className={`pill-tab ${tab === 'security' ? 'active' : ''}`}
              onClick={() => setTab('security')}
            >
              <Shield size={14} style={{ marginRight: 6 }} />
              Security
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'backups'}
              className={`pill-tab ${tab === 'backups' ? 'active' : ''}`}
              onClick={() => setTab('backups')}
            >
              <Download size={14} style={{ marginRight: 6 }} />
              Backups &amp; Exports
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preferences'}
              className={`pill-tab ${tab === 'preferences' ? 'active' : ''}`}
              onClick={() => setTab('preferences')}
            >
              <Sliders size={14} style={{ marginRight: 6 }} />
              Preferences
            </button>
          </div>

          {/* SYNC & GOOGLE DRIVE */}
          {tab === 'sync' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong>Google Drive Sync</strong>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      Status: <strong>{syncStatus}</strong>
                      {settings.googleUserEmail ? ` · ${settings.googleUserEmail}` : ''}
                      {settings.lastSyncAt ? ` · Last synced ${new Date(settings.lastSyncAt).toLocaleString()}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleConnectDrive()}>
                      <Cloud size={14} />
                      <span>{syncStatus === 'Reconnect' ? 'Reconnect' : settings.googleUserEmail ? 'Reconnect / Auth' : 'Connect Drive'}</span>
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void syncNow()}>
                      <RefreshCw size={14} />
                      <span>Sync now</span>
                    </button>
                    {settings.googleUserEmail && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void disconnectGoogleDrive()}>
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>

                {lastSyncError && (
                  <div className="notice-banner warning">
                    <AlertTriangle size={16} />
                    <span>{lastSyncError}</span>
                  </div>
                )}

                <div className="field-group">
                  <label className="field-label" htmlFor="settings-google-client-id">
                    Google OAuth Web Client ID (<code>drive.file</code> scope only)
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="settings-google-client-id"
                      type="text"
                      className="input mono"
                      placeholder="1234567890-abc.apps.googleusercontent.com"
                      value={clientIdDraft}
                      onChange={(e) => setClientIdDraft(e.target.value)}
                    />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSaveClientId()}>
                      Save ID
                    </button>
                  </div>
                </div>

                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Web OAuth tokens expire after ~1 hour and show “Reconnect”. Local edits always save immediately to encrypted IndexedDB.
                </p>
              </div>

              <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong>Two-Device Offline Sync Simulator</strong>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      Runs an isolated two-device offline edit, recovery restore, and Yjs CRDT merge self-test.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={simRunning}
                    onClick={() => void handleRunSimulator()}
                  >
                    <Play size={14} />
                    <span>{simRunning ? 'Running…' : 'Run self-test'}</span>
                  </button>
                </div>

                {simError && (
                  <div className="notice-banner danger">
                    <AlertTriangle size={16} />
                    <span>{simError}</span>
                  </div>
                )}

                {simResults && (
                  <div className="row-list">
                    {simResults.map((step) => (
                      <div key={step.name} className="row-item" style={{ padding: '8px 10px' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{step.name}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{step.detail}</div>
                        </div>
                        <span className={`badge ${step.passed ? 'badge-sage' : 'badge-danger'}`}>
                          {step.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECURITY */}
          {tab === 'security' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-subtle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Vault metadata</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }} className="mono">
                    Epoch {vaultMetadata?.keyEpoch ?? 1} · Device {deviceId}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label htmlFor="autolock-select" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                    Auto-lock:
                  </label>
                  <select
                    id="autolock-select"
                    className="select"
                    style={{ width: 'auto', padding: '5px 10px' }}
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
                  <button type="button" className="btn btn-secondary btn-sm" onClick={lockVault}>
                    <Lock size={14} />
                    <span>Lock now</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleChangePassphrase} className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong>Change passphrase</strong>
                <div className="grid-3">
                  <input
                    type="password"
                    className="input"
                    placeholder="Current passphrase"
                    value={currPass}
                    onChange={(e) => setCurrPass(e.target.value)}
                  />
                  <input
                    type="password"
                    className="input"
                    placeholder="New passphrase (8+ chars)"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                  />
                  <input
                    type="password"
                    className="input"
                    placeholder="Confirm new passphrase"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={changingPass}>
                    <Check size={14} />
                    <span>{changingPass ? 'Updating…' : 'Update passphrase'}</span>
                  </button>
                </div>
              </form>

              <form onSubmit={handleRotateKey} className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <KeyRound size={16} style={{ color: 'var(--terracotta)' }} />
                  <strong>Rotate Data Key (keyEpoch + 1)</strong>
                </div>
                <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                  Changing your passphrase alone does not revoke a lost device that already holds the data key.
                  Rotating generates a new 256-bit data key, re-encrypts all records, and issues a new recovery key.
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="password"
                    className="input"
                    style={{ flex: '1 1 200px' }}
                    placeholder="Enter current passphrase to rotate…"
                    value={rotatePass}
                    onChange={(e) => setRotatePass(e.target.value)}
                  />
                  <button type="submit" className="btn btn-accent btn-sm" disabled={rotating}>
                    {rotating ? 'Rotating…' : 'Rotate Data Key'}
                  </button>
                </div>

                {rotatedInfo && (
                  <div className="notice-banner sage" style={{ flexDirection: 'column', gap: 6 }}>
                    <strong>New Recovery Key (Epoch {rotatedInfo.keyEpoch}) — save this now:</strong>
                    <div className="recovery-box" style={{ width: '100%' }}>
                      {rotatedInfo.recoveryKey}
                    </div>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* BACKUPS & PORTABLE EXPORTS */}
          {tab === 'backups' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong>Encrypted Vault Backup</strong>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      Contains your encrypted records and wrapped key metadata.
                      {settings.lastBackupAt ? ` Last backup: ${new Date(settings.lastBackupAt).toLocaleString()}` : ''}
                    </div>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleDownloadEncryptedBackup()}>
                    <Download size={14} />
                    <span>Download encrypted backup</span>
                  </button>
                </div>

                <hr className="divider" />

                <form onSubmit={handleRestoreBackup} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong style={{ fontSize: '0.875rem' }}>Restore from encrypted backup file</strong>
                  <div className="grid-3">
                    <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', justifyContent: 'flex-start' }}>
                      <Upload size={14} />
                      <span>{restoreFileName || 'Choose .json backup…'}</span>
                      <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleSelectRestoreFile} />
                    </label>
                    <select
                      aria-label="Restore credential type"
                      className="select"
                      value={restoreMode}
                      onChange={(e) => setRestoreMode(e.target.value as 'passphrase' | 'recovery')}
                    >
                      <option value="passphrase">Unlock with Passphrase</option>
                      <option value="recovery">Unlock with Recovery Key</option>
                    </select>
                    <input
                      type="password"
                      className="input"
                      placeholder={restoreMode === 'passphrase' ? 'Backup passphrase' : 'Recovery key'}
                      value={restoreCred}
                      onChange={(e) => setRestoreCred(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn btn-secondary btn-sm" disabled={restoring || !restoreJson}>
                      {restoring ? 'Restoring…' : 'Restore backup'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong>Portable Unencrypted Exports</strong>
                <div className="notice-banner warning">
                  <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                  <span>
                    <strong>Warning:</strong> JSON, CSV, Markdown, and .ics exports are <strong>unencrypted plaintext</strong>.
                    Anyone who opens these files can read your data without your passphrase.
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      downloadTextFile(`max-export-${today}.json`, exportAllToJson(records), 'application/json');
                      pushToast('Exported unencrypted JSON.', 'default');
                    }}
                  >
                    <Download size={14} />
                    <span>All records (.json)</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      downloadTextFile(
                        `max-money-${today}.csv`,
                        exportTransactionsToCsv(transactions, accounts),
                        'text/csv;charset=utf-8',
                      );
                      pushToast('Exported unencrypted CSV.', 'default');
                    }}
                  >
                    <Download size={14} />
                    <span>Money (.csv)</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      downloadTextFile(
                        `max-writing-${today}.md`,
                        exportWritingBundleMarkdown(notes, journals),
                        'text/markdown;charset=utf-8',
                      );
                      pushToast('Exported unencrypted Markdown.', 'default');
                    }}
                  >
                    <Download size={14} />
                    <span>Notes &amp; Journal (.md)</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      downloadTextFile(
                        `max-calendar-${today}.ics`,
                        exportEventsToIcs(events, tasks),
                        'text/calendar;charset=utf-8',
                      );
                      pushToast('Exported unencrypted .ics calendar.', 'default');
                    }}
                  >
                    <Download size={14} />
                    <span>Calendar (.ics)</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PREFERENCES */}
          {tab === 'preferences' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-subtle">
                <strong style={{ display: 'block', marginBottom: 4 }}>Appearance &amp; Theme</strong>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: 12 }}>
                  Syncs across PC, Android, and iOS.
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
                        <div>
                          <div className="theme-swatch-label">{t.label}</div>
                          <div className="theme-swatch-desc">{t.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid-2">
                <div className="card-subtle field-group">
                  <label className="field-label" htmlFor="pref-currency">Default currency</label>
                  <select
                    id="pref-currency"
                    className="select"
                    value={settings.defaultCurrency}
                    onChange={(e) => void updateSettings({ defaultCurrency: e.target.value })}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="card-subtle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <strong>Reminders</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Android APK schedules exact local notifications; web shows in-app alerts while open and missed items on launch.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.875rem' }}>
                    <input
                      type="checkbox"
                      checked={settings.remindersEnabled}
                      onChange={(e) => void updateSettings({ remindersEnabled: e.target.checked })}
                    />
                    Enabled
                  </label>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void testNotification()}>
                    <Bell size={14} />
                    <span>Test reminder</span>
                  </button>
                </div>
              </div>

              <div className="card-subtle">
                <strong style={{ display: 'block', marginBottom: 8 }}>Today Dashboard Widgets</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {WIDGET_OPTIONS.map((w) => {
                    const active = settings.dashboardWidgets.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        className={`chip ${active ? 'active' : ''}`}
                        onClick={() => toggleWidget(w.id)}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="card-subtle" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <strong>Modules &amp; Onboarding</strong>
                  <p className="muted" style={{ fontSize: '0.82rem', margin: '2px 0 0' }}>
                    Replay the guided setup to toggle modules, notifications, and banking rules.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    void updateSettings({ onboardingCompleted: false });
                    setSettingsOpen(false);
                  }}
                >
                  Replay Onboarding Tour
                </button>
              </div>

              <div className="card-subtle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <strong>Weekly &amp; Monthly Review + PDF Report</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Reflect on tasks, habits, money, and writing with one-click print/PDF export.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setSettingsOpen(false);
                    setReviewReportOpen(true);
                  }}
                >
                  <FileBarChart2 size={14} />
                  <span>Open review</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={() => setSettingsOpen(false)}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
