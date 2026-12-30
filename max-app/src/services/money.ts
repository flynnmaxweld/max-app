import type { AccountRecord, BudgetRecord, TransactionRecord } from '../types/domain';

export const CALCULATED_BALANCE_LABEL = 'Calculated · not bank-verified';

/**
 * Parses a decimal currency string (or number) into integer minor units (e.g. paise/cents)
 * without floating-point rounding drift.
 */
export function parseAmountToMinor(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('Invalid numeric amount.');
    }
    return parseAmountToMinor(input.toFixed(2));
  }
  const cleaned = input.replace(/[₹$€£,\s]/g, '').trim();
  if (!cleaned) {
    throw new Error('Amount is empty.');
  }
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid amount format: "${input}"`);
  }
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number.parseInt(match[2], 10);
  const fracRaw = (match[3] ?? '').padEnd(2, '0').slice(0, 2);
  const frac = Number.parseInt(fracRaw || '0', 10);
  return sign * (whole * 100 + frac);
}

export function formatMinorAmount(
  amountMinor: number,
  currency = 'INR',
  options?: { showSign?: boolean }
): string {
  const isNeg = amountMinor < 0;
  const absMajor = Math.abs(amountMinor) / 100;
  const upperCurrency = (currency || 'INR').toUpperCase();
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(upperCurrency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: upperCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(absMajor);
  } catch {
    formatted = `${upperCurrency} ${absMajor.toFixed(2)}`;
  }

  if (isNeg) return `-${formatted}`;
  if (options?.showSign && amountMinor > 0) return `+${formatted}`;
  return formatted;
}

export function isReconcileDecrease(tx: TransactionRecord): boolean {
  return (
    tx.txType === 'reconcile' &&
    (tx.amountMinor < 0 ||
      tx.toAccountId === 'decrease' ||
      tx.category.toLowerCase().includes('decrease') ||
      tx.category.toLowerCase().includes('(-)'))
  );
}

export function calculateAccountBalance(
  account: AccountRecord,
  transactions: TransactionRecord[]
): { balanceMinor: number; label: string } {
  let balance = account.openingBalanceMinor;

  for (const tx of transactions) {
    if (tx.deleted) continue;

    if (tx.accountId === account.id) {
      if (tx.txType === 'income') {
        balance += Math.abs(tx.amountMinor);
      } else if (tx.txType === 'expense') {
        balance -= Math.abs(tx.amountMinor);
      } else if (tx.txType === 'transfer') {
        balance -= Math.abs(tx.amountMinor);
      } else if (tx.txType === 'reconcile') {
        balance += isReconcileDecrease(tx)
          ? -Math.abs(tx.amountMinor)
          : Math.abs(tx.amountMinor);
      }
    }

    if (tx.txType === 'transfer' && tx.toAccountId === account.id) {
      balance += Math.abs(tx.amountMinor);
    }
  }

  return {
    balanceMinor: balance,
    label: CALCULATED_BALANCE_LABEL,
  };
}

export function buildReconcileAdjustment(
  currentBalanceMinor: number,
  targetBalanceMinor: number
): {
  deltaMinor: number;
  amountMinor: number;
  category: string;
  toAccountId: string | null;
} {
  const deltaMinor = targetBalanceMinor - currentBalanceMinor;
  return {
    deltaMinor,
    amountMinor: Math.abs(deltaMinor),
    category: deltaMinor >= 0 ? 'Reconcile (+)' : 'Reconcile (-)',
    toAccountId: deltaMinor < 0 ? 'decrease' : null,
  };
}

export interface PeriodSummary {
  incomeMinor: number;
  expenseMinor: number;
  savingsMinor: number;
  savingsRate: number | null;
  savingsRateDisplay: string;
  transferMinor: number;
  currency: string;
}

export function calculatePeriodSummary(
  transactions: TransactionRecord[],
  options?: {
    month?: string; // YYYY-MM
    currency?: string;
    accounts?: AccountRecord[];
    exchangeRates?: Record<string, number>; // sourceCurrency -> multiplier to options.currency
  }
): PeriodSummary {
  const targetCurrency = (options?.currency ?? 'INR').toUpperCase();
  const accountMap = new Map<string, AccountRecord>(
    (options?.accounts ?? []).map((a) => [a.id, a])
  );

  let incomeMinor = 0;
  let expenseMinor = 0;
  let transferMinor = 0;

  for (const tx of transactions) {
    if (tx.deleted) continue;
    if (options?.month && !tx.date.startsWith(options.month)) continue;

    const acc = accountMap.get(tx.accountId);
    const txCurrency = (acc?.currency ?? targetCurrency).toUpperCase();
    let multiplier = 1;

    if (options?.accounts && acc && txCurrency !== targetCurrency) {
      const rate = options.exchangeRates?.[txCurrency];
      if (!rate || !Number.isFinite(rate)) {
        continue; // Do not mix currencies without explicit exchange rate
      }
      multiplier = rate;
    }

    const amt = Math.round(Math.abs(tx.amountMinor) * multiplier);
    if (tx.txType === 'income') {
      incomeMinor += amt;
    } else if (tx.txType === 'expense') {
      expenseMinor += amt;
    } else if (tx.txType === 'transfer') {
      transferMinor += amt;
    }
    // Note: transfers and reconcile adjustments are excluded from income & expense (PRD 6.2)
  }

  const savingsMinor = incomeMinor - expenseMinor;
  if (incomeMinor === 0) {
    return {
      incomeMinor,
      expenseMinor,
      savingsMinor,
      savingsRate: null,
      savingsRateDisplay: '—',
      transferMinor,
      currency: targetCurrency,
    };
  }

  const savingsRate = (savingsMinor / incomeMinor) * 100;
  return {
    incomeMinor,
    expenseMinor,
    savingsMinor,
    savingsRate,
    savingsRateDisplay: `${savingsRate.toFixed(1)}%`,
    transferMinor,
    currency: targetCurrency,
  };
}

export interface CurrencyTotal {
  currency: string;
  totalMinor: number;
  convertedTotalMinor?: number;
}

export function calculateTotalsByCurrency(
  accounts: AccountRecord[],
  transactions: TransactionRecord[],
  options?: { targetCurrency?: string; exchangeRates?: Record<string, number> }
): CurrencyTotal[] {
  const totals = new Map<string, number>();
  for (const acc of accounts) {
    if (acc.deleted) continue;
    const { balanceMinor } = calculateAccountBalance(acc, transactions);
    const curr = (acc.currency || 'INR').toUpperCase();
    totals.set(curr, (totals.get(curr) ?? 0) + balanceMinor);
  }

  const out: CurrencyTotal[] = [];
  for (const [currency, totalMinor] of totals.entries()) {
    let convertedTotalMinor: number | undefined;
    if (options?.targetCurrency) {
      const target = options.targetCurrency.toUpperCase();
      if (currency === target) {
        convertedTotalMinor = totalMinor;
      } else if (options.exchangeRates?.[currency]) {
        convertedTotalMinor = Math.round(totalMinor * options.exchangeRates[currency]);
      }
    }
    out.push({ currency, totalMinor, convertedTotalMinor });
  }
  return out.sort((a, b) => a.currency.localeCompare(b.currency));
}

export interface BudgetProgressItem {
  budget: BudgetRecord;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
  overBudget: boolean;
}

export function calculateBudgetProgress(
  budgets: BudgetRecord[],
  transactions: TransactionRecord[],
  accounts: AccountRecord[],
  month: string
): BudgetProgressItem[] {
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const activeBudgets = budgets.filter((b) => !b.deleted && b.month === month);

  return activeBudgets.map((budget) => {
    const budgetCurrency = budget.currency.toUpperCase();
    const targetCategory = budget.category.trim().toLowerCase();
    let spentMinor = 0;

    for (const tx of transactions) {
      if (tx.deleted || tx.txType !== 'expense') continue;
      if (!tx.date.startsWith(month)) continue;
      if (tx.category.trim().toLowerCase() !== targetCategory) continue;
      const acc = accountMap.get(tx.accountId);
      const txCurrency = (acc?.currency ?? budgetCurrency).toUpperCase();
      if (txCurrency !== budgetCurrency) continue;
      spentMinor += Math.abs(tx.amountMinor);
    }

    const remainingMinor = budget.limitMinor - spentMinor;
    const percentUsed =
      budget.limitMinor > 0 ? Math.round((spentMinor / budget.limitMinor) * 100) : 0;

    return {
      budget,
      spentMinor,
      remainingMinor,
      percentUsed,
      overBudget: spentMinor > budget.limitMinor,
    };
  });
}
