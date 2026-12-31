import { addDaysPlain, todayPlainDate } from './dates';
import { DEFAULT_AUTO_CATEGORY_RULES, parseBankAlertText } from './smsParser';
import type { NavTab } from '../types/domain';

export type SmartCaptureResult =
  | {
      kind: 'task';
      title: string;
      dueDate: string | null;
      inbox: boolean;
      priority: 'low' | 'medium' | 'high';
      badge: string;
    }
  | {
      kind: 'transaction';
      txType: 'expense' | 'income';
      amountMinor: number;
      category: string;
      merchant: string;
      date: string;
      badge: string;
    }
  | {
      kind: 'note';
      text: string;
      badge: string;
    }
  | {
      kind: 'journal';
      text: string;
      badge: string;
    };

const CATEGORY_KEYWORDS: Array<[string, string[]]> = [
  ['Food', ['coffee', 'lunch', 'dinner', 'breakfast', 'swiggy', 'zomato', 'food', 'cafe', 'tea', 'snack', 'burger', 'pizza', 'restaurant']],
  ['Groceries', ['grocery', 'groceries', 'milk', 'veg', 'vegetables', 'blinkit', 'zepto', 'instamart', 'supermarket', 'mart']],
  ['Transport', ['uber', 'ola', 'rapido', 'fuel', 'petrol', 'diesel', 'metro', 'bus', 'train', 'flight', 'taxi', 'cab', 'auto', 'parking']],
  ['Bills', ['bill', 'rent', 'wifi', 'internet', 'electricity', 'power', 'water', 'recharge', 'mobile', 'phone', 'netflix', 'spotify', 'subscription']],
  ['Health', ['med', 'medicine', 'medical', 'pharmacy', 'doctor', 'hospital', 'gym', 'health', 'clinic', 'dental']],
  ['Shopping', ['amazon', 'flipkart', 'myntra', 'shoes', 'clothes', 'shopping', 'order', 'gadget']],
  ['Salary', ['salary', 'payroll', 'stipend', 'freelance', 'client', 'refund', 'dividend', 'interest', 'bonus']],
];

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function inferCategory(text: string, fallback: string): string {
  const lower = text.toLowerCase();
  for (const [category, words] of CATEGORY_KEYWORDS) {
    if (words.some((w) => new RegExp(`\\b${w}(?:s|es)?\\b`).test(lower))) {
      return category;
    }
  }
  return fallback;
}

function nextWeekdayIso(today: string, targetDayIdx: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const current = dt.getDay();
  let diff = targetDayIdx - current;
  if (diff <= 0) diff += 7;
  return addDaysPlain(today, diff);
}

function formatShortCurrency(amountMinor: number, currency: string): string {
  const amt = amountMinor / 100;
  const formatted = Number.isInteger(amt) ? String(amt) : amt.toFixed(2);
  if (currency === 'INR') return `₹${formatted}`;
  if (currency === 'USD') return `$${formatted}`;
  if (currency === 'EUR') return `€${formatted}`;
  if (currency === 'GBP') return `£${formatted}`;
  return `${currency} ${formatted}`;
}

export type CaptureMode = 'task' | 'expense' | 'income' | 'note';

