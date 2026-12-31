import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  CheckSquare,
  Command,
  FileBarChart2,
  Menu,
  Mic,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  User,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { todayPlainDate } from '../../services/dates';
import { parseSmartCapture, type CaptureMode } from '../../services/smartCapture';
import type { NavTab } from '../../types/domain';
import type { QuickAddKind } from '../../state/appTypes';

interface AppShellProps {
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: LucideIcon;
}> = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'plan', label: 'Tasks', icon: CheckSquare },
  { id: 'money', label: 'Money', icon: Wallet },
  { id: 'library', label: 'Journal', icon: BookOpen },
  { id: 'search', label: 'Search', icon: Search },
];

const MOBILE_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: LucideIcon;
}> = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'plan', label: 'Tasks', icon: CheckSquare },
  { id: 'money', label: 'Money', icon: Wallet },
  { id: 'library', label: 'Journal', icon: BookOpen },
];

const TAB_PLACEHOLDERS: Record<NavTab, string> = {
  today: 'Add anything…',
  plan: 'Add a task…',
  money: 'Try "250 lunch"',
  library: 'Write a journal line…',
  search: 'Add a task…',
};

const TAB_QUICK_ADD_KIND: Record<NavTab, QuickAddKind> = {
  today: 'task',
  plan: 'task',
  money: 'transaction',
  library: 'journal',
  search: 'note',
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const {
    activeTab,
    setActiveTab,
    openQuickAdd,
    setCommandPaletteOpen,
    setSettingsOpen,
    setConflictModalOpen,
    setReviewReportOpen,
    syncStatus,
    syncNow,
    connectGoogleDrive,
    conflicts,
    settings,
    accounts,
    createRecord,
    deleteRecord,
    pushToast,
    toasts,
    dismissToast,
    needUpdate,
    updateApp,
  } = useApp();

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [composerValue, setComposerValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const [captureAccountId, setCaptureAccountId] = useState('');
  const [listening, setListening] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSyncPillClick = () => {
    if (syncStatus === 'Reconnect') {
      void connectGoogleDrive();
    } else {
      void syncNow();
    }
  };

  const syncDotClass =
    syncStatus === 'Synced'
      ? 'synced'
      : syncStatus === 'Syncing'
        ? 'syncing'
        : syncStatus === 'Reconnect'
          ? 'reconnect'
          : '';

  // Reset manual capture mode when input clears or tab changes
  useEffect(() => {
    setCaptureMode(null);
  }, [activeTab]);

  useEffect(() => {
    if (composerValue.trim() === '' && captureMode !== null) {
      setCaptureMode(null);
    }
  }, [composerValue, captureMode]);

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((a) => a.id === captureAccountId)) {
      setCaptureAccountId(accounts[0].id);
    }
  }, [accounts, captureAccountId]);

  const smartPreview = useMemo(
    () => parseSmartCapture(composerValue, activeTab, settings.defaultCurrency || 'INR', captureMode),
    [composerValue, activeTab, settings.defaultCurrency, captureMode],
  );

  const handleComposerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = composerValue.trim();
    if (!text) {
      openQuickAdd(TAB_QUICK_ADD_KIND[activeTab]);
      return;
    }
    if (submitting) return;

    setSubmitting(true);
    try {
      const today = todayPlainDate();
      const parsed = smartPreview;
      if (!parsed) {
        pushToast('Add an amount, like "250 coffee".', 'warning');
        return;
      }

      if (parsed.kind === 'transaction') {
        let targetAccountId = captureAccountId || accounts[0]?.id || '';
        if (!targetAccountId || !accounts.some((a) => a.id === targetAccountId)) {
          const created = await createRecord('account', {
            name: 'Cash',
            type: 'cash',
            currency: settings.defaultCurrency || 'INR',
            openingBalanceMinor: 0,
          });
          targetAccountId = created.id;
        }
        const savedTx = await createRecord('transaction', {
          txType: parsed.txType,
          amountMinor: parsed.amountMinor,
          category: parsed.category,
          accountId: targetAccountId,
          toAccountId: null,
          date: parsed.date,
          merchantOrNote: parsed.merchant,
          isRecurringBill: false,
          recurrence: 'none',
        });
        setComposerValue('');
        pushToast(`${parsed.badge} added.`, 'success', {
          label: 'Undo',
          onClick: () => {
            void deleteRecord(savedTx.id);
          },
        });
      } else if (parsed.kind === 'note') {
        await createRecord('note', {
          title: parsed.text.slice(0, 60),
          parentId: null,
          contentHtml: parsed.text
            .split('\n')
            .map((line) => `<p>${escapeHtml(line)}</p>`)
            .join(''),
          contentText: parsed.text,
          yjsUpdateB64: null,
          pinned: false,
        });
        setComposerValue('');
        pushToast('Note saved.', 'success');
      } else if (parsed.kind === 'journal') {
        await createRecord('journal', {
          date: today,
          prompt: '',
          mood: null,
          contentHtml: parsed.text
            .split('\n')
            .map((line) => `<p>${escapeHtml(line)}</p>`)
            .join(''),
          contentText: parsed.text,
          yjsUpdateB64: null,
        });
        setComposerValue('');
        pushToast('Journal entry saved.', 'success');
      } else {
        const savedTask = await createRecord('task', {
          title: parsed.title,
          notes: '',
          done: false,
          inbox: parsed.inbox,
          dueDate: parsed.dueDate,
          priority: parsed.priority,
          subtasks: [],
          recurrence: 'none',
          projectId: null,
          reminderTime: null,
        });
        setComposerValue('');
        pushToast(`${parsed.badge} added.`, 'success', {
          label: 'Undo',
          onClick: () => {
            void deleteRecord(savedTask.id);
          },
        });
      }
      setCaptureMode(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      inputRef.current?.focus();
      pushToast('Voice input is not supported on this device browser.', 'warning');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setComposerValue((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const renderProfileDropdown = () =>
    profileMenuOpen && (
      <div className="dropdown-menu" role="menu">
        <div style={{ padding: '6px 10px 8px', borderBottom: '1px solid var(--border-subtle)', marginBottom: 4 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {settings.googleUserEmail || 'Local encrypted vault'}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            {settings.lastSyncAt
              ? `Last synced ${new Date(settings.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Offline-first mode'}
          </div>
        </div>
        <button
          type="button"
          className="dropdown-item"
          role="menuitem"
          onClick={() => {
            setProfileMenuOpen(false);
            if (needUpdate) {
              updateApp();
            } else if ('serviceWorker' in navigator) {
              void navigator.serviceWorker.getRegistration().then((reg) => {
                if (reg) void reg.update();
              });
            } else {
              window.location.reload();
            }
          }}
          style={
            needUpdate
              ? { background: 'var(--bg-active)', color: 'var(--text-primary)', fontWeight: 600 }
              : undefined
          }
        >
          <RefreshCw size={15} />
          <span>{needUpdate ? 'Update & Reload' : `Check for Updates · v${__APP_VERSION__}`}</span>
        </button>
        <button
          type="button"
          className="dropdown-item"
          role="menuitem"
          onClick={() => {
            setProfileMenuOpen(false);
            setSettingsOpen(true);
          }}
        >
          <Settings size={15} />
          <span>Settings</span>
        </button>
        <button
          type="button"
          className="dropdown-item"
          role="menuitem"
          onClick={() => {
            setProfileMenuOpen(false);
            setReviewReportOpen(true);
          }}
        >
          <FileBarChart2 size={15} strokeWidth={1.5} />
          <span>Weekly &amp; Monthly Report</span>
        </button>
      </div>
    );

  return (
    <div className="app-shell ref-shell">
      {/* Desktop Sidebar (#0C0C0C) */}
      <aside className="sidebar ref-sidebar no-print" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <div className="sidebar-logo">
            <span className="serif-heading" style={{ fontSize: '1.5rem', fontWeight: 400, letterSpacing: '-0.01em' }}>
              MAX
            </span>
          </div>
          <button
            type="button"
            className="ref-circle-btn-sm"
            title="Search (Ctrl/Cmd+K)"
            aria-label="Open command palette"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Command size={15} />
          </button>
        </div>

        <nav className="sidebar-nav" style={{ marginTop: 12 }}>
          <div className="claude-drawer-label" style={{ marginBottom: 4 }}>Workspace</div>
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ref-nav-item ${activeTab === id ? 'active' : ''}`}
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={17} strokeWidth={1.5} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {conflicts.length > 0 && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            style={{ justifyContent: 'flex-start', borderRadius: 20 }}
            onClick={() => setConflictModalOpen(true)}
          >
            <AlertTriangle size={15} />
            {conflicts.length} sync conflict{conflicts.length > 1 ? 's' : ''}
          </button>
        )}

        <div className="ref-sidebar-footer">
          <div className="claude-drawer-label" style={{ marginBottom: 2 }}>System</div>
          <button type="button" className="nav-item ref-nav-item" onClick={() => setReviewReportOpen(true)}>
            <FileBarChart2 size={16} strokeWidth={1.5} />
            <span>Insights</span>
          </button>
          <button type="button" className="nav-item ref-nav-item" onClick={() => setSettingsOpen(true)}>
            <Settings size={16} strokeWidth={1.5} />
            <span>Settings</span>
          </button>
          <div className="ref-sidebar-meta">
            <span>{syncStatus}</span>
            <span>v{__APP_VERSION__}</span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="shell-main ref-main-col">
        {needUpdate && (
          <div className="apple-update-banner no-print" role="status">
            <span>A new version of MAX is ready to install.</span>
            <button type="button" className="btn btn-accent btn-sm" onClick={() => updateApp()}>
              Update &amp; Reload
            </button>
          </div>
        )}

        {/* Mobile Floating Header (matches reference Menu & Profile 44x44 circles) */}
        <header className="ref-mobile-header mobile-only-bar no-print">
          <button
            type="button"
            className="ref-circle-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Menu"
          >
            <Menu size={20} strokeWidth={1.5} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {syncStatus !== 'Synced' && syncStatus !== 'Saved on device' && (
              <button
                type="button"
                className="ref-circle-btn"
                onClick={handleSyncPillClick}
                title={`Sync status: ${syncStatus}`}
                aria-label={`Sync status: ${syncStatus}`}
              >
                <span className={`sync-dot ${syncDotClass}`} aria-hidden="true" />
              </button>
            )}

            {conflicts.length > 0 && (
              <button
                type="button"
                className="badge"
                onClick={() => setConflictModalOpen(true)}
                title="Review unresolved sync conflicts"
              >
                <AlertTriangle size={13} />
                {conflicts.length}
              </button>
            )}

            <div className="menu-anchor" ref={menuRef}>
              <button
                type="button"
                className="ref-circle-btn"
                aria-label="Profile"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((v) => !v)}
              >
                <User size={20} strokeWidth={1.5} />
              </button>
              {renderProfileDropdown()}
            </div>
          </div>
        </header>

        {/* Elevated Rounded Sheet (#161616) — houses page content, composer & mobile bottom nav */}
        <div className="ref-sheet">
          <main className="main-scroll ref-sheet-scroll">
            <div key={activeTab} className="page-container ref-page-container view-enter">{children}</div>
          </main>

          {/* Persistent Bottom Composer Bar (Smart Natural-Language Capture) */}
          <div className="ref-composer-wrap no-print">
            {composerValue.trim().length > 0 && (
              <div className="smart-preview-row">
                <span className="smart-preview-chip" aria-live="polite">
                  {smartPreview?.badge ?? 'Add an amount'}
                </span>
                {(['task', 'expense', 'income', 'note'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="capture-mode"
                    aria-pressed={captureMode === m}
                    onClick={() => setCaptureMode(captureMode === m ? null : m)}
                  >
                    {m[0].toUpperCase() + m.slice(1)}
                  </button>
                ))}
                {smartPreview?.kind === 'transaction' && accounts.length > 1 && (
                  <select
                    aria-label="Account for transaction"
                    className="capture-account-select"
                    value={captureAccountId}
                    onChange={(e) => setCaptureAccountId(e.target.value)}
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <form className="ref-composer" onSubmit={(e) => void handleComposerSubmit(e)}>
              <button
                type="button"
                className="ref-composer-circle"
                aria-label="Add"
                title="More options"
                onClick={() => openQuickAdd(TAB_QUICK_ADD_KIND[activeTab])}
              >
                <Plus size={20} strokeWidth={1.5} />
              </button>

              <input
                ref={inputRef}
                type="text"
                className="ref-composer-input"
                aria-label={TAB_PLACEHOLDERS[activeTab]}
                placeholder={TAB_PLACEHOLDERS[activeTab]}
                value={composerValue}
                onChange={(e) => setComposerValue(e.target.value)}
              />

              <button
                type="button"
                className={`ref-composer-circle ${listening ? 'listening' : ''}`}
                aria-label="Voice input"
                title="Voice input"
                onClick={handleVoiceInput}
              >
                <Mic size={18} strokeWidth={1.5} />
              </button>

              <button
                type="submit"
                className="ref-composer-send"
                aria-label="Save"
                disabled={submitting}
              >
                <ArrowUp size={18} strokeWidth={1.75} />
              </button>
            </form>
          </div>

          {/* Mobile 4-Icon Pill Bottom Navigation (matches reference nav) */}
          <nav className="ref-bottom-nav mobile-only-bar no-print" aria-label="Mobile navigation">
            {MOBILE_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`ref-bottom-nav-btn ${active ? 'active' : ''}`}
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(id)}
                >
                  <Icon size={21} strokeWidth={1.5} />
                  <span className="nav-label">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Slide-Over Drawer for Mobile */}
        {drawerOpen && (
          <div className="claude-drawer-backdrop no-print" onClick={() => setDrawerOpen(false)}>
            <aside
              className="claude-drawer"
              aria-label="Navigation menu"
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                <span className="serif-heading" style={{ fontSize: '1.75rem', fontWeight: 400 }}>
                  MAX
                </span>
                <button
                  type="button"
                  className="ref-circle-btn"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close menu"
                >
                  <X size={20} strokeWidth={1.8} />
                </button>
              </div>

              <div className="claude-drawer-label">Workspace</div>
              <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={`claude-drawer-item ${activeTab === id ? 'active' : ''}`}
                    onClick={() => {
                      setActiveTab(id);
                      setDrawerOpen(false);
                    }}
                  >
                    <Icon size={18} strokeWidth={1.8} style={{ opacity: 0.8 }} />
                    <span>{label}</span>
                  </button>
                ))}
              </nav>

              <div className="claude-drawer-label" style={{ marginTop: 22 }}>More</div>
              <button
                type="button"
                className="claude-drawer-item"
                onClick={() => {
                  setDrawerOpen(false);
                  setReviewReportOpen(true);
                }}
              >
                <FileBarChart2 size={18} strokeWidth={1.8} style={{ opacity: 0.8 }} />
                <span>Insights &amp; Reports</span>
              </button>
              <button
                type="button"
                className="claude-drawer-item"
                onClick={() => {
                  setDrawerOpen(false);
                  if (needUpdate) {
                    updateApp();
                  } else if ('serviceWorker' in navigator) {
                    void navigator.serviceWorker.getRegistration().then((reg) => {
                      if (reg) void reg.update();
                    });
                  }
                }}
              >
                <RefreshCw size={17} strokeWidth={1.5} style={{ opacity: 0.8 }} />
                <span>{needUpdate ? 'Update & Reload' : `Check Updates · v${__APP_VERSION__}`}</span>
              </button>

              <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 16 }}>
                <button
                  type="button"
                  className="ref-circle-btn"
                  aria-label="Settings"
                  onClick={() => {
                    setDrawerOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <Settings size={20} strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  className="ref-composer-send"
                  style={{ width: 44, height: 44 }}
                  aria-label="Quick Add"
                  onClick={() => {
                    setDrawerOpen(false);
                    openQuickAdd();
                  }}
                >
                  <Plus size={20} strokeWidth={1.8} />
                </button>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="toast-stack no-print" aria-live="polite" aria-atomic="true">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="toast-item"
              style={{
                borderColor:
                  toast.tone === 'danger'
                    ? 'var(--status-danger)'
                    : toast.tone === 'warning'
                      ? 'var(--status-warning)'
                      : toast.tone === 'success'
                        ? 'var(--sage)'
                        : undefined,
              }}
            >
              <span>{toast.message}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {toast.action && (
                  <button
                    type="button"
                    className="toast-undo-btn"
                    onClick={() => {
                      toast.action?.onClick();
                      dismissToast(toast.id);
                    }}
                  >
                    {toast.action.label}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  style={{ padding: '2px 6px', minHeight: 26 }}
                  onClick={() => dismissToast(toast.id)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
