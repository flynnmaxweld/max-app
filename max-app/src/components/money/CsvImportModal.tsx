import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { AccountRecord, TransactionRecord } from '../../types/domain';

export interface CsvImportRow {
  txType: 'expense' | 'income';
  amountMinor: number;
  accountId: string;
  category: string;
  merchantOrNote: string;
  date: string;
}

export interface CsvImportModalProps {
  open: boolean;
  accounts: AccountRecord[];
  existingTransactions: TransactionRecord[];
  defaultAccountId?: string;
  onClose: () => void;
  onImport: (rows: CsvImportRow[]) => Promise<void> | void;
}

type DateOrder = 'auto' | 'dmy' | 'mdy';
type SignMode = 'signed' | 'all-expense' | 'all-income' | 'type-col';

function parseCsvMatrix(raw: string): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

function normalizeDate(input: string, order: DateOrder): string | null {
  const s = input.trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const y = iso[1];
    const m = iso[2].padStart(2, '0');
    const d = iso[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // DD/MM/YYYY or MM/DD/YYYY or DD-MM-YYYY
  const slash = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    let year = Number(slash[3]);
    if (year < 100) year += 2000;

    let day = a;
    let month = b;
    if (order === 'mdy' || (order === 'auto' && b > 12 && a <= 12)) {
      month = a;
      day = b;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  return null;
}

function parseAmountToMinor(raw: string): { minor: number; isNegative: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isParenNegative = /^\(.*\)$/.test(trimmed);
  const hasMinus = trimmed.includes('-') || isParenNegative;
  const numericText = trimmed.replace(/[^0-9.]/g, '');
  if (!numericText) return null;
  const val = Number.parseFloat(numericText);
  if (!Number.isFinite(val) || val === 0) return null;
  return {
    minor: Math.round(val * 100),
    isNegative: hasMinus,
  };
}

function formatMinorPreview(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  accounts,
  existingTransactions,
  defaultAccountId,
  onClose,
  onImport,
}) => {
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.deleted),
    [accounts],
  );

  const [fileName, setFileName] = useState<string>('');
  const [matrix, setMatrix] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [accountId, setAccountId] = useState(
    defaultAccountId || activeAccounts[0]?.id || '',
  );
  const [dateCol, setDateCol] = useState(0);
  const [amountCol, setAmountCol] = useState(1);
  const [noteCol, setNoteCol] = useState(2);
  const [categoryCol, setCategoryCol] = useState(-1);
  const [typeCol, setTypeCol] = useState(-1);
  const [dateOrder, setDateOrder] = useState<DateOrder>('auto');
  const [signMode, setSignMode] = useState<SignMode>('signed');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedAccount = useMemo(
    () => activeAccounts.find((a) => a.id === accountId) || activeAccounts[0],
    [activeAccounts, accountId],
  );

  const headers = useMemo(() => {
    if (matrix.length === 0) return [];
    const first = matrix[0];
    return first.map((cell, idx) =>
      hasHeader && cell ? cell : `Column ${idx + 1}`,
    );
  }, [matrix, hasHeader]);

  const dataRows = useMemo(() => {
    if (matrix.length === 0) return [];
    return hasHeader ? matrix.slice(1) : matrix;
  }, [matrix, hasHeader]);

  const existingFingerprints = useMemo(() => {
    const set = new Set<string>();
    for (const tx of existingTransactions) {
      if (tx.deleted) continue;
      const desc = tx.merchantOrNote.trim().toLowerCase();
      set.add(`${tx.accountId}|${tx.date}|${tx.amountMinor}|${desc}`);
      set.add(`${tx.accountId}|${tx.date}|${tx.amountMinor}`);
    }
    return set;
  }, [existingTransactions]);

  const parsedPreview = useMemo(() => {
    const effectiveAccId = selectedAccount?.id || accountId;
    const seenInFile = new Set<string>();
    return dataRows.map((cols, index) => {
      const rawDate = cols[dateCol] ?? '';
      const rawAmount = cols[amountCol] ?? '';
      const rawNote = noteCol >= 0 ? (cols[noteCol] ?? '') : '';
      const rawCategory = categoryCol >= 0 ? (cols[categoryCol] ?? '') : '';
      const rawType = typeCol >= 0 ? (cols[typeCol] ?? '').toLowerCase() : '';

      const date = normalizeDate(rawDate, dateOrder);
      const parsedAmt = parseAmountToMinor(rawAmount);

      let txType: 'expense' | 'income' = 'expense';
      if (signMode === 'all-income') {
        txType = 'income';
      } else if (signMode === 'all-expense') {
        txType = 'expense';
      } else if (signMode === 'type-col') {
        txType =
          rawType.includes('cr') ||
          rawType.includes('inc') ||
          rawType.includes('dep')
            ? 'income'
            : 'expense';
      } else if (parsedAmt) {
        txType = parsedAmt.isNegative ? 'expense' : 'income';
      }

      const valid = Boolean(date && parsedAmt && effectiveAccId);
      const noteClean = rawNote.trim() || 'Imported transaction';
      const categoryClean = rawCategory.trim() || (txType === 'income' ? 'Income' : 'General');

      const fpFull = date && parsedAmt
        ? `${effectiveAccId}|${date}|${parsedAmt.minor}|${noteClean.toLowerCase()}`
        : '';
      const fpBasic = date && parsedAmt
        ? `${effectiveAccId}|${date}|${parsedAmt.minor}`
        : '';

      const isDuplicate = Boolean(
        valid &&
          (existingFingerprints.has(fpFull) ||
            existingFingerprints.has(fpBasic) ||
            seenInFile.has(fpFull)),
      );
      if (fpFull) seenInFile.add(fpFull);

      return {
        rowIndex: index + 1,
        valid,
        isDuplicate,
        rawDate,
        rawAmount,
        tx: valid && date && parsedAmt
          ? ({
              txType,
              amountMinor: parsedAmt.minor,
              accountId: effectiveAccId,
              category: categoryClean,
              merchantOrNote: noteClean,
              date,
            } satisfies CsvImportRow)
          : null,
      };
    });
  }, [
    dataRows,
    dateCol,
    amountCol,
    noteCol,
    categoryCol,
    typeCol,
    dateOrder,
    signMode,
    selectedAccount,
    accountId,
    existingFingerprints,
  ]);

  const summary = useMemo(() => {
    let validCount = 0;
    let dupCount = 0;
    let invalidCount = 0;
    for (const item of parsedPreview) {
      if (!item.valid) invalidCount += 1;
      else if (item.isDuplicate) dupCount += 1;
      else validCount += 1;
    }
    return { validCount, dupCount, invalidCount };
  }, [parsedPreview]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseCsvMatrix(text);
      if (parsed.length === 0) {
        setError('That CSV file appears empty.');
        setMatrix([]);
        return;
      }
      setMatrix(parsed);

      // Auto-guess columns from first row headers
      const firstRow = parsed[0].map((h) => h.toLowerCase());
      const findCol = (patterns: string[]) =>
        firstRow.findIndex((h) => patterns.some((p) => h.includes(p)));

      const dIdx = findCol(['date', 'posted', 'time']);
      const aIdx = findCol(['amount', 'amt', 'value', 'debit', 'total']);
      const nIdx = findCol(['description', 'merchant', 'narration', 'memo', 'note', 'payee']);
      const cIdx = findCol(['category', 'group']);
      const tIdx = findCol(['type', 'dr/cr', 'cr/dr']);

      setDateCol(dIdx >= 0 ? dIdx : 0);
      setAmountCol(aIdx >= 0 ? aIdx : Math.min(1, firstRow.length - 1));
      setNoteCol(nIdx >= 0 ? nIdx : Math.min(2, firstRow.length - 1));
      setCategoryCol(cIdx);
      setTypeCol(tIdx);
      if (tIdx >= 0) setSignMode('type-col');
    } catch {
      setError('Could not read the selected CSV file.');
    }
  };

  const handleCommit = async () => {
    const toImport = parsedPreview
      .filter((row) => row.valid && row.tx && (!skipDuplicates || !row.isDuplicate))
      .map((row) => row.tx as CsvImportRow);

    if (toImport.length === 0) {
      setError('No new valid rows to import.');
      return;
    }

    setImporting(true);
    setError(null);
    try {
      await onImport(toImport);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const importReadyCount = skipDuplicates
    ? summary.validCount
    : summary.validCount + summary.dupCount;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
    >
      <div className="modal-dialog modal-lg">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <FileSpreadsheet size={20} style={{ color: 'var(--sage)' }} />
            <h2 id="csv-import-title" className="serif-heading" style={{ fontSize: '1.2rem' }}>
              Import Transactions from CSV
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close CSV import"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {activeAccounts.length === 0 ? (
            <div className="notice-banner warning">
              <AlertTriangle size={18} />
              <span>Create an account in Money first before importing transactions.</span>
            </div>
          ) : (
            <>
              <div className="grid-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="csv-file-input">
                    CSV file
                  </label>
                  <label
                    htmlFor="csv-file-input"
                    className="btn btn-secondary"
                    style={{ justifyContent: 'flex-start', cursor: 'pointer' }}
                  >
                    <Upload size={16} />
                    <span>{fileName || 'Choose CSV file…'}</span>
                  </label>
                  <input
                    id="csv-file-input"
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="csv-account-select">
                    Import into account
                  </label>
                  <select
                    id="csv-account-select"
                    className="select"
                    value={selectedAccount?.id || ''}
                    onChange={(e) => setAccountId(e.target.value)}
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {matrix.length > 0 && (
                <>
                  <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <strong style={{ fontSize: '0.875rem' }}>Column mapping</strong>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem' }}>
                        <input
                          type="checkbox"
                          checked={hasHeader}
                          onChange={(e) => setHasHeader(e.target.checked)}
                        />
                        First row is headers
                      </label>
                    </div>

                    <div className="grid-3">
                      <div className="field-group">
                        <label className="field-label" htmlFor="csv-col-date">Date column</label>
                        <select
                          id="csv-col-date"
                          className="select"
                          value={dateCol}
                          onChange={(e) => setDateCol(Number(e.target.value))}
                        >
                          {headers.map((h, idx) => (
                            <option key={idx} value={idx}>{h}</option>
                          ))}
                        </select>
                      </div>

                      <div className="field-group">
                        <label className="field-label" htmlFor="csv-col-amount">Amount column</label>
                        <select
                          id="csv-col-amount"
                          className="select"
                          value={amountCol}
                          onChange={(e) => setAmountCol(Number(e.target.value))}
                        >
                          {headers.map((h, idx) => (
                            <option key={idx} value={idx}>{h}</option>
                          ))}
                        </select>
                      </div>

                      <div className="field-group">
                        <label className="field-label" htmlFor="csv-col-note">Merchant / Note</label>
                        <select
                          id="csv-col-note"
                          className="select"
                          value={noteCol}
                          onChange={(e) => setNoteCol(Number(e.target.value))}
                        >
                          <option value={-1}>(None)</option>
                          {headers.map((h, idx) => (
                            <option key={idx} value={idx}>{h}</option>
                          ))}
                        </select>
                      </div>

                      <div className="field-group">
                        <label className="field-label" htmlFor="csv-col-cat">Category (optional)</label>
                        <select
                          id="csv-col-cat"
                          className="select"
                          value={categoryCol}
                          onChange={(e) => setCategoryCol(Number(e.target.value))}
                        >
                          <option value={-1}>(Default)</option>
                          {headers.map((h, idx) => (
                            <option key={idx} value={idx}>{h}</option>
                          ))}
                        </select>
                      </div>

                      <div className="field-group">
                        <label className="field-label" htmlFor="csv-sign-mode">Amount sign</label>
                        <select
                          id="csv-sign-mode"
                          className="select"
                          value={signMode}
                          onChange={(e) => setSignMode(e.target.value as SignMode)}
                        >
                          <option value="signed">Negative = Expense, Positive = Income</option>
                          <option value="all-expense">Treat all rows as Expense</option>
                          <option value="all-income">Treat all rows as Income</option>
                          <option value="type-col">Use Type column</option>
                        </select>
                      </div>

                      <div className="field-group">
                        <label className="field-label" htmlFor="csv-date-order">Date format</label>
                        <select
                          id="csv-date-order"
                          className="select"
                          value={dateOrder}
                          onChange={(e) => setDateOrder(e.target.value as DateOrder)}
                        >
                          <option value="auto">Auto (ISO / DD-MM)</option>
                          <option value="dmy">DD/MM/YYYY</option>
                          <option value="mdy">MM/DD/YYYY</option>
                        </select>
                      </div>
                    </div>

                    {signMode === 'type-col' && (
                      <div className="field-group" style={{ maxWidth: 240 }}>
                        <label className="field-label" htmlFor="csv-col-type">Type column</label>
                        <select
                          id="csv-col-type"
                          className="select"
                          value={typeCol}
                          onChange={(e) => setTypeCol(Number(e.target.value))}
                        >
                          <option value={-1}>(Select column)</option>
                          {headers.map((h, idx) => (
                            <option key={idx} value={idx}>{h}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <span className="badge badge-sage">{summary.validCount} ready</span>
                      {summary.dupCount > 0 && (
                        <span className="badge badge-warning">{summary.dupCount} duplicate{summary.dupCount === 1 ? '' : 's'}</span>
                      )}
                      {summary.invalidCount > 0 && (
                        <span className="badge badge-danger">{summary.invalidCount} skipped (unreadable)</span>
                      )}
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                      />
                      Skip duplicate rows
                    </label>
                  </div>

                  <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-subtle)', textAlign: 'left' }}>
                          <th style={{ padding: '8px 10px' }}>Date</th>
                          <th style={{ padding: '8px 10px' }}>Type</th>
                          <th style={{ padding: '8px 10px' }}>Merchant / Note</th>
                          <th style={{ padding: '8px 10px' }}>Category</th>
                          <th style={{ padding: '8px 10px', textAlign: 'right' }}>Amount</th>
                          <th style={{ padding: '8px 10px' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedPreview.slice(0, 30).map((row) => (
                          <tr
                            key={row.rowIndex}
                            style={{
                              borderTop: '1px solid var(--border-subtle)',
                              opacity: !row.valid || (skipDuplicates && row.isDuplicate) ? 0.55 : 1,
                            }}
                          >
                            <td style={{ padding: '7px 10px' }} className="tabular-nums">
                              {row.tx ? row.tx.date : row.rawDate || '—'}
                            </td>
                            <td style={{ padding: '7px 10px', textTransform: 'capitalize' }}>
                              {row.tx ? row.tx.txType : '—'}
                            </td>
                            <td style={{ padding: '7px 10px' }}>
                              {row.tx ? row.tx.merchantOrNote : '—'}
                            </td>
                            <td style={{ padding: '7px 10px' }}>
                              {row.tx ? row.tx.category : '—'}
                            </td>
                            <td style={{ padding: '7px 10px', textAlign: 'right' }} className="tabular-nums">
                              {row.tx
                                ? formatMinorPreview(row.tx.amountMinor, selectedAccount?.currency || 'INR')
                                : row.rawAmount || '—'}
                            </td>
                            <td style={{ padding: '7px 10px' }}>
                              {!row.valid ? (
                                <span className="badge badge-danger">Invalid</span>
                              ) : row.isDuplicate ? (
                                <span className="badge badge-warning">Duplicate</span>
                              ) : (
                                <span className="badge badge-sage">New</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {parsedPreview.length > 30 && (
                      <div style={{ padding: '8px 10px', fontSize: '0.8rem', color: 'var(--text-muted)', background: 'var(--bg-subtle)' }}>
                        Showing first 30 of {parsedPreview.length} rows.
                      </div>
                    )}
                  </div>
                </>
              )}

              {error && (
                <div className="notice-banner danger">
                  <AlertTriangle size={16} />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={importing || importReadyCount === 0}
            onClick={handleCommit}
          >
            <Check size={16} />
            <span>
              {importing
                ? 'Importing…'
                : `Import ${importReadyCount} transaction${importReadyCount === 1 ? '' : 's'}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
