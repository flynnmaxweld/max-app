import { todayPlainDate } from './dates';
import { DEFAULT_AUTO_CATEGORY_RULES, parseBankAlertText } from './smsParser';

export interface ParsedStatementRow {
  id: string;
  date: string;
  txType: 'expense' | 'income';
  amountMinor: number;
  category: string;
  merchant: string;
  selected: boolean;
}

/**
 * Lightweight local text extractor for digital (non-scanned) PDF bank statements.
 * Reads UTF-8/Latin-1 text chunks inside PDF stream parentheses without external servers.
 */
function extractTextFromPdfBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('latin1');
  const raw = decoder.decode(bytes);

  const chunks: string[] = [];
  // Match text strings inside (...) used by Tj / TJ operators
  const parenRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRe.exec(raw)) !== null) {
    const cleaned = match[1]
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\')
      .replace(/[^\x20-\x7E\n]/g, ' ')
      .trim();
    if (cleaned.length >= 2) {
      chunks.push(cleaned);
    }
  }
  return chunks.join('\n');
}

function normalizeDate(raw: string): string {
  const trimmed = raw.trim();
  // Already ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }
  return todayPlainDate();
}

function inferTypeAndCategory(line: string): { txType: 'expense' | 'income'; category: string } {
  const lower = line.toLowerCase();
  const isIncome = /\b(cr|credit|credited|salary|refund|deposit|received|interest)\b/.test(lower);
  const txType: 'expense' | 'income' = isIncome ? 'income' : 'expense';

  if (/\b(swiggy|zomato|coffee|cafe|lunch|dinner|food|restaurant|tea)\b/.test(lower)) {
    return { txType, category: 'Food' };
  }
  if (/\b(blinkit|zepto|instamart|grocery|groceries|milk|supermarket|mart)\b/.test(lower)) {
    return { txType, category: 'Groceries' };
  }
  if (/\b(uber|ola|rapido|fuel|petrol|metro|train|flight|cab|auto|taxi)\b/.test(lower)) {
    return { txType, category: 'Transport' };
  }
  if (/\b(bill|rent|wifi|internet|electricity|recharge|netflix|spotify|phone)\b/.test(lower)) {
    return { txType, category: 'Bills' };
  }
  if (/\b(amazon|flipkart|myntra|shopping|order)\b/.test(lower)) {
    return { txType, category: 'Shopping' };
  }
  if (/\b(pharmacy|doctor|hospital|gym|health|med|clinic)\b/.test(lower)) {
    return { txType, category: 'Health' };
  }
  if (isIncome) return { txType, category: 'Salary' };
  return { txType, category: 'Other' };
}

function parseAmountMinor(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

/**
 * Parse plain text lines (from TXT, CSV fallback, or extracted PDF text) into previewable transactions.
 */
export function parseStatementText(text: string): ParsedStatementRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  const rows: ParsedStatementRow[] = [];
  const seen = new Set<string>();

  lines.forEach((line, idx) => {
    // Skip obvious header lines
    if (/^(date|txn|transaction|description|particulars|balance|statement)\b/i.test(line)) {
      return;
    }

    // 1. Try existing bank/UPI SMS parser first
    const sms = parseBankAlertText(line, DEFAULT_AUTO_CATEGORY_RULES);
    if (sms && sms.amountMinor > 0) {
      const key = `${sms.date}-${sms.amountMinor}-${sms.merchant}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({
        id: `imp-${idx}-${rows.length}`,
        date: sms.date || todayPlainDate(),
        txType: sms.txType,
        amountMinor: sms.amountMinor,
        category: sms.category || 'Other',
        merchant: sms.merchant || 'Transaction',
        selected: true,
      });
      return;
    }

    // 2. Try structured line containing a date and an amount (e.g. "28/12/2026 Swiggy order 450.00 DR")
    const dateMatch = line.match(/\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/);
    const amountMatches = line.match(/(?:₹|rs\.?|\$|€|£)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2}|\d{2,})/gi);
    if (!dateMatch || !amountMatches || amountMatches.length === 0) return;

    const rawAmt = amountMatches[amountMatches.length - 1];
    const amountMinor = parseAmountMinor(rawAmt);
    if (amountMinor <= 0) return;

    const date = normalizeDate(dateMatch[1]);
    const merchant = line
      .replace(dateMatch[0], ' ')
      .replace(rawAmt, ' ')
      .replace(/\b(dr|cr|debit|credit|inr|rs\.?|upi)\b/gi, ' ')
      .replace(/[,;|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'Statement entry';

    const { txType, category } = inferTypeAndCategory(line);
    const key = `${date}-${amountMinor}-${merchant}`;
    if (seen.has(key)) return;
    seen.add(key);

    rows.push({
      id: `imp-${idx}-${rows.length}`,
      date,
      txType,
      amountMinor,
      category,
      merchant,
      selected: true,
    });
  });

  return rows.slice(0, 250);
}

/**
 * Parse an uploaded file (PDF, TXT, CSV, or generic text) entirely locally on device.
 */
export async function parseUploadedStatementFile(file: File): Promise<{
  rows: ParsedStatementRow[];
  isPdf: boolean;
}> {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');

  if (isPdf) {
    const buffer = await file.arrayBuffer();
    const text = extractTextFromPdfBuffer(buffer);
    return { rows: parseStatementText(text), isPdf: true };
  }

  const text = await file.text();
  return { rows: parseStatementText(text), isPdf: false };
}
