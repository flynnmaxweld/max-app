import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckSquare,
  Command,
  FileBarChart2,
  Lock,
  Menu,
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
import type { NavTab } from '../../types/domain';

interface AppShellProps {
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: LucideIcon;
}> = [
  { id: 'today', label: 'Home', icon: Sun },
  { id: 'plan', label: 'Plan & Tasks', icon: CheckSquare },
  { id: 'money', label: 'Money', icon: Wallet },
  { id: 'library', label: 'Notes & Docs', icon: BookOpen },
  { id: 'search', label: 'Search', icon: Search },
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
    toasts,
    dismissToast,
    needUpdate,
    updateApp,
  } = useApp();

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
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
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${activeTab === id ? 'active' : ''}`}
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={17} />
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
            <button
              type="button"
              className="btn-icon claude-circle-btn mobile-only"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <h1 className="topbar-title desktop-only">{TAB_TITLES[activeTab]}</h1>
          </div>

          <div className="topbar-actions" style={{ gap: 8 }}>
            {syncStatus !== 'Synced' && syncStatus !== 'Saved on device' && (
              <button
                type="button"
                className="btn-icon claude-circle-btn"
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

            <div className="claude-pill-group">
              <button
                type="button"
                className="btn-icon"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="Search"
                title="Search (⌘K)"
                style={{ background: 'transparent', border: 'none', boxShadow: 'none', backdropFilter: 'none' }}
              >
                <Search size={18} />
              </button>

              <div className="menu-anchor" ref={menuRef}>
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Menu"
                  aria-expanded={profileMenuOpen}
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  style={{ background: 'transparent', border: 'none', boxShadow: 'none', backdropFilter: 'none' }}
                >
                  <User size={18} />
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
                          if (reg) {
                            void reg.update();
                          }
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
                    <span>
                      {needUpdate ? 'Update & Reload' : `Check for Updates · v${__APP_VERSION__}`}
                    </span>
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
                    <FileBarChart2 size={15} />
                    <span>Weekly & Monthly Report</span>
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
          </div>
        </header>

        {/* Claude-style Mobile Slide-Over Drawer */}
        {drawerOpen && (
          <div className="claude-drawer-backdrop no-print" onClick={() => setDrawerOpen(false)}>
            <aside
              className="claude-drawer"
              aria-label="Navigation menu"
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                <span className="serif-heading" style={{ fontSize: '1.75rem', fontWeight: 500 }}>
                  MAX
                </span>
                <button
                  type="button"
                  className="btn-icon claude-circle-btn"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close menu"
                >
                  <X size={18} />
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
                    <Icon size={17} style={{ opacity: 0.78 }} />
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
                <FileBarChart2 size={17} style={{ opacity: 0.78 }} />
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
                <RefreshCw size={17} style={{ opacity: 0.78 }} />
                <span>{needUpdate ? 'Update & Reload' : `Check Updates · v${__APP_VERSION__}`}</span>
              </button>
              <button
                type="button"
                className="claude-drawer-item"
                onClick={() => {
                  setDrawerOpen(false);
                  lockVault();
                }}
              >
                <Lock size={17} style={{ opacity: 0.78 }} />
                <span>Lock Vault</span>
              </button>

              <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 16 }}>
                <button
                  type="button"
                  className="btn-icon claude-circle-btn"
                  aria-label="Settings"
                  onClick={() => {
                    setDrawerOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <Settings size={18} />
                </button>
                <button
                  type="button"
                  className="claude-fab-light"
                  aria-label="Quick Add"
                  onClick={() => {
                    setDrawerOpen(false);
                    openQuickAdd();
                  }}
                >
                  <Plus size={19} />
                </button>
              </div>
            </aside>
          </div>
        )}

        <main className="main-scroll">
          <div className="page-container">{children}</div>
        </main>
      </div>

      {/* Claude-style Icon-Only Mobile Bottom Bar */}
      <nav className="mobile-nav claude-bottom-nav no-print" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'today' ? 'active' : ''}`}
          aria-current={activeTab === 'today' ? 'page' : undefined}
          aria-label="Home"
          onClick={() => setActiveTab('today')}
        >
          <Sun size={20} />
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'plan' ? 'active' : ''}`}
          aria-current={activeTab === 'plan' ? 'page' : undefined}
          aria-label="Plan & Tasks"
          onClick={() => setActiveTab('plan')}
        >
          <CheckSquare size={20} />
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'money' ? 'active' : ''}`}
          aria-current={activeTab === 'money' ? 'page' : undefined}
          aria-label="Money"
          onClick={() => setActiveTab('money')}
        >
          <Wallet size={20} />
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'library' ? 'active' : ''}`}
          aria-current={activeTab === 'library' ? 'page' : undefined}
          aria-label="Notes & Docs"
          onClick={() => setActiveTab('library')}
        >
          <BookOpen size={20} />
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
