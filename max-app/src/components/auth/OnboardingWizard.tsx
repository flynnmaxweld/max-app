import { useState } from 'react';
import { Bell, CheckCircle2, Cloud, Landmark, Layers, Sparkles, ArrowRight, ArrowLeft } from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { EnabledModules } from '../../types/domain';

export function OnboardingWizard() {
  const { settings, updateSettings, testNotification, connectGoogleDrive, pushToast } = useApp();
  const [step, setStep] = useState(0);
  const [clientId, setClientId] = useState(settings.googleClientId ?? '');
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [modules, setModules] = useState<EnabledModules>(
    settings.enabledModules ?? { plan: true, money: true, library: true, habits: true, goals: true }
  );
  const [remindersEnabled, setRemindersEnabled] = useState(settings.remindersEnabled ?? true);
  const [leadMinutes, setLeadMinutes] = useState(settings.defaultReminderMinutes ?? 15);

  const toggleModule = (key: keyof EnabledModules) => {
    setModules((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const finishOnboarding = async () => {
    await updateSettings({
      enabledModules: modules,
      remindersEnabled,
      defaultReminderMinutes: leadMinutes,
      googleClientId: clientId.trim(),
      onboardingCompleted: true,
    });
    pushToast('MAX is ready.', 'success');
  };

  const handleGoogleSignIn = async () => {
    if (!clientId.trim()) {
      pushToast('Enter your Google OAuth Client ID or continue without Google for now.', 'warning');
      return;
    }
    setConnectingGoogle(true);
    try {
      await updateSettings({ googleClientId: clientId.trim() });
      await connectGoogleDrive();
    } finally {
      setConnectingGoogle(false);
    }
  };

  return (
    <div className="vault-backdrop">
      <div className="vault-card" style={{ maxWidth: 560 }}>
        <div className="vault-brand" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="vault-mark">M</div>
            <div>
              <h1 style={{ fontSize: '1.35rem', margin: 0 }}>Welcome to MAX</h1>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Step {step + 1} of 6 · Tailor your workspace
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => void finishOnboarding()}
            style={{ fontSize: '0.82rem' }}
          >
            Skip tour
          </button>
        </div>

        {step === 0 && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Sparkles size={20} color="var(--terracotta)" />
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Calm, Private, Offline-First</h2>
            </div>
            <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              MAX keeps your tasks, calendar, money, notes, and journal in one encrypted vault on your device—and optionally synced to your own Google Drive.
            </p>
            <div className="callout-box">
              <strong>Core promise:</strong> capture anything in under 5 seconds, find it instantly, and never lose it.
            </div>
          </div>
        )}

        {step === 1 && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Layers size={20} color="var(--sage)" />
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Choose what to turn on</h2>
            </div>
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Keep MAX minimal. Turn off anything you don&apos;t need right now—you can change this anytime in Settings.
            </p>
            {(
              [
                ['plan', 'Plan (Tasks & Calendar)', 'Due dates, subtasks, Day/Week/Month calendar & .ics export'],
                ['money', 'Money (Fold-style Expense Tracker)', 'Accounts, 3-tap logging, budgets, SMS/UPI alert parser & CSV'],
                ['library', 'Library (Notes & Journal)', 'Rich Tiptap+Yjs notes, [[links]], backlinks & daily journal'],
                ['habits', 'Habits & Routines', 'Calm daily/weekly check-ins with zero guilt or streak pressure'],
                ['goals', 'Projects & Goals', 'Milestones, savings goals, and debt payoff tracking'],
              ] as const
            ).map(([key, label, desc]) => (
              <label
                key={key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle)',
                  cursor: 'pointer',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{label}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={modules[key]}
                  onChange={() => toggleModule(key)}
                  style={{ width: 18, height: 18, accentColor: 'var(--sage)' }}
                />
              </label>
            ))}
          </div>
        )}

        {step === 2 && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Bell size={20} color="var(--terracotta)" />
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Notifications & Reminders</h2>
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-subtle)',
              }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>Enable reminders</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Guaranteed alarms on Android APK; in-app alerts + missed list on Web.
                </div>
              </div>
              <input
                type="checkbox"
                checked={remindersEnabled}
                onChange={(e) => setRemindersEnabled(e.target.checked)}
                style={{ width: 18, height: 18, accentColor: 'var(--sage)' }}
              />
            </label>
            <label className="field">
              <span>Default reminder lead time (minutes before event)</span>
              <select value={leadMinutes} onChange={(e) => setLeadMinutes(Number(e.target.value))}>
                <option value={5}>5 minutes before</option>
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
                <option value={60}>1 hour before</option>
              </select>
            </label>
            <button type="button" className="btn-secondary" onClick={() => void testNotification()}>
              Test Notification Now
            </button>
          </div>
        )}

        {step === 3 && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Landmark size={20} color="var(--sage)" />
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Banking & Auto-Categorization</h2>
            </div>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.55 }}>
              Because MAX has zero backend servers, it never connects to third-party bank aggregators with your credentials.
            </p>
            <div className="callout-box">
              <strong>Fold-style Smart Capture included:</strong>
              <ul style={{ margin: '6px 0 0 18px', padding: 0, fontSize: '0.85rem' }}>
                <li>Paste any Bank / UPI SMS alert in <strong>Money</strong> to auto-extract amount, merchant, and category.</li>
                <li>Pre-loaded merchant rules (Swiggy, Zomato, Uber, Blinkit, Amazon, etc.)—fully customizable.</li>
                <li>Import bank CSV statements with duplicate detection.</li>
              </ul>
            </div>
          </div>
        )}

        {step === 4 && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <CheckCircle2 size={20} color="var(--sage)" />
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Quick Tour</h2>
            </div>
            <div style={{ display: 'grid', gap: 8, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              <div><strong>Quick Add (`N`):</strong> Capture a task, expense, note, or event from anywhere.</div>
              <div><strong>Command Palette (`Ctrl+K` / `Cmd+K`):</strong> Jump anywhere in seconds.</div>
              <div><strong>Search (`/`):</strong> Find anything across all modules in under 300ms.</div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Cloud size={20} color="var(--terracotta)" />
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Sign in with Google (Optional)</h2>
            </div>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.55 }}>
              Sign in with Google to back up and sync your encrypted data across your phone and web browser using your own Google Drive.
            </p>
            {settings.googleUserEmail ? (
              <div className="callout-box">
                Connected as <strong>{settings.googleUserEmail}</strong>
              </div>
            ) : (
              <>
                <label className="field">
                  <span>Google OAuth Client ID (optional — can also add later in Settings)</span>
                  <input
                    type="text"
                    className="input"
                    placeholder="1234567890-abc...apps.googleusercontent.com"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={connectingGoogle}
                  onClick={() => void handleGoogleSignIn()}
                >
                  <Cloud size={16} /> {connectingGoogle ? 'Connecting…' : 'Sign in with Google'}
                </button>
              </>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12 }}>
          <button
            type="button"
            className="btn-secondary"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <ArrowLeft size={16} /> Back
          </button>
          {step < 5 ? (
            <button type="button" className="btn-primary" onClick={() => setStep((s) => s + 1)}>
              Next <ArrowRight size={16} />
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => void finishOnboarding()}>
              {settings.googleUserEmail ? 'Open MAX' : 'Continue & Open MAX'} <CheckCircle2 size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
