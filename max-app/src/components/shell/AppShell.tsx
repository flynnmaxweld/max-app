import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  CheckSquare,
  ChevronRight,
  Command,
  FileBarChart2,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDragX, setDrawerDragX] = useState(0);
  const [composerValue, setComposerValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const [captureAccountId, setCaptureAccountId] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const edgeStartRef = useRef<{ x: number; y: number } | null>(null);
  const drawerStartRef = useRef<{ x: number; y: number } | null>(null);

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

  // Left-edge swipe right gesture to open the mobile drawer
  const handleShellPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawerOpen || e.pointerType === 'mouse') return;
    if (e.clientX <= 24) {
      edgeStartRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleShellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = edgeStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dx > 52 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      edgeStartRef.current = null;
      setDrawerOpen(true);
    }
  };

  const handleShellPointerEnd = () => {
    edgeStartRef.current = null;
  };

  // Swipe left on drawer to dismiss it
  const handleDrawerPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    drawerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleDrawerPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const start = drawerStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    if (dx < 0) setDrawerDragX(Math.max(-220, dx));
  };

  const handleDrawerPointerUp = () => {
    drawerStartRef.current = null;
    if (drawerDragX < -72) {
      setDrawerOpen(false);
    }
    setDrawerDragX(0);
  };

  const syncDotClass =
    syncStatus === 'Synced'
      ? 'synced'
      : syncStatus === 'Syncing'
        ? 'syncing'
        : syncStatus === 'Reconnect'
          ? 'reconnect'
          : '';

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

  return (
    <div
      className="app-shell ref-shell"
      onPointerDown={handleShellPointerDown}
      onPointerMove={handleShellPointerMove}
      onPointerUp={handleShellPointerEnd}
      onPointerCancel={handleShellPointerEnd}
    >
      {/* Desktop Sidebar */}
      <aside className="sidebar ref-sidebar no-print" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <span className="serif-heading" style={{ fontSize: '1.5rem', fontWeight: 400, letterSpacing: '-0.01em' }}>
            MAX
          </span>
          <button
            type="button"
            className="ref-circle-btn-sm"
            title="Search (Ctrl/Cmd+K)"
            aria-label="Open command palette"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Command size={15} strokeWidth={1.5} />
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
            style={{ justifyContent: 'flex-start', borderRadius: 14 }}
            onClick={() => setConflictModalOpen(true)}
          >
            <AlertTriangle size={15} strokeWidth={1.5} />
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
            <span>A new version of MAX is ready.</span>
            <button type="button" className="btn btn-accent btn-sm" onClick={() => updateApp()}>
              Update
            </button>
          </div>
        )}

        {/* Quiet Mobile Header — Hamburger menu only (Profile & Settings moved inside drawer) */}
        <header className="ref-mobile-header mobile-only-bar no-print">
          <button
            type="button"
            className="ref-circle-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} strokeWidth={1.5} />
          </button>

          {conflicts.length > 0 && (
            <button
              type="button"
              className="badge"
              onClick={() => setConflictModalOpen(true)}
              title="Review sync conflicts"
            >
              <AlertTriangle size={13} strokeWidth={1.5} />
              {conflicts.length}
            </button>
          )}
        </header>

        {/* Main Sheet */}
        <div className="ref-sheet">
          <main className="main-scroll ref-sheet-scroll">
            <div key={activeTab} className="page-container ref-page-container view-enter">{children}</div>
          </main>

          {/* Clean Smart Capture Bar (no mic icon) */}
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
                aria-label="More options"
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
                type="submit"
                className="ref-composer-send"
                aria-label="Save"
                disabled={submitting}
              >
                <ArrowUp size={18} strokeWidth={1.85} />
              </button>
            </form>
          </div>

          {/* Labelled 4-Tab Mobile Navigation */}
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

        {/* Redesigned Direction B Mobile Drawer */}
        {drawerOpen && (
          <div className="claude-drawer-backdrop no-print" onClick={() => setDrawerOpen(false)}>
            <aside
              className="arch-drawer"
              aria-label="Navigation menu"
              style={{
                transform: drawerDragX !== 0 ? `translateX(${drawerDragX}px)` : undefined,
                transition: drawerDragX !== 0 ? 'none' : undefined,
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={handleDrawerPointerDown}
              onPointerMove={handleDrawerPointerMove}
              onPointerUp={handleDrawerPointerUp}
              onPointerCancel={handleDrawerPointerUp}
            >
              <div className="arch-drawer-top">
                <div>
                  <span className="serif-heading" style={{ fontSize: '1.65rem', lineHeight: 1 }}>MAX</span>
                  <div className="arch-drawer-ver">v{__APP_VERSION__}</div>
                </div>
                <button
                  type="button"
                  className="ref-circle-btn"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close menu"
                >
                  <X size={18} strokeWidth={1.5} />
                </button>
              </div>

              <div className="arch-drawer-group-label">WORKSPACE</div>
              <nav className="arch-drawer-card" aria-label="Pages">
                {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`arch-drawer-row ${active ? 'active' : ''}`}
                      onClick={() => {
                        setActiveTab(id);
                        setDrawerOpen(false);
                      }}
                    >
                      <Icon size={18} strokeWidth={1.5} />
                      <span>{label}</span>
                      {active && <span className="arch-dot arch-drawer-active-dot" aria-hidden="true" />}
                    </button>
                  );
                })}
              </nav>

              <div className="arch-drawer-group-label">TOOLS</div>
              <div className="arch-drawer-card">
                <button
                  type="button"
                  className="arch-drawer-row"
                  onClick={() => {
                    setDrawerOpen(false);
                    setReviewReportOpen(true);
                  }}
                >
                  <FileBarChart2 size={18} strokeWidth={1.5} />
                  <span>Insights &amp; Reports</span>
                  <ChevronRight size={15} strokeWidth={1.5} className="arch-drawer-chev" />
                </button>
                <button
                  type="button"
                  className="arch-drawer-row"
                  onClick={() => {
                    setDrawerOpen(false);
                    if (needUpdate) {
                      updateApp();
                    } else if ('serviceWorker' in navigator) {
                      void navigator.serviceWorker.getRegistration().then((reg) => {
                        if (reg) void reg.update();
                      });
                    }
                    pushToast(needUpdate ? 'Updating…' : 'You are on the latest version.', 'default');
                  }}
                >
                  <RefreshCw size={18} strokeWidth={1.5} />
                  <span>{needUpdate ? 'Update & Reload' : 'Check for updates'}</span>
                </button>
              </div>

              {/* Profile & Settings card tucked cleanly at bottom of drawer */}
              <div className="arch-drawer-profile-card">
                <button
                  type="button"
                  className="arch-drawer-sync-row"
                  onClick={() => {
                    if (syncStatus === 'Reconnect') void connectGoogleDrive();
                    else void syncNow();
                  }}
                >
                  <span className={`sync-dot ${syncDotClass}`} aria-hidden="true" />
                  <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                    <div className="arch-drawer-email">
                      {settings.googleUserEmail || 'Local device'}
                    </div>
                    <div className="arch-drawer-sync-sub">{syncStatus}</div>
                  </div>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', minHeight: 44 }}
                  onClick={() => {
                    setDrawerOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <Settings size={16} strokeWidth={1.6} />
                  <span>Settings</span>
                </button>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Toast Notifications with 1-tap Undo */}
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
