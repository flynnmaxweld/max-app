import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckSquare,
  FileText,
  FolderKanban,
  Landmark,
  Paperclip,
  Repeat,
  Search as SearchIcon,
  Tag,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { AnyMaxRecord, RecordKind } from '../../types/domain';

const KIND_FILTERS: Array<{ id: RecordKind | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'task', label: 'Tasks' },
  { id: 'event', label: 'Events' },
  { id: 'note', label: 'Notes' },
  { id: 'journal', label: 'Journal' },
  { id: 'transaction', label: 'Money' },
  { id: 'account', label: 'Accounts' },
  { id: 'budget', label: 'Budgets' },
  { id: 'project', label: 'Projects' },
  { id: 'habit', label: 'Habits' },
  { id: 'goal', label: 'Goals' },
  { id: 'attachment', label: 'Files' },
];

function kindIcon(kind: RecordKind): React.ReactNode {
  switch (kind) {
    case 'task':
      return <CheckSquare size={16} />;
    case 'event':
      return <Calendar size={16} />;
    case 'note':
      return <FileText size={16} />;
    case 'journal':
      return <BookOpen size={16} />;
    case 'transaction':
    case 'budget':
      return <Wallet size={16} />;
    case 'account':
      return <Landmark size={16} />;
    case 'project':
      return <FolderKanban size={16} />;
    case 'habit':
      return <Repeat size={16} />;
    case 'goal':
      return <Target size={16} />;
    case 'attachment':
      return <Paperclip size={16} />;
  }
}

function formatRecordSummary(rec: AnyMaxRecord): { title: string; subtitle: string } {
  switch (rec.kind) {
    case 'task':
      return {
        title: rec.title || 'Untitled task',
        subtitle: [rec.done ? 'Completed' : 'Open', rec.dueDate ? `Due ${rec.dueDate}` : null, rec.notes]
          .filter(Boolean)
          .join(' · '),
      };
    case 'event':
      return {
        title: rec.title || 'Untitled event',
        subtitle: [rec.startInstant.slice(0, 10), rec.location, rec.notes].filter(Boolean).join(' · '),
      };
    case 'account':
      return {
        title: rec.name,
        subtitle: `${rec.type} · ${rec.currency}`,
      };
    case 'transaction':
      return {
        title: rec.merchantOrNote || rec.category,
        subtitle: `${rec.date} · ${rec.txType} · ${rec.category} · ${(rec.amountMinor / 100).toFixed(2)}`,
      };
    case 'budget':
      return {
        title: `${rec.category} (${rec.month})`,
        subtitle: `Limit ${(rec.limitMinor / 100).toFixed(2)} ${rec.currency}`,
      };
    case 'note':
      return {
        title: rec.title || 'Untitled note',
        subtitle: rec.contentText.slice(0, 120) || 'Empty page',
      };
    case 'journal':
      return {
        title: `Journal · ${rec.date}`,
        subtitle: [rec.mood ? `Mood: ${rec.mood}` : null, rec.contentText.slice(0, 110)]
          .filter(Boolean)
          .join(' · '),
      };
    case 'project':
      return {
        title: rec.title || 'Untitled project',
        subtitle: `${rec.status} · ${rec.milestones.length} milestone(s)`,
      };
    case 'habit':
      return {
        title: rec.title || 'Untitled habit',
        subtitle: `${rec.cadence} · ${rec.routineTime}`,
      };
    case 'goal':
      return {
        title: rec.title || 'Untitled goal',
        subtitle: `${rec.category} goal${rec.targetDate ? ` · Target ${rec.targetDate}` : ''}`,
      };
    case 'attachment':
      return {
        title: rec.fileName,
        subtitle: `${rec.mimeType} · ${Math.max(1, Math.round(rec.sizeBytes / 1024))} KB`,
      };
  }
}

export const SearchView: React.FC = () => {
  const { records, searchRecords, searchFocusTick, navigateToRecord } = useApp();

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<RecordKind | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [searchFocusTick]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of records) {
      for (const t of rec.tags) {
        const clean = t.trim().toLowerCase();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 24);
  }, [records]);

  const { results, elapsedMs } = useMemo(() => {
    const t0 = performance.now();
    const hits = searchRecords(query, {
      kind: kindFilter === 'all' ? undefined : kindFilter,
      tag: tagFilter || undefined,
    });
    const t1 = performance.now();
    return {
      results: hits,
      elapsedMs: Math.max(0.1, t1 - t0),
    };
  }, [query, kindFilter, tagFilter, searchRecords]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, kindFilter, tagFilter]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[selectedIndex] ?? results[0];
      if (target) navigateToRecord(target);
    }
  };

  return (
    <div className="ref-page-container">
      <header className="arch-page-header">
        <div className="arch-page-header-left">
          <span className="arch-eyebrow">MAX · SEARCH</span>
          <h1 className="arch-page-title">Search</h1>
        </div>
      </header>
      <section className="card" aria-label="Search everything">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SearchIcon size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="search"
            className="input"
            aria-label="Search everything in MAX"
            placeholder="Search tasks, notes, journal, transactions, events, files… (Press / anytime)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          {(query || kindFilter !== 'all' || tagFilter) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setQuery('');
                setKindFilter('all');
                setTagFilter('');
              }}
            >
              <X size={14} />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Kind Filter Pills */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }} role="group" aria-label="Filter by record type">
          {KIND_FILTERS.map((kf) => (
            <button
              key={kf.id}
              type="button"
              className={`chip ${kindFilter === kf.id ? 'active' : ''}`}
              onClick={() => setKindFilter(kf.id)}
            >
              {kf.label}
            </button>
          ))}
        </div>

        {/* Tag Filter Pills */}
        {allTags.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 10 }} role="group" aria-label="Filter by tag">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              <Tag size={13} />
              Tags:
            </span>
            {allTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                className={`chip ${tagFilter === tag ? 'active' : ''}`}
                onClick={() => setTagFilter((cur) => (cur === tag ? '' : tag))}
              >
                #{tag} ({count})
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="card" aria-label="Search results">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {results.length} {results.length === 1 ? 'result' : 'results'} across {records.length} unlocked records
          </span>
          <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {elapsedMs.toFixed(1)} ms · Enter to open
          </span>
        </div>

        {results.length === 0 ? (
          <div className="empty-state" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <span>Nothing matched your search.</span>
            {(query.trim() || kindFilter !== 'all') && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ minHeight: 40 }}
                onClick={() => {
                  setQuery('');
                  setKindFilter('all');
                }}
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <div className="row-list">
            {results.map((rec, idx) => {
              const { title, subtitle } = formatRecordSummary(rec);
              const isHighlighted = idx === selectedIndex;
              return (
                <button
                  key={rec.id}
                  type="button"
                  className="row-item"
                  style={{
                    textAlign: 'left',
                    width: '100%',
                    borderColor: isHighlighted ? 'var(--sage)' : undefined,
                    background: isHighlighted ? 'var(--sage-soft)' : undefined,
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => navigateToRecord(rec)}
                >
                  <div className="row-item-main">
                    <span style={{ color: 'var(--sage)', marginTop: 2 }}>{kindIcon(rec.kind)}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.95rem' }}>{title}</strong>
                        <span className="badge" style={{ textTransform: 'capitalize' }}>{rec.kind}</span>
                        {rec.tags.map((t) => (
                          <span key={t} className="badge badge-sage">#{t}</span>
                        ))}
                      </div>
                      {subtitle && (
                        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                          {subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                  <ArrowRight size={16} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 4 }} />
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
