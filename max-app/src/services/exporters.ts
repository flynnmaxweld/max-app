import type {
  AccountRecord,
  AnyMaxRecord,
  JournalRecord,
  NoteRecord,
  TransactionRecord,
} from '../types/domain';
import { isValidPlainDate } from './dates';
import { parseAmountToMinor } from './money';

export function exportAllToJson(records: AnyMaxRecord[]): string {
  return JSON.stringify(
    {
      format: 'max-portable-json-v1',
      warning: 'UNENCRYPTED EXPORT — contains plaintext personal data.',
      exportedAt: new Date().toISOString(),
      recordCount: records.filter((r) => !r.deleted).length,
      records: records.filter((r) => !r.deleted),
    },
    null,
    2
  );
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportTransactionsToCsv(
  transactions: TransactionRecord[],
  accounts: AccountRecord[]
): string {
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const header = [
    'Date',
    'Type',
    'Amount',
    'Currency',
    'Account',
    'ToAccount',
    'Category',
    'MerchantOrNote',
    'Tags',
  ];
  const lines = [header.join(',')];

  const sorted = transactions
    .filter((t) => !t.deleted)
    .sort((a, b) => b.date.localeCompare(a.date));

  for (const tx of sorted) {
    const acc = accountMap.get(tx.accountId);
    const toAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined;
    const row = [
      tx.date,
      tx.txType,
      (tx.amountMinor / 100).toFixed(2),
      acc?.currency ?? 'INR',
      acc?.name ?? tx.accountId,
      toAcc?.name ?? tx.toAccountId ?? '',
      tx.category,
      tx.merchantOrNote,
      tx.tags.join(';'),
    ].map(escapeCsvCell);
    lines.push(row.join(','));
  }

  return lines.join('\r\n') + '\r\n';
}

export interface MarkdownExportFile {
  filename: string;
  content: string;
}

function sanitizeFilename(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'untitled'
  );
}

export function exportWritingToMarkdown(
  notes: NoteRecord[],
  journals: JournalRecord[]
): MarkdownExportFile[] {
  const files: MarkdownExportFile[] = [];

  for (const note of notes) {
    if (note.deleted) continue;
    const frontmatter = [
      '---',
      `title: "${note.title.replace(/"/g, '\\"')}"`,
      `createdAt: ${note.createdAt}`,
      `updatedAt: ${note.updatedAt}`,
      `tags: [${note.tags.map((t) => `"${t}"`).join(', ')}]`,
      '---',
      '',
    ].join('\n');
    files.push({
      filename: `notes/${sanitizeFilename(note.title)}-${note.id.slice(-6)}.md`,
      content: `${frontmatter}# ${note.title}\n\n${note.contentText}\n`,
    });
  }

  for (const j of journals) {
    if (j.deleted) continue;
    const frontmatter = [
      '---',
      `date: ${j.date}`,
      j.mood ? `mood: ${j.mood}` : null,
      j.prompt ? `prompt: "${j.prompt.replace(/"/g, '\\"')}"` : null,
      `tags: [${j.tags.map((t) => `"${t}"`).join(', ')}]`,
      '---',
      '',
    ]
      .filter((x): x is string => x !== null)
      .join('\n');
    files.push({
      filename: `journal/${j.date}.md`,
      content: `${frontmatter}# Journal · ${j.date}\n\n${j.contentText}\n`,
    });
  }

  return files;
}

export function exportWritingBundleMarkdown(
  notes: NoteRecord[],
  journals: JournalRecord[]
): string {
  const files = exportWritingToMarkdown(notes, journals);
  if (files.length === 0) {
    return '# MAX Writing Export\n\n_No notes or journal entries yet._\n';
  }
  return files.map((f) => `<!-- file: ${f.filename} -->\n\n${f.content}`).join('\n---\n\n');
}

export function parseCsvRows(csvText: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length === 0) {
    return { headers: [], rows: [] };
  }

  return {
    headers: rows[0],
    rows: rows.slice(1),
  };
}

export interface CsvColumnMapping {
  dateColumn: number;
  amountColumn: number;
  merchantColumn: number;
  categoryColumn: number | null;
  typeColumn: number | null;
  defaultTxType?: 'expense' | 'income';
}

export interface CsvPreviewRow {
  rowIndex: number;
  date: string;
  txType: 'expense' | 'income' | 'transfer' | 'reconcile';
  amountMinor: number;
  category: string;
  merchantOrNote: string;
  isDuplicate: boolean;
  duplicateReason: string | null;
  error: string | null;
}

export interface CsvImportPreview {
  rows: CsvPreviewRow[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

export function normalizeImportedDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (isValidPlainDate(s)) return s;

  // ISO timestamp
  const isoPrefix = /^(\d{4}-\d{2}-\d{2})T/.exec(s);
  if (isoPrefix && isValidPlainDate(isoPrefix[1])) return isoPrefix[1];

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    const y = Number(dmy[3]);
    // Prefer DD/MM/YYYY when day > 12, or default DD/MM/YYYY unless second part > 12
    const [day, month] = b > 12 ? [b, a] : [a, b];
    const candidate = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (isValidPlainDate(candidate)) return candidate;
  }

