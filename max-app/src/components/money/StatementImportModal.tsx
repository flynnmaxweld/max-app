import React, { useState } from 'react';
import { Check, FileUp, X } from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { formatMinorAmount } from '../../services/money';
import { parseUploadedStatementFile, type ParsedStatementRow } from '../../services/statementParser';

interface StatementImportModalProps {
  open: boolean;
  onClose: () => void;
}

export const StatementImportModal: React.FC<StatementImportModalProps> = ({ open, onClose }) => {
  const { accounts, settings, createRecord, pushToast } = useApp();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ParsedStatementRow[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [emptyPdfHint, setEmptyPdfHint] = useState(false);

  if (!open) return null;

  const activeAccount = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const currency = activeAccount?.currency || settings.defaultCurrency || 'INR';
  const selectedRows = rows.filter((r) => r.selected);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileName(file.name);
    setEmptyPdfHint(false);
    setParsing(true);
    try {
      const result = await parseUploadedStatementFile(file);
      setRows(result.rows);
      if (result.rows.length === 0) {
        if (result.isPdf) {
          setEmptyPdfHint(true);
        }
        pushToast('No transactions detected in that file.', 'warning');
      } else {
        pushToast(`Found ${result.rows.length} entries to review.`, 'success');
      }
    } catch {
      pushToast('Could not read that file locally.', 'danger');
    } finally {
      setParsing(false);
    }
  };

  const toggleRow = (id: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, selected: !r.selected } : r)));
  };

  const handleImport = async () => {
    if (selectedRows.length === 0) return;
    setImporting(true);
    try {
      let targetAccId = activeAccount?.id ?? '';
      if (!targetAccId) {
        const created = await createRecord('account', {
          name: 'Imported',
          type: 'bank',
          currency,
          openingBalanceMinor: 0,
        });
        targetAccId = created.id;
      }

      for (const row of selectedRows) {
        await createRecord('transaction', {
          txType: row.txType,
          amountMinor: row.amountMinor,
          category: row.category,
          accountId: targetAccId,
          toAccountId: null,
          date: row.date,
          merchantOrNote: row.merchant,
          isRecurringBill: false,
          recurrence: 'none',
        });
      }

      pushToast(`Imported ${selectedRows.length} record${selectedRows.length === 1 ? '' : 's'}.`, 'success');
      setRows([]);
      setFileName('');
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Import bank statement"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog modal-lg">
        <div className="modal-header">
          <div>
            <span className="arch-eyebrow">MAX · IMPORT</span>
            <h2 className="serif-heading" style={{ fontSize: '1.35rem', marginTop: 2 }}>
              Import file
            </h2>
          </div>
          <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Upload a <strong>CSV, TXT, or digital PDF</strong> statement. Everything is parsed privately on your device — nothing is uploaded anywhere.
          </p>

          <div className="grid-2">
            <label className="field-group">
              <span className="field-label">Statement file</span>
              <label className="settings-file-picker" style={{ minHeight: 44 }}>
                <FileUp size={16} strokeWidth={1.5} style={{ flexShrink: 0, color: 'var(--terracotta)' }} />
                <span className="settings-file-name">
                  {parsing ? 'Reading file…' : fileName || 'Choose PDF, CSV, or TXT…'}
                </span>
                <input
                  type="file"
                  accept=".pdf,.csv,.txt,application/pdf,text/csv,text/plain"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleFileChange(e)}
                />
              </label>
            </label>

            <label className="field-group">
              <span className="field-label">Save into account</span>
              <select
                className="select"
                style={{ minHeight: 44 }}
                value={activeAccount?.id ?? ''}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.length === 0 ? (
                  <option value="">Create &quot;Imported&quot; account</option>
                ) : (
                  accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>

          {emptyPdfHint && (
            <div className="notice-banner warning">
              <span>
                Scanned or encrypted PDFs can&apos;t be read directly offline. Export as CSV/TXT from your bank app for best accuracy.
              </span>
            </div>
          )}

          {rows.length > 0 && (
            <div className="arch-card" style={{ gap: 6, maxHeight: 280, overflowY: 'auto' }}>
              <div className="arch-card-head">
                <span className="arch-card-label">
                  PREVIEW ({selectedRows.length} / {rows.length} SELECTED)
                </span>
                <button
                  type="button"
                  className="arch-card-hint"
                  style={{ background: 'transparent', border: 'none' }}
                  onClick={() => {
                    const allSelected = selectedRows.length === rows.length;
                    setRows((prev) => prev.map((r) => ({ ...r, selected: !allSelected })));
                  }}
                >
                  {selectedRows.length === rows.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              {rows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="row-item"
                  style={{ width: '100%', textAlign: 'left', padding: '8px 0' }}
                  onClick={() => toggleRow(row.id)}
                >
                  <div className="row-item-main" style={{ alignItems: 'center' }}>
                    <span className={`arch-check ${row.selected ? 'checked' : ''}`} aria-hidden="true">
                      {row.selected && <Check size={12} strokeWidth={2.5} />}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 500, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.merchant}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }} className="tabular-nums">
                        {row.date} · {row.category}
                      </div>
                    </div>
                  </div>
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: '0.88rem',
                      fontWeight: 600,
                      color: row.txType === 'income' ? 'var(--status-success)' : 'var(--text-primary)',
                    }}
                  >
                    {row.txType === 'income' ? '+' : '-'}
                    {formatMinorAmount(row.amountMinor, currency)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={importing || selectedRows.length === 0}
            onClick={() => void handleImport()}
          >
            <Check size={15} strokeWidth={2} />
            <span>{importing ? 'Importing…' : `Import ${selectedRows.length}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