export function parseSmartCapture(
  rawInput: string,
  activeTab: NavTab,
  currency: string = 'INR',
  mode: CaptureMode | null = null,
): SmartCaptureResult | null {
  const input = rawInput.trim();
  if (!input) return null;

  const today = todayPlainDate();

  // A type picked by the person always beats the guess
  if (mode === 'note') {
    return { kind: 'note', text: input.replace(/^(?:note|n):\s*/i, ''), badge: 'Note' };
  }
  if (mode === 'expense' || mode === 'income') {
    const found = input.match(/\d[\d,]*(?:\.\d{1,2})?/);
    const amountMinor = found ? Math.round(Number(found[0].replace(/,/g, '')) * 100) : 0;
    if (!found || amountMinor <= 0) return null;
    const rest = input.replace(found[0], ' ').replace(/[₹$€£+]/g, ' ').replace(/\s+/g, ' ').trim();
    const category = inferCategory(rest, mode === 'income' ? 'Salary' : 'Other');
    const label = mode === 'income' ? 'Income' : 'Expense';
    return {
      kind: 'transaction',
      txType: mode,
      amountMinor,
      category,
      merchant: rest || category,
      date: today,
      badge: `${label} · ${category} · ${formatShortCurrency(amountMinor, currency)}`,
    };
  }
  const isTask = mode === 'task';

  // Explicit prefixes (ignored when user explicitly picked Task)
  const noteMatch = input.match(/^(?:note|n):\s*(.+)$/is);
  if (!isTask && noteMatch) {
    return { kind: 'note', text: noteMatch[1].trim(), badge: 'Note' };
  }

  const journalMatch = input.match(/^(?:journal|j):\s*(.+)$/is);
  if (!isTask && journalMatch) {
    return { kind: 'journal', text: journalMatch[1].trim(), badge: 'Journal' };
  }

  // Bank/UPI SMS alert auto-detection
  if (!isTask && /\b(?:debited|credited|upi|avl\s*bal|a\/c|spent|paid)\b/i.test(input)) {
    const parsed = parseBankAlertText(input, DEFAULT_AUTO_CATEGORY_RULES);
    if (parsed && parsed.amountMinor > 0) {
      const label = parsed.txType === 'income' ? 'Income' : 'Expense';
      return {
        kind: 'transaction',
        txType: parsed.txType,
        amountMinor: parsed.amountMinor,
        category: parsed.category || 'Other',
        merchant: parsed.merchant || input,
        date: parsed.date || today,
        badge: `${label} · ${parsed.category || 'Other'} · ${formatShortCurrency(parsed.amountMinor, currency)}`,
      };
    }
  }

  // Explicit income prefix: "+50000 salary" or "income 1500 freelance"
  const incomeMatch = input.match(/^(?:\+|income\s+)(\d+(?:\.\d{1,2})?)\s*(.*)$/i);
  if (incomeMatch && !isTask) {
    const amountMinor = Math.round(Number.parseFloat(incomeMatch[1]) * 100);
    if (amountMinor > 0) {
      const rest = incomeMatch[2].trim();
      const category = inferCategory(rest, 'Salary');
      return {
        kind: 'transaction',
        txType: 'income',
        amountMinor,
        category,
        merchant: rest || category,
        date: today,
        badge: `Income · ${category} · ${formatShortCurrency(amountMinor, currency)}`,
      };
    }
  }

  // Quick expense/income anywhere: "Coffee 250", "250 Swiggy", "₹450 lunch", "$12.50 coffee"
  const currencyAmount =
    input.match(/^(?:₹|rs\.?|\$|€|£|inr|usd)\s*(\d+(?:\.\d{1,2})?)\s*(.*)$/i) ??
    input.match(/^(.+?)\s+(?:₹|rs\.?|\$|€|£)\s*(\d+(?:\.\d{1,2})?)$/i);

  if (currencyAmount && !isTask) {
    const isLeadingAmount = /^\d/.test(currencyAmount[1]);
    const amtStr = isLeadingAmount ? currencyAmount[1] : currencyAmount[2];
    const desc = (isLeadingAmount ? currencyAmount[2] : currencyAmount[1]).trim();
    const amountMinor = Math.round(Number.parseFloat(amtStr) * 100);
    if (amountMinor > 0) {
      const category = inferCategory(desc, 'Other');
      return {
        kind: 'transaction',
        txType: 'expense',
        amountMinor,
        category,
        merchant: desc || category,
        date: today,
        badge: `Expense · ${category} · ${formatShortCurrency(amountMinor, currency)}`,
      };
    }
  }

  // Natural "word amount" or "amount word" (when on Money tab, or when category keyword is clear)
  const looseAmtStart = input.match(/^(\d+(?:\.\d{1,2})?)\s+([a-zA-Z].*)$/);
  const looseAmtEnd = input.match(/^([a-zA-Z][a-zA-Z\s'-]*?)\s+(\d+(?:\.\d{1,2})?)$/);
  if (!isTask && (looseAmtStart || looseAmtEnd)) {
    const amtStr = looseAmtStart ? looseAmtStart[1] : looseAmtEnd![2];
    const desc = (looseAmtStart ? looseAmtStart[2] : looseAmtEnd![1]).trim();
    const amountMinor = Math.round(Number.parseFloat(amtStr) * 100);
    const hasMoneyCue =
      activeTab === 'money' ||
      inferCategory(desc, '') !== '';
    if (amountMinor > 0 && hasMoneyCue && !/\b(?:am|pm|min|mins|hr|hrs|days?|weeks?)\b/i.test(desc)) {
      const category = inferCategory(desc, 'Other');
      const isIncome = /\b(?:salary|payroll|freelance|refund|bonus|received)\b/i.test(desc);
      const txType = isIncome ? 'income' : 'expense';
      return {
        kind: 'transaction',
        txType,
        amountMinor,
        category,
        merchant: desc || category,
        date: today,
        badge: `${isIncome ? 'Income' : 'Expense'} · ${category} · ${formatShortCurrency(amountMinor, currency)}`,
      };
    }
  }

  // On Library tab, plain text saves as Journal
  if (!isTask && activeTab === 'library') {
    return { kind: 'journal', text: input, badge: 'Journal' };
  }

  // Otherwise parse as Task with natural date & priority
  let title = input;
  let dueDate: string | null = today;
  let inbox = false;
  let dateLabel = 'Today';
  let priority: 'low' | 'medium' | 'high' = 'medium';

  if (/\b(?:p1|!high|urgent|high)\b/i.test(title)) {
    priority = 'high';
    title = title.replace(/\s*\b(?:p1|!high|urgent|high)\b\s*/gi, ' ').trim();
  } else if (/\b(?:p3|!low)\b/i.test(title)) {
    priority = 'low';
    title = title.replace(/\s*\b(?:p3|!low)\b\s*/gi, ' ').trim();
  }

  if (/\btomorrow\b/i.test(title)) {
    dueDate = addDaysPlain(today, 1);
    dateLabel = 'Tomorrow';
    title = title.replace(/\s*\btomorrow\b\s*/gi, ' ').trim();
  } else if (/\btoday\b/i.test(title)) {
    dueDate = today;
    dateLabel = 'Today';
    title = title.replace(/\s*\btoday\b\s*/gi, ' ').trim();
  } else if (/\binbox\b|\bsomeday\b/i.test(title)) {
    dueDate = null;
    inbox = true;
    dateLabel = 'Inbox';
    title = title.replace(/\s*\b(?:inbox|someday)\b\s*/gi, ' ').trim();
  } else {
    for (let i = 0; i < WEEKDAYS.length; i += 1) {
      const re = new RegExp(`\\b(?:next\\s+)?${WEEKDAYS[i]}\\b`, 'i');
      if (re.test(title)) {
        dueDate = nextWeekdayIso(today, i);
        dateLabel = WEEKDAYS[i].slice(0, 3).replace(/^./, (c) => c.toUpperCase());
        title = title.replace(re, ' ').trim();
        break;
      }
    }
  }

  const finalTitle = title.replace(/\s{2,}/g, ' ').trim() || input;
  const prioTag = priority === 'high' ? ' · High' : '';
  return {
    kind: 'task',
    title: finalTitle,
    dueDate,
    inbox,
    priority,
    badge: `Task · ${dateLabel}${prioTag}`,
  };
}
