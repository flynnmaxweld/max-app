import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CloudDownload,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { getRecoveryKeyGroups } from '../../crypto/vaultCrypto';
import { useApp } from '../../state/AppContext';

type GateMode = 'unlock-passphrase' | 'unlock-recovery' | 'restore';

export const VaultGate: React.FC = () => {
  const {
    vaultStatus,
    pendingRecoveryKey,
    setupVault,
    completeOnboarding,
    unlockVault,
    unlockWithRecovery,
    importEncryptedBackupFile,
    restoreFromDriveWithRecovery,
    toasts,
    dismissToast,
    pushToast,
  } = useApp();

  // Onboarding state
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [googleClientId, setGoogleClientId] = useState('');
  const [generatedRecoveryKey, setGeneratedRecoveryKey] = useState<string | null>(null);
  const [confirmGroupA, setConfirmGroupA] = useState('');
  const [confirmGroupB, setConfirmGroupB] = useState('');
  const [acknowledgedTerms, setAcknowledgedTerms] = useState(false);
  const [onboardingCompleteReady, setOnboardingCompleteReady] = useState(false);
  const [showRestoreOnFreshDevice, setShowRestoreOnFreshDevice] = useState(false);

  // Unlock / Restore state
  const [gateMode, setGateMode] = useState<GateMode>('unlock-passphrase');
  const [unlockInput, setUnlockInput] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [backupFileText, setBackupFileText] = useState('');
  const [backupFileName, setBackupFileName] = useState('');
  const [restoreCredential, setRestoreCredential] = useState('');
  const [restoreCredentialMode, setRestoreCredentialMode] = useState<'passphrase' | 'recovery'>('recovery');
  const [driveClientId, setDriveClientId] = useState('');
  const [driveRecoveryKey, setDriveRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeRecoveryKey = generatedRecoveryKey ?? pendingRecoveryKey;

  const recoveryGroups = useMemo(
    () => (activeRecoveryKey ? getRecoveryKeyGroups(activeRecoveryKey) : []),
    [activeRecoveryKey]
  );

  // Deterministic indices (2nd and 5th group, 1-indexed -> indices 1 and 4)
  const checkIndices = useMemo(() => {
    if (recoveryGroups.length < 5) return [0, 1];
    return [1, 4];
  }, [recoveryGroups]);

  const confirmationValid = useMemo(() => {
    if (!activeRecoveryKey || recoveryGroups.length === 0) return false;
    const expectedA = (recoveryGroups[checkIndices[0]] ?? '').toUpperCase();
    const expectedB = (recoveryGroups[checkIndices[1]] ?? '').toUpperCase();
    return (
      confirmGroupA.trim().toUpperCase() === expectedA &&
      confirmGroupB.trim().toUpperCase() === expectedB &&
      acknowledgedTerms
    );
  }, [
    activeRecoveryKey,
    recoveryGroups,
    checkIndices,
    confirmGroupA,
    confirmGroupB,
    acknowledgedTerms,
  ]);

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passphrase.length < 8) {
      setError('Use at least 8 characters for your vault passphrase.');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.');
      return;
    }
    setBusy(true);
    try {
      const { recoveryKey } = await setupVault(passphrase, {
        defaultCurrency: defaultCurrency.trim().toUpperCase() || 'INR',
        googleClientId: googleClientId.trim(),
      });
      setGeneratedRecoveryKey(recoveryKey);
      setOnboardingCompleteReady(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyRecoveryKey = async () => {
    if (!activeRecoveryKey) return;
    try {
      await navigator.clipboard.writeText(activeRecoveryKey);
      pushToast('Recovery key copied to clipboard.', 'success');
    } catch {
      pushToast('Copy manually from the box above.', 'warning');
    }
  };

  const handleDownloadRecoveryTxt = () => {
    if (!activeRecoveryKey) return;
    const content = [
      'MAX — Private Life OS Recovery Key',
      `Created: ${new Date().toISOString()}`,
      '',
      activeRecoveryKey,
      '',
      'Store this key offline in a safe place. Anyone with this key and your encrypted vault can decrypt your data.',
      'MAX cannot reset or recover your vault without your passphrase or this recovery key.',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'max-recovery-key.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleUnlockPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!unlockInput) {
      setError('Enter your passphrase.');
      return;
    }
    setBusy(true);
    try {
      await unlockVault(unlockInput);
      setUnlockInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passphrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!recoveryInput.trim()) {
      setError('Enter your recovery key.');
      return;
    }
    setBusy(true);
    try {
      await unlockWithRecovery(recoveryInput.trim());
      setRecoveryInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid recovery key.');
    } finally {
      setBusy(false);
    }
  };

  const handleBackupFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupFileName(file.name);
    const text = await file.text();
    setBackupFileText(text);
    setError(null);
  };

  const handleRestoreFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!backupFileText) {
      setError('Choose an encrypted MAX backup (.json) file first.');
      return;
    }
    if (!restoreCredential.trim()) {
      setError('Enter the passphrase or recovery key for this backup.');
      return;
    }
    setBusy(true);
    try {
      const count = await importEncryptedBackupFile(
        backupFileText,
        restoreCredential.trim(),
        restoreCredentialMode
      );
      pushToast(`Restored ${count} encrypted records.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!driveClientId.trim() || !driveRecoveryKey.trim()) {
      setError('Enter your Google OAuth Client ID and your Recovery Key.');
      return;
    }
    setBusy(true);
    try {
      const count = await restoreFromDriveWithRecovery(
        driveRecoveryKey.trim(),
        driveClientId.trim()
      );
      pushToast(`Restored ${count} records from Google Drive.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive restore failed.');
    } finally {
      setBusy(false);
    }
  };

  if (vaultStatus === 'loading') {
    return (
      <main className="vault-gate">
        <div className="vault-card" aria-busy="true">
          <div className="vault-brand">
            <div className="vault-mark">M</div>
            <div>
              <h1 className="serif-heading" style={{ fontSize: '1.5rem' }}>
                MAX
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                Opening encrypted vault…
              </p>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // Step 2 of onboarding: Recovery Key display + mandatory partial confirmation
  if ((vaultStatus === 'onboarding' || activeRecoveryKey) && !onboardingCompleteReady && activeRecoveryKey) {
    const idxA = checkIndices[0] + 1;
    const idxB = checkIndices[1] + 1;
    return (
      <main className="vault-gate">
        <section className="vault-card" aria-labelledby="recovery-title">
          <div className="vault-brand">
            <div className="vault-mark">M</div>
            <div>
              <h1 id="recovery-title" className="serif-heading" style={{ fontSize: '1.5rem' }}>
                Save your recovery key
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                Shown once. Required if you forget your passphrase or restore a new device.
              </p>
            </div>
          </div>

          <div className="recovery-box" aria-label="Recovery key">
            {activeRecoveryKey}
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyRecoveryKey}>
              <Copy size={15} />
              Copy key
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadRecoveryTxt}>
              <Download size={15} />
              Save as .txt
            </button>
          </div>

          <hr className="divider" />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              Confirm you saved it by entering group <strong>#{idxA}</strong> and group{' '}
              <strong>#{idxB}</strong> (4 characters each):
            </p>
            <div className="grid-2">
              <div className="field-group">
                <label className="field-label" htmlFor="confirm-group-a">
                  Group #{idxA}
                </label>
                <input
                  id="confirm-group-a"
                  className="input mono"
                  value={confirmGroupA}
                  onChange={(e) => setConfirmGroupA(e.target.value)}
                  placeholder="XXXX"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="confirm-group-b">
                  Group #{idxB}
                </label>
                <input
                  id="confirm-group-b"
                  className="input mono"
                  value={confirmGroupB}
                  onChange={(e) => setConfirmGroupB(e.target.value)}
                  placeholder="XXXX"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                fontSize: '0.84rem',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={acknowledgedTerms}
                onChange={(e) => setAcknowledgedTerms(e.target.checked)}
                style={{ marginTop: 3, width: 18, height: 18 }}
              />
              <span>
                I saved this recovery key offline. I understand MAX cannot recover my data without my
                passphrase or recovery key.
              </span>
            </label>

            <button
              type="button"
              className="btn btn-primary"
              disabled={!confirmationValid}
              onClick={() => {
                setOnboardingCompleteReady(true);
                setGeneratedRecoveryKey(null);
                completeOnboarding();
              }}
            >
              <Check size={17} />
              Enter MAX
            </button>
          </div>
        </section>
        {toasts.length > 0 && (
          <div className="toast-stack no-print" aria-live="polite" aria-atomic="true">
            {toasts.map((toast) => (
              <div key={toast.id} className="toast-item">
                <span>{toast.message}</span>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  style={{ padding: '2px 6px', minHeight: 26 }}
                  onClick={() => dismissToast(toast.id)}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    );
  }

  // Uninitialized: Create Vault OR Restore Clean Device
  if (vaultStatus === 'uninitialized') {
    return (
      <main className="vault-gate">
        <section className="vault-card" aria-labelledby="setup-title">
          <div className="vault-brand">
            <div className="vault-mark">M</div>
            <div>
              <h1 id="setup-title" className="serif-heading" style={{ fontSize: '1.6rem' }}>
                MAX
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                Private, offline-first life ledger. Encrypted on your device.
              </p>
            </div>
          </div>

          <div className="pill-tabs" style={{ width: '100%', marginBottom: 16 }}>
            <button
              type="button"
              className={`pill-tab ${!showRestoreOnFreshDevice ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setShowRestoreOnFreshDevice(false);
                setError(null);
              }}
            >
              Create new vault
            </button>
            <button
              type="button"
              className={`pill-tab ${showRestoreOnFreshDevice ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setShowRestoreOnFreshDevice(true);
                setError(null);
              }}
            >
              Restore device
            </button>
          </div>

          {!showRestoreOnFreshDevice ? (
            <form onSubmit={handleCreateVault} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
              <div className="field-group">
                <label className="field-label" htmlFor="setup-passphrase">
                  Vault passphrase
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="setup-passphrase"
                    type={showPassphrase ? 'text' : 'password'}
                    className="input"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    style={{ paddingRight: 44 }}
                  />
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                    onClick={() => setShowPassphrase((v) => !v)}
                    style={{ position: 'absolute', right: 4, top: 3 }}
                  >
                    {showPassphrase ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="setup-confirm">
                  Confirm passphrase
                </label>
                <input
                  id="setup-confirm"
                  type={showPassphrase ? 'text' : 'password'}
                  className="input"
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  placeholder="Re-enter passphrase"
                  autoComplete="new-password"
                />
              </div>

              <div className="grid-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="setup-currency">
                    Primary currency
                  </label>
                  <select
                    id="setup-currency"
                    className="select"
                    value={defaultCurrency}
                    onChange={(e) => setDefaultCurrency(e.target.value)}
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="SGD">SGD (S$)</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="setup-client-id">
                    Google Client ID (optional)
                  </label>
                  <input
                    id="setup-client-id"
                    className="input"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.target.value)}
                    placeholder="Add later in Settings"
                  />
                </div>
              </div>

              <div className="notice-banner">
                <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2, color: 'var(--sage)' }} />
                <div>
                  Data is encrypted with AES-256-GCM before leaving your device. On Windows and iPad
                  web, reminders run in-app; guaranteed background alarms run on the Android app.
                </div>
              </div>

              {error && (
                <div className="notice-banner danger" role="alert">
                  <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Lock size={17} />
                {busy ? 'Creating encrypted vault…' : 'Create Vault'}
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <form onSubmit={handleRestoreFromDrive} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 style={{ fontSize: '0.95rem', fontWeight: 700 }}>Restore from Google Drive</h2>
                <div className="field-group">
                  <label className="field-label" htmlFor="drive-client-id">
                    Google OAuth Client ID
                  </label>
                  <input
                    id="drive-client-id"
                    className="input"
                    value={driveClientId}
                    onChange={(e) => setDriveClientId(e.target.value)}
                    placeholder="xxxx.apps.googleusercontent.com"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="drive-recovery">
                    Recovery Key
                  </label>
                  <input
                    id="drive-recovery"
                    className="input mono"
                    value={driveRecoveryKey}
                    onChange={(e) => setDriveRecoveryKey(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX-..."
                    autoCapitalize="characters"
                    autoCorrect="off"
                  />
                </div>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  <CloudDownload size={16} />
                  {busy ? 'Restoring…' : 'Sign in & restore from Drive'}
                </button>
              </form>

              <hr className="divider" />

              <form onSubmit={handleRestoreFileSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 style={{ fontSize: '0.95rem', fontWeight: 700 }}>Restore from encrypted backup file</h2>
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={15} />
                  {backupFileName || 'Choose .json backup file'}
                  <input type="file" accept=".json,application/json" hidden onChange={handleBackupFileSelect} />
                </label>
                <div className="pill-tabs">
                  <button
                    type="button"
                    className={`pill-tab ${restoreCredentialMode === 'recovery' ? 'active' : ''}`}
                    onClick={() => setRestoreCredentialMode('recovery')}
                  >
                    Recovery Key
                  </button>
                  <button
                    type="button"
                    className={`pill-tab ${restoreCredentialMode === 'passphrase' ? 'active' : ''}`}
                    onClick={() => setRestoreCredentialMode('passphrase')}
                  >
                    Passphrase
                  </button>
                </div>
                <input
                  type={restoreCredentialMode === 'passphrase' ? 'password' : 'text'}
                  className={`input ${restoreCredentialMode === 'recovery' ? 'mono' : ''}`}
                  value={restoreCredential}
                  onChange={(e) => setRestoreCredential(e.target.value)}
                  placeholder={
                    restoreCredentialMode === 'recovery'
                      ? 'Recovery key (XXXX-XXXX-...)'
                      : 'Vault passphrase'
                  }
                />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                  Restore from file
                </button>
              </form>

              {error && (
                <div className="notice-banner danger" role="alert">
                  <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    );
  }

  // Locked screen: Passphrase, Recovery Key, or Restore Backup
  return (
    <main className="vault-gate">
      <section className="vault-card" aria-labelledby="unlock-title">
        <div className="vault-brand">
          <div className="vault-mark">M</div>
          <div>
            <h1 id="unlock-title" className="serif-heading" style={{ fontSize: '1.5rem' }}>
              Unlock MAX
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
              Your records stay encrypted on this device until unlocked.
            </p>
          </div>
        </div>

        <div className="pill-tabs" style={{ width: '100%', marginBottom: 16 }}>
          <button
            type="button"
            className={`pill-tab ${gateMode === 'unlock-passphrase' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => {
              setGateMode('unlock-passphrase');
              setError(null);
            }}
          >
            Passphrase
          </button>
          <button
            type="button"
            className={`pill-tab ${gateMode === 'unlock-recovery' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => {
              setGateMode('unlock-recovery');
              setError(null);
            }}
          >
            Recovery Key
          </button>
          <button
            type="button"
            className={`pill-tab ${gateMode === 'restore' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => {
              setGateMode('restore');
              setError(null);
            }}
          >
            Restore
          </button>
        </div>

        {gateMode === 'unlock-passphrase' && (
          <form onSubmit={handleUnlockPassphrase} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <div className="field-group">
              <label className="field-label" htmlFor="unlock-passphrase">
                Passphrase
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="unlock-passphrase"
                  type={showPassphrase ? 'text' : 'password'}
                  className="input"
                  value={unlockInput}
                  onChange={(e) => setUnlockInput(e.target.value)}
                  placeholder="Enter passphrase"
                  autoComplete="current-password"
                  autoFocus
                  enterKeyHint="go"
                  style={{ paddingRight: 44 }}
                />
                <button
                  type="button"
                  className="btn-icon"
                  aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                  onClick={() => setShowPassphrase((v) => !v)}
                  style={{ position: 'absolute', right: 4, top: 3 }}
                >
                  {showPassphrase ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="notice-banner danger" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Lock size={17} />
              {busy ? 'Unlocking…' : 'Unlock Vault'}
            </button>
          </form>
        )}

        {gateMode === 'unlock-recovery' && (
          <form onSubmit={handleUnlockRecovery} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <div className="field-group">
              <label className="field-label" htmlFor="unlock-recovery-key">
                Recovery Key
              </label>
              <input
                id="unlock-recovery-key"
                className="input mono"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-..."
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>

            {error && (
              <div className="notice-banner danger" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={busy}>
              <KeyRound size={17} />
              {busy ? 'Verifying…' : 'Unlock with Recovery Key'}
            </button>
          </form>
        )}

        {gateMode === 'restore' && (
          <form onSubmit={handleRestoreFileSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Import an encrypted MAX backup file. Wrong passphrases are rejected without changing
              existing local data.
            </p>
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={15} />
              {backupFileName || 'Choose encrypted .json backup'}
              <input type="file" accept=".json,application/json" hidden onChange={handleBackupFileSelect} />
            </label>
            <div className="pill-tabs">
              <button
                type="button"
                className={`pill-tab ${restoreCredentialMode === 'recovery' ? 'active' : ''}`}
                onClick={() => setRestoreCredentialMode('recovery')}
              >
                Recovery Key
              </button>
              <button
                type="button"
                className={`pill-tab ${restoreCredentialMode === 'passphrase' ? 'active' : ''}`}
                onClick={() => setRestoreCredentialMode('passphrase')}
              >
                Passphrase
              </button>
            </div>
            <input
              type={restoreCredentialMode === 'passphrase' ? 'password' : 'text'}
              className={`input ${restoreCredentialMode === 'recovery' ? 'mono' : ''}`}
              value={restoreCredential}
              onChange={(e) => setRestoreCredential(e.target.value)}
              placeholder={
                restoreCredentialMode === 'recovery' ? 'Recovery key' : 'Backup passphrase'
              }
            />
            {error && (
              <div className="notice-banner danger" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Upload size={16} />
              {busy ? 'Restoring…' : 'Restore Backup'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
};
