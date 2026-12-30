import React from 'react';
import { AlertTriangle, Check, GitMerge, X } from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { AnyMaxRecord } from '../../types/domain';

function recordTitle(record: AnyMaxRecord): string {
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
      return record.merchantOrNote || record.category || 'Transaction';
    case 'budget':
      return `${record.category} (${record.month})`;
    case 'journal':
      return `Journal — ${record.date}`;
    case 'attachment':
      return record.fileName;
  }
}

function formatConflictValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value || '—';
  if (typeof value === 'number') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export const ConflictModal: React.FC = () => {
  const {
    conflictModalOpen,
    setConflictModalOpen,
    conflicts,
    resolveConflict,
    pushToast,
  } = useApp();

  if (!conflictModalOpen) return null;

  const handleResolve = async (
    recordId: string,
    opId: string,
    choice: 'local' | 'remote' | 'keep-both'
  ) => {
    await resolveConflict(recordId, opId, choice);
    pushToast('Conflict resolved.', 'success');
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setConflictModalOpen(false);
      }}
    >
      <div className="modal-dialog modal-lg">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={19} style={{ color: 'var(--terracotta)' }} />
            <h2 id="conflict-modal-title" className="serif-heading" style={{ fontSize: '1.25rem' }}>
              Sync Conflicts ({conflicts.length})
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            aria-label="Close conflicts"
            onClick={() => setConflictModalOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {conflicts.length === 0 ? (
            <div className="empty-state">
              <Check size={22} style={{ color: 'var(--sage)', marginBottom: 6 }} />
              <div>All records are in sync with no unresolved conflicts.</div>
            </div>
          ) : (
            conflicts.map((record) => (
              <div key={record.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <span className="badge badge-terracotta" style={{ textTransform: 'capitalize', marginRight: 8 }}>
                      {record.kind}
                    </span>
                    <strong>{recordTitle(record)}</strong>
                  </div>
                </div>

                {record.conflicts.map((c) => {
                  const canKeepBoth =
                    c.field !== 'deleted' &&
                    (typeof c.localValue === 'string' || typeof c.remoteValue === 'string');

                  return (
                    <div
                      key={c.opId}
                      className="card-subtle"
                      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                        <span>
                          Field: <strong style={{ color: 'var(--text-primary)' }}>{c.field}</strong>
                        </span>
                        <span>
                          From device <span className="mono">{c.remoteDevice.slice(0, 12)}</span> ·{' '}
                          {new Date(c.timestamp).toLocaleString()}
                        </span>
                      </div>

                      <div className="grid-2">
                        <div className="card" style={{ padding: 12 }}>
                          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--sage)', marginBottom: 4 }}>
                            THIS DEVICE (LOCAL)
                          </div>
                          <pre
                            style={{
                              margin: 0,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              fontFamily: 'inherit',
                              fontSize: '0.875rem',
                            }}
                          >
                            {formatConflictValue(c.localValue)}
                          </pre>
                        </div>
                        <div className="card" style={{ padding: 12 }}>
                          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--terracotta)', marginBottom: 4 }}>
                            OTHER DEVICE (REMOTE)
                          </div>
                          <pre
                            style={{
                              margin: 0,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              fontFamily: 'inherit',
                              fontSize: '0.875rem',
                            }}
                          >
                            {formatConflictValue(c.remoteValue)}
                          </pre>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleResolve(record.id, c.opId, 'local')}
                        >
                          Keep local
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleResolve(record.id, c.opId, 'remote')}
                        >
                          Use remote
                        </button>
                        {canKeepBoth && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleResolve(record.id, c.opId, 'keep-both')}
                          >
                            <GitMerge size={14} />
                            Keep both
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={() => setConflictModalOpen(false)}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
