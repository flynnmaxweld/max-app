import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckSquare,
  Command,
  FileBarChart2,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  User,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { NavTab, ThemeMode } from '../../types/domain';

interface AppShellProps {
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: LucideIcon;
  color: string;
}> = [
  { id: 'today', label: 'Home', icon: Sun, color: '#0A84FF' },
  { id: 'plan', label: 'Plan & Tasks', icon: CheckSquare, color: '#30D158' },
  { id: 'money', label: 'Money', icon: Wallet, color: '#FFD60A' },
  { id: 'library', label: 'Notes & Docs', icon: BookOpen, color: '#BF5AF2' },
  { id: 'search', label: 'Search', icon: Search, color: '#FF9F0A' },
];

const TAB_TITLES: Record<NavTab, string> = {
  today: 'Home',
  plan: 'Plan & Tasks',
  money: 'Money',
  library: 'Notes & Docs',
  search: 'Search',
};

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
    lockVault,
    settings,
    updateSettings,
    toasts,
    dismissToast,
    needUpdate,
    updateApp,
  } = useApp();

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

  const cycleTheme = () => {
    const order: ThemeMode[] = ['system', 'light', 'dark'];
    const idx = order.indexOf(settings.theme);
    const next = order[(idx + 1) % order.length];
    void updateSettings({ theme: next });
  };

  const syncDotClass =
    syncStatus === 'Synced'
      ? 'synced'
      : syncStatus === 'Syncing'
        ? 'syncing'
        : syncStatus === 'Reconnect'
          ? 'reconnect'
          : '';

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="sidebar no-print" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <div className="sidebar-logo">
            <div className="vault-mark" style={{ width: 30, height: 30, fontSize: '1rem', borderRadius: 8 }}>
              M
            </div>
            <span>MAX</span>
          </div>
          <button
            type="button"
            className="btn-icon"
            title="Command palette (Ctrl/Cmd+K)"
            aria-label="Open command palette"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Command size={16} />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-accent"
          style={{ width: '100%', justifyContent: 'space-between' }}
          onClick={() => openQuickAdd()}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Plus size={17} />
            Quick Add
          </span>
          <span
            style={{
              fontSize: '0.75rem',
              opacity: 0.85,
              padding: '1px 6px',
              borderRadius: 4,
              background: 'rgba(255,255,255,0.18)',
            }}
          >
            N
          </span>
        </button>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ id, label, icon: Icon, color }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${activeTab === id ? 'active' : ''}`}
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
            >
              <span
                className="apple-nav-badge"
                style={{
                  background: activeTab === id ? color : `${color}22`,
                  color: activeTab === id ? '#FFFFFF' : color,
                }}
              >
                <Icon size={15} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {conflicts.length > 0 && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            style={{ justifyContent: 'flex-start' }}
            onClick={() => setConflictModalOpen(true)}
          >
            <AlertTriangle size={15} />
            {conflicts.length} sync conflict{conflicts.length > 1 ? 's' : ''}
          </button>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
          <button type="button" className="nav-item" onClick={() => setReviewReportOpen(true)}>
            <FileBarChart2 size={17} />
            <span>Insights</span>
          </button>
          <button type="button" className="nav-item" onClick={() => setSettingsOpen(true)}>
            <Settings size={17} />
            <span>Settings</span>
          </button>
          <button type="button" className="nav-item" onClick={cycleTheme}>
            {settings.theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
            <span style={{ textTransform: 'capitalize' }}>Theme: {settings.theme}</span>
          </button>
          <button type="button" className="nav-item" onClick={lockVault}>
            <Lock size={17} />
            <span>Lock Vault</span>
          </button>
          <div style={{ padding: '8px 10px 2px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <span>MAX OS</span>
            <span>v{__APP_VERSION__}</span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="shell-main">
        {needUpdate && (
          <div className="apple-update-banner no-print" role="status">
            <span>A new version of MAX is ready to install.</span>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => updateApp()}
            >
              Update &amp; Reload
            </button>
          </div>
        )}
        <header className="topbar no-print">
          <div className="topbar-left">
            <h1 className="topbar-title">{TAB_TITLES[activeTab]}</h1>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm desktop-only"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open command palette"
            >
              <Search size={14} />
              <span>Jump</span>
              <kbd style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>⌘K</kbd>
            </button>

            {conflicts.length > 0 && (
              <button
                type="button"
                className="badge badge-terracotta"
                onClick={() => setConflictModalOpen(true)}
                title="Review unresolved sync conflicts"
              >
                <AlertTriangle size={13} />
                {conflicts.length}
              </button>
            )}

            <button
              type="button"
              className="sync-pill"
              onClick={handleSyncPillClick}
              title={
                syncStatus === 'Reconnect'
                  ? 'Reconnect Google Drive to sync'
                  : 'Click to sync now'
              }
            >
              <span className={`sync-dot ${syncDotClass}`} aria-hidden="true" />
              <span>{syncStatus}</span>
              <RefreshCw size={12} style={{ opacity: 0.7 }} />
            </button>

            <div className="menu-anchor" ref={menuRef}>
              <button
                type="button"
                className="btn-icon"
                aria-label="Profile and settings menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((v) => !v)}
                style={{
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                }}
              >
                <User size={17} />
              </button>

              {profileMenuOpen && (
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
                  {needUpdate && (
                    <button
                      type="button"
                      className="dropdown-item"
                      role="menuitem"
                      onClick={() => updateApp()}
                      style={{ background: 'var(--terracotta-soft)', color: 'var(--terracotta)' }}
                    >
                      <RefreshCw size={15} className="syncing" />
                      <strong>Update Available!</strong>
                    </button>
                  )}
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
                    <FileBarChart2 size={15} />
                    <span>Weekly & Monthly Report</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      cycleTheme();
                    }}
                  >
                    {settings.theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
                    <span style={{ textTransform: 'capitalize' }}>Theme: {settings.theme}</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      lockVault();
                    }}
                  >
                    <Lock size={15} />
                    <span>Lock Vault</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="main-scroll">
          <div className="page-container">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (Apple 5-slot bar with centered +) */}
      <nav className="mobile-nav no-print" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'today' ? 'active' : ''}`}
          aria-current={activeTab === 'today' ? 'page' : undefined}
          onClick={() => setActiveTab('today')}
        >
          <Sun size={20} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'plan' ? 'active' : ''}`}
          aria-current={activeTab === 'plan' ? 'page' : undefined}
          onClick={() => setActiveTab('plan')}
        >
          <CheckSquare size={20} />
          <span>Plan</span>
        </button>

        <button
          type="button"
          className="mobile-nav-add"
          aria-label="Quick Add"
          onClick={() => openQuickAdd()}
        >
          <Plus size={22} />
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'money' ? 'active' : ''}`}
          aria-current={activeTab === 'money' ? 'page' : undefined}
          onClick={() => setActiveTab('money')}
        >
          <Wallet size={20} />
          <span>Money</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'library' ? 'active' : ''}`}
          aria-current={activeTab === 'library' ? 'page' : undefined}
          onClick={() => setActiveTab('library')}
        >
          <BookOpen size={20} />
          <span>Notes</span>
        </button>
      </nav>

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
    </div>
  );
};
