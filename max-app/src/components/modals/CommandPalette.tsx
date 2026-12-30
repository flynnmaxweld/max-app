import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckSquare,
  FileBarChart2,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { AnyMaxRecord } from '../../types/domain';

interface PaletteItem {
  id: string;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  run: () => void;
}

function getRecordLabel(record: AnyMaxRecord): string {
  switch (record.kind) {
    case 'task':
    case 'event':
    case 'note':
    case 'project':
    case 'habit':
    case 'goal':
      return record.title || '(Untitled)';
    case 'account':
      return record.name;
    case 'transaction':
      return `${record.category}: ${record.merchantOrNote || record.txType}`;
    case 'budget':
      return `Budget ${record.category} (${record.month})`;
    case 'journal':
      return `Journal — ${record.date}`;
    case 'attachment':
      return record.fileName;
  }
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveTab,
    openQuickAdd,
    setSettingsOpen,
    setReviewReportOpen,
    syncNow,
    lockVault,
    settings,
    updateSettings,
    searchRecords,
    navigateToRecord,
  } = useApp();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [commandPaletteOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const closeAnd = (fn: () => void) => () => {
      setCommandPaletteOpen(false);
      fn();
    };

    const actions: PaletteItem[] = [
      {
        id: 'qa-task',
        label: 'New Task',
        subtitle: 'Quick capture · Shortcut N',
        icon: <Plus size={16} />,
        run: closeAnd(() => openQuickAdd('task')),
      },
      {
        id: 'qa-tx',
        label: 'Log Expense or Income',
        subtitle: 'Money · 3-tap capture',
        icon: <Wallet size={16} />,
        run: closeAnd(() => openQuickAdd('transaction')),
      },
      {
        id: 'qa-note',
        label: 'New Quick Note',
        subtitle: 'Library',
        icon: <BookOpen size={16} />,
        run: closeAnd(() => openQuickAdd('note')),
      },
      {
        id: 'qa-event',
        label: 'New Calendar Event',
        subtitle: 'Plan · Calendar',
        icon: <Calendar size={16} />,
        run: closeAnd(() => openQuickAdd('event')),
      },
      {
        id: 'nav-today',
        label: 'Go to Today',
        subtitle: 'Tasks, bills, habits, journal prompt',
        icon: <Sun size={16} />,
        run: closeAnd(() => setActiveTab('today')),
      },
      {
        id: 'nav-plan',
        label: 'Go to Plan',
        subtitle: 'Tasks, calendar, projects, habits, goals',
        icon: <CheckSquare size={16} />,
        run: closeAnd(() => setActiveTab('plan')),
      },
      {
        id: 'nav-money',
        label: 'Go to Money',
        subtitle: 'Accounts, transactions, budgets, CSV',
        icon: <Wallet size={16} />,
        run: closeAnd(() => setActiveTab('money')),
      },
      {
        id: 'nav-library',
        label: 'Go to Library',
        subtitle: 'Notes, nested pages, journal, attachments',
        icon: <BookOpen size={16} />,
        run: closeAnd(() => setActiveTab('library')),
      },
      {
        id: 'nav-search',
        label: 'Go to Search',
        subtitle: 'Shortcut /',
        icon: <Search size={16} />,
        run: closeAnd(() => setActiveTab('search')),
      },
      {
        id: 'act-sync',
        label: 'Sync Now',
        subtitle: 'Encrypt & sync changes with Google Drive',
        icon: <RefreshCw size={16} />,
        run: closeAnd(() => {
          void syncNow();
        }),
      },
      {
        id: 'act-report',
        label: 'Weekly & Monthly Review Report',
        subtitle: 'View summary or print PDF',
        icon: <FileBarChart2 size={16} />,
        run: closeAnd(() => setReviewReportOpen(true)),
      },
      {
        id: 'act-theme',
        label: `Switch Theme (Current: ${settings.theme})`,
        subtitle: 'Cycle System / Light / Dark',
        icon: settings.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />,
        run: closeAnd(() => {
          const next =
            settings.theme === 'system'
              ? 'light'
              : settings.theme === 'light'
                ? 'dark'
                : 'system';
          void updateSettings({ theme: next });
        }),
      },
      {
        id: 'act-settings',
        label: 'Open Settings',
        subtitle: 'Security, backups, Drive sync, widgets',
        icon: <Settings size={16} />,
        run: closeAnd(() => setSettingsOpen(true)),
      },
      {
        id: 'act-lock',
        label: 'Lock Vault',
        subtitle: 'Wipe decrypted memory and require passphrase',
        icon: <Lock size={16} />,
        run: closeAnd(() => lockVault()),
      },
    ];

    const trimmed = query.trim().toLowerCase();
    const filteredActions = trimmed
      ? actions.filter(
          (a) =>
            a.label.toLowerCase().includes(trimmed) ||
            a.subtitle.toLowerCase().includes(trimmed)
        )
      : actions;

    const recordMatches: PaletteItem[] = trimmed
      ? searchRecords(trimmed)
          .slice(0, 8)
          .map((record) => ({
            id: `rec-${record.id}`,
            label: getRecordLabel(record),
            subtitle: `${record.kind}${record.tags.length ? ` · #${record.tags.join(' #')}` : ''}`,
            icon: <Search size={15} />,
            run: closeAnd(() => navigateToRecord(record)),
          }))
      : [];

    return [...filteredActions, ...recordMatches];
  }, [
    query,
    setCommandPaletteOpen,
    openQuickAdd,
    setActiveTab,
    syncNow,
    setReviewReportOpen,
    settings.theme,
    updateSettings,
    setSettingsOpen,
    lockVault,
    searchRecords,
    navigateToRecord,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setCommandPaletteOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        items.length ? (prev - 1 + items.length) % items.length : 0
      );
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].run();
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
    >
      <div className="modal-dialog" style={{ maxWidth: 540 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid var(--border-subtle)' }}>
          <Search size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            className="input"
            style={{ border: 'none', boxShadow: 'none', padding: '4px 0', background: 'transparent' }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Jump to a screen, run an action, or search records…"
            autoFocus
            enterKeyHint="search"
          />
          <button
            type="button"
            className="btn-icon"
            aria-label="Close command palette"
            onClick={() => setCommandPaletteOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: 8, maxHeight: 380, gap: 3 }}>
          {items.length === 0 ? (
            <div className="empty-state" style={{ border: 'none' }}>
              No matching actions or records.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="dropdown-item"
                style={{
                  background: idx === selectedIndex ? 'var(--bg-hover)' : 'transparent',
                  justifyContent: 'space-between',
                }}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={item.run}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span style={{ color: 'var(--text-secondary)', display: 'inline-flex' }}>
                    {item.icon}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.label}
                  </span>
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                  {item.subtitle}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