  return null;
}

function txDuplicateSignature(
  accountId: string,
  date: string,
  amountMinor: number,
  merchantOrNote: string,
  txType: string
): string {
  return `${accountId}|${date}|${amountMinor}|${txType}|${merchantOrNote.trim().toLowerCase()}`;
}

export function previewCsvTransactionImport(
  csvText: string,
  mapping: CsvColumnMapping,
  existingTransactions: TransactionRecord[],
  accountId: string
): CsvImportPreview {
  const { rows } = parseCsvRows(csvText);

  const existingSignatures = new Set<string>();
  for (const tx of existingTransactions) {
    if (tx.deleted) continue;
    existingSignatures.add(
      txDuplicateSignature(tx.accountId, tx.date, Math.abs(tx.amountMinor), tx.merchantOrNote, tx.txType)
    );
  }

  const seenInCsv = new Set<string>();
  const previewRows: CsvPreviewRow[] = [];
  let validCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;

  rows.forEach((cols, idx) => {
    const rawDate = cols[mapping.dateColumn] ?? '';
    const rawAmount = cols[mapping.amountColumn] ?? '';
    const rawMerchant = cols[mapping.merchantColumn] ?? '';
    const rawCategory =
      mapping.categoryColumn !== null ? cols[mapping.categoryColumn] ?? '' : '';
    const rawType = mapping.typeColumn !== null ? cols[mapping.typeColumn] ?? '' : '';

    const date = normalizeImportedDate(rawDate);
    if (!date) {
      errorCount += 1;
      previewRows.push({
        rowIndex: idx + 1,
        date: rawDate,
        txType: mapping.defaultTxType ?? 'expense',
        amountMinor: 0,
        category: rawCategory || 'General',
        merchantOrNote: rawMerchant,
        isDuplicate: false,
        duplicateReason: null,
        error: `Unrecognized date "${rawDate}"`,
      });
      return;
    }

    let parsedMinor: number;
    try {
      parsedMinor = parseAmountToMinor(rawAmount);
    } catch {
      errorCount += 1;
      previewRows.push({
        rowIndex: idx + 1,
        date,
        txType: mapping.defaultTxType ?? 'expense',
        amountMinor: 0,
        category: rawCategory || 'General',
        merchantOrNote: rawMerchant,
        isDuplicate: false,
        duplicateReason: null,
        error: `Invalid amount "${rawAmount}"`,
      });
      return;
    }

    let txType: 'expense' | 'income' | 'transfer' | 'reconcile' =
      mapping.defaultTxType ?? 'expense';
    const typeLower = rawType.trim().toLowerCase();
    if (typeLower === 'income' || typeLower === 'credit' || typeLower === 'cr') {
      txType = 'income';
    } else if (typeLower === 'expense' || typeLower === 'debit' || typeLower === 'dr') {
      txType = 'expense';
    } else if (typeLower === 'transfer') {
      txType = 'transfer';
    } else if (parsedMinor < 0) {
      txType = 'expense';
    } else if (!mapping.defaultTxType && parsedMinor > 0 && rawType === '') {
      // Keep defaultTxType when unsigned positive and no type column
      txType = 'expense';
    }

    const absMinor = Math.abs(parsedMinor);
    if (absMinor === 0) {
      errorCount += 1;
      previewRows.push({
        rowIndex: idx + 1,
        date,
        txType,
        amountMinor: 0,
        category: rawCategory || 'General',
        merchantOrNote: rawMerchant,
        isDuplicate: false,
        duplicateReason: null,
        error: 'Zero amount row skipped',
      });
      return;
    }

    const merchantOrNote = rawMerchant.trim() || rawCategory.trim() || 'Imported transaction';
    const category = rawCategory.trim() || (txType === 'income' ? 'Income' : 'General');
    const sig = txDuplicateSignature(accountId, date, absMinor, merchantOrNote, txType);

    let isDuplicate = false;
    let duplicateReason: string | null = null;
    if (existingSignatures.has(sig)) {
      isDuplicate = true;
      duplicateReason = 'Matches existing transaction';
    } else if (seenInCsv.has(sig)) {
      isDuplicate = true;
      duplicateReason = 'Duplicate row in CSV';
    }
    seenInCsv.add(sig);

    if (isDuplicate) duplicateCount += 1;
    else validCount += 1;

    previewRows.push({
      rowIndex: idx + 1,
      date,
      txType,
      amountMinor: absMinor,
      category,
      merchantOrNote,
      isDuplicate,
      duplicateReason,
      error: null,
    });
  });

  return {
    rows: previewRows,
    validCount,
    duplicateCount,
    errorCount,
  };
}
