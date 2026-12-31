import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Landmark,
  Plus,
  RefreshCw,
  Repeat,
  Scale,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { addMonthsPlain, currentPlainMonth, todayPlainDate } from '../../services/dates';
import { DEFAULT_AUTO_CATEGORY_RULES, parseBankAlertText } from '../../services/smsParser';
import { exportTransactionsToCsv } from '../../services/exporters';
import {
  CALCULATED_BALANCE_LABEL,
  buildReconcileAdjustment,
  calculateAccountBalance,
  calculateBudgetProgress,
  calculatePeriodSummary,
  calculateTotalsByCurrency,
  formatMinorAmount,
  isReconcileDecrease,
  parseAmountToMinor,
} from '../../services/money';
import type {
  AccountRecord,
  GoalRecord,
  RecurrenceFreq,
  TransactionRecord,
} from '../../types/domain';
import { CsvImportModal, type CsvImportRow } from './CsvImportModal';

type MoneyTab = 'overview' | 'transactions' | 'accounts' | 'budgets' | 'goals';

const EXPENSE_CATEGORIES = [
  'Food',
  'Groceries',
  'Transport',
  'Bills',
  'Health',
  'Shopping',
  'Housing',
  'Other',
];

const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Interest', 'Gift', 'Refund', 'Other'];

const ACCOUNT_TYPES: Array<{ id: AccountRecord['type']; label: string }> = [
  { id: 'bank', label: 'Bank' },
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'savings', label: 'Savings' },
  { id: 'debt', label: 'Debt / Loan' },
];

const CURRENCY_OPTIONS = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'JPY'];

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export const MoneyView: React.FC = () => {
  const {
    accounts,
    transactions,
    budgets,
    goals,
    settings,
    focusedRecordId,
    clearFocusedRecord,
    createRecord,
    updateRecord,
    deleteRecord,
    pushToast,
  } = useApp();

  const today = todayPlainDate();
  const [subTab, setSubTab] = useState<MoneyTab>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentPlainMonth());
  const [csvImportOpen, setCsvImportOpen] = useState(false);

  // Optional exchange rates entered by user for multi-currency totals
  const [exchangeRates, setExchangeRates] = useState<Record<string, string>>({});

  // 3-tap Quick Transaction state (collapsed by default for calm Overview)
  const [logFormOpen, setLogFormOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [alertText, setAlertText] = useState('');
  const [txType, setTxType] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('Food');
  const [txAccountId, setTxAccountId] = useState('');
  const [txToAccountId, setTxToAccountId] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txDate, setTxDate] = useState(today);
  const [txIsBill, setTxIsBill] = useState(false);
  const [txRecurrence, setTxRecurrence] = useState<RecurrenceFreq>('monthly');
  const [savingTx, setSavingTx] = useState(false);

  // Account form state
  const [accFormOpen, setAccFormOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountRecord['type']>('bank');
  const [accCurrency, setAccCurrency] = useState(settings.defaultCurrency || 'INR');
  const [accOpening, setAccOpening] = useState('0');

  // Reconcile modal state
  const [reconcileAccount, setReconcileAccount] = useState<AccountRecord | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');

  // Budget form state
  const [budgetCat, setBudgetCat] = useState('Food');
  const [budgetLimit, setBudgetLimit] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState(settings.defaultCurrency || 'INR');

  // Savings / Debt Goal form state
  const [goalTitle, setGoalTitle] = useState('');
  const [goalCategory, setGoalCategory] = useState<'savings' | 'debt'>('savings');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalCurrent, setGoalCurrent] = useState('0');
  const [goalDate, setGoalDate] = useState('');
  const [goalProgressDrafts, setGoalProgressDrafts] = useState<Record<string, string>>({});

  // Transactions filter
  const [txFilterAccount, setTxFilterAccount] = useState<string>('all');
  const [txFilterType, setTxFilterType] = useState<string>('all');
  const [txSearch, setTxSearch] = useState('');

  // Ensure default account selection stays valid
  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((a) => a.id === txAccountId)) {
      setTxAccountId(accounts[0].id);
    }
    if (accounts.length > 1 && (!txToAccountId || txToAccountId === txAccountId)) {
      const other = accounts.find((a) => a.id !== (txAccountId || accounts[0]?.id));
      if (other) setTxToAccountId(other.id);
    }
  }, [accounts, txAccountId, txToAccountId]);

  // Handle deep link from Search / Today
  useEffect(() => {
    if (!focusedRecordId) return;
    if (accounts.some((a) => a.id === focusedRecordId)) {
      setSubTab('accounts');
      clearFocusedRecord();
    } else if (transactions.some((t) => t.id === focusedRecordId)) {
      setSubTab('transactions');
      clearFocusedRecord();
    } else if (budgets.some((b) => b.id === focusedRecordId)) {
      setSubTab('budgets');
      clearFocusedRecord();
    }
  }, [focusedRecordId, accounts, transactions, budgets, clearFocusedRecord]);

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  const numericRates = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [curr, raw] of Object.entries(exchangeRates)) {
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        out[curr.toUpperCase()] = parsed;
      }
    }
    return out;
  }, [exchangeRates]);

  const distinctCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const a of accounts) {
      set.add((a.currency || 'INR').toUpperCase());
    }
    if (set.size === 0) set.add((settings.defaultCurrency || 'INR').toUpperCase());
    return Array.from(set).sort();
  }, [accounts, settings.defaultCurrency]);

  const primaryCurrency = useMemo(() => {
    const def = (settings.defaultCurrency || 'INR').toUpperCase();
    if (distinctCurrencies.includes(def)) return def;
    return distinctCurrencies[0] || def;
  }, [distinctCurrencies, settings.defaultCurrency]);

  const currencyTotals = useMemo(
    () =>
      calculateTotalsByCurrency(accounts, transactions, {
        targetCurrency: primaryCurrency,
        exchangeRates: numericRates,
      }),
    [accounts, transactions, primaryCurrency, numericRates],
  );

  const combinedConvertedTotal = useMemo(() => {
    if (currencyTotals.length <= 1) return null;
    if (currencyTotals.some((c) => c.convertedTotalMinor === undefined)) return null;
    return currencyTotals.reduce((sum, c) => sum + (c.convertedTotalMinor ?? 0), 0);
  }, [currencyTotals]);

  const periodSummary = useMemo(
    () =>
      calculatePeriodSummary(transactions, {
        month: selectedMonth,
        currency: primaryCurrency,
        accounts,
        exchangeRates: numericRates,
      }),
    [transactions, selectedMonth, primaryCurrency, accounts, numericRates],
  );

  const budgetProgress = useMemo(
    () => calculateBudgetProgress(budgets, transactions, accounts, selectedMonth),
    [budgets, transactions, accounts, selectedMonth],
  );

  const recurringBills = useMemo(
    () =>
      transactions
        .filter((t) => t.isRecurringBill)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [transactions],
  );

  const moneyGoals = useMemo(
    () =>
      goals
        .filter((g) => g.category === 'savings' || g.category === 'debt')
        .sort((a, b) => Number(a.completed) - Number(b.completed)),
    [goals],
  );

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions
      .filter((t) => {
        if (subTab === 'overview' && !t.date.startsWith(selectedMonth)) return false;
        if (txFilterAccount !== 'all' && t.accountId !== txFilterAccount && t.toAccountId !== txFilterAccount) {
          return false;
        }
        if (txFilterType !== 'all' && t.txType !== txFilterType) return false;
        if (q) {
          const hay = `${t.merchantOrNote} ${t.category} ${t.date}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  }, [transactions, subTab, selectedMonth, txFilterAccount, txFilterType, txSearch]);

  const handleQuickLogTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (accounts.length === 0) {
      pushToast('Create an account first so MAX knows where to log this.', 'warning');
      setSubTab('accounts');
      setAccFormOpen(true);
      return;
    }

    let amountMinor = 0;
    try {
      amountMinor = Math.abs(parseAmountToMinor(txAmount));
    } catch {
      amountMinor = 0;
    }
    if (amountMinor <= 0) {
      pushToast('Enter a valid amount greater than zero.', 'warning');
      return;
    }

    const fromId = txAccountId || accounts[0].id;
    if (txType === 'transfer' && (!txToAccountId || txToAccountId === fromId)) {
      pushToast('Choose two different accounts for a transfer.', 'warning');
      return;
    }

    setSavingTx(true);
    try {
      await createRecord('transaction', {
        txType,
        amountMinor,
        accountId: fromId,
        toAccountId: txType === 'transfer' ? txToAccountId : null,
        category:
          txType === 'transfer'
            ? 'Transfer'
            : txCategory.trim() || (txType === 'income' ? 'Salary' : 'General'),
        merchantOrNote:
          txNote.trim() ||
          (txType === 'transfer'
            ? 'Account transfer'
            : txCategory.trim() || 'Transaction'),
        date: txDate || today,
        isRecurringBill: txType === 'expense' && txIsBill,
        recurrence: txType === 'expense' && txIsBill ? txRecurrence : 'none',
      });
      setTxAmount('');
      setTxNote('');
      setTxIsBill(false);
      pushToast('Transaction logged.', 'success');
    } finally {
      setSavingTx(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) {
      pushToast('Enter an account name.', 'warning');
      return;
    }
    let openingMinor = 0;
    try {
      openingMinor = parseAmountToMinor(accOpening || '0');
    } catch {
      pushToast('Invalid opening balance format.', 'warning');
      return;
    }
    const created = await createRecord('account', {
      name: accName.trim(),
      type: accType,
      currency: accCurrency.toUpperCase(),
      openingBalanceMinor: openingMinor,
    });
    setTxAccountId(created.id);
    setAccName('');
    setAccOpening('0');
    setAccFormOpen(false);
    pushToast(`Account "${created.name}" created.`, 'success');
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileAccount) return;
    let targetMinor: number;
    try {
      targetMinor = parseAmountToMinor(reconcileTarget);
    } catch {
      pushToast('Enter a valid target balance.', 'warning');
      return;
    }
    const { balanceMinor } = calculateAccountBalance(reconcileAccount, transactions);
    const adj = buildReconcileAdjustment(balanceMinor, targetMinor);
    if (adj.deltaMinor === 0) {
      pushToast('Account already matches that balance.', 'default');
      setReconcileAccount(null);
      return;
    }
    await createRecord('transaction', {
      txType: 'reconcile',
      amountMinor: adj.amountMinor,
      accountId: reconcileAccount.id,
      toAccountId: adj.toAccountId,
      category: adj.category,
      merchantOrNote:
        reconcileNote.trim() ||
        `Reconcile from ${formatMinorAmount(balanceMinor, reconcileAccount.currency)} to ${formatMinorAmount(targetMinor, reconcileAccount.currency)}`,
      date: today,
      isRecurringBill: false,
      recurrence: 'none',
    });
    setReconcileAccount(null);
    setReconcileTarget('');
    setReconcileNote('');
    pushToast('Reconciliation adjustment recorded.', 'success');
  };

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    let limitMinor = 0;
    try {
      limitMinor = Math.abs(parseAmountToMinor(budgetLimit));
    } catch {
      limitMinor = 0;
    }
    if (!budgetCat.trim() || limitMinor <= 0) {
      pushToast('Enter a category and positive monthly limit.', 'warning');
      return;
    }
    await createRecord('budget', {
      month: selectedMonth,
      category: budgetCat.trim(),
      limitMinor,
      currency: budgetCurrency.toUpperCase(),
    });
    setBudgetLimit('');
    pushToast('Monthly budget saved.', 'success');
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) {
      pushToast('Enter a goal title.', 'warning');
      return;
    }
    let targetMinor = 0;
    let currentMinor = 0;
    try {
      targetMinor = Math.abs(parseAmountToMinor(goalTarget));
      currentMinor = Math.abs(parseAmountToMinor(goalCurrent || '0'));
    } catch {
      pushToast('Enter valid amounts for target and current balance.', 'warning');
      return;
    }
    if (targetMinor <= 0) {
      pushToast('Target amount must be greater than zero.', 'warning');
      return;
    }
    await createRecord('goal', {
      title: goalTitle.trim(),
      category: goalCategory,
      targetMinor,
      currentMinor,
      currency: primaryCurrency,
      targetDate: goalDate || null,
      notes: '',
      completed: currentMinor >= targetMinor,
    });
    setGoalTitle('');
    setGoalTarget('');
    setGoalCurrent('0');
    setGoalDate('');
    pushToast('Goal created.', 'success');
  };

  const handleGoalAddAmount = async (goal: GoalRecord) => {
    const raw = goalProgressDrafts[goal.id] ?? '';
    let addMinor = 0;
    try {
      addMinor = Math.abs(parseAmountToMinor(raw));
    } catch {
      addMinor = 0;
    }
    if (addMinor <= 0) {
      pushToast('Enter an amount to record.', 'warning');
      return;
    }
    const nextCurrent = (goal.currentMinor ?? 0) + addMinor;
    const completed = goal.targetMinor !== null ? nextCurrent >= goal.targetMinor : goal.completed;
    await updateRecord<GoalRecord>(goal.id, { currentMinor: nextCurrent, completed });
    setGoalProgressDrafts((prev) => ({ ...prev, [goal.id]: '' }));
    pushToast('Progress updated.', 'success');
  };

  const handlePayRecurringBill = async (bill: TransactionRecord) => {
    const nextDate = addMonthsPlain(bill.date, 1);
    await createRecord('transaction', {
      txType: 'expense',
      amountMinor: bill.amountMinor,
      accountId: bill.accountId,
      toAccountId: null,
      category: bill.category,
      merchantOrNote: bill.merchantOrNote,
      date: nextDate > today ? today : nextDate,
      isRecurringBill: true,
      recurrence: bill.recurrence,
    });
    pushToast(`Logged bill "${bill.merchantOrNote}".`, 'success');
  };

  const handleCsvImport = async (rows: CsvImportRow[]) => {
    for (const row of rows) {
      await createRecord('transaction', {
        txType: row.txType,
        amountMinor: row.amountMinor,
        accountId: row.accountId,
        toAccountId: null,
        category: row.category,
        merchantOrNote: row.merchantOrNote,
        date: row.date,
        isRecurringBill: false,
        recurrence: 'none',
      });
    }
    pushToast(`Imported ${rows.length} transaction${rows.length === 1 ? '' : 's'}.`, 'success');
  };

  const handleExportCsv = () => {
    const csv = exportTransactionsToCsv(transactions, accounts);
    triggerDownload(`max-transactions-${today}.csv`, csv, 'text/csv;charset=utf-8');
    pushToast('Exported unencrypted CSV file.', 'default');
  };

  const quickCategories = txType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  // Empty Money screen: show one clear step and hide empty cards
  if (accounts.length === 0 && transactions.length === 0) {
    return (
      <div className="ref-page-container">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '24px 20px' }}>
          <div>
            <h1 className="serif-heading" style={{ fontSize: '1.65rem', lineHeight: 1.2 }}>
              Money
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.94rem', marginTop: 6, lineHeight: 1.5 }}>
              Add your first account (like Cash, Bank, or Card) to start tracking spending and savings.
            </p>
          </div>

          {!accFormOpen ? (
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 48, alignSelf: 'flex-start' }}
              onClick={() => setAccFormOpen(true)}
            >
              <Plus size={16} strokeWidth={1.75} />
              <span>Add your first account</span>
            </button>
          ) : (
            <form onSubmit={handleCreateAccount} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="grid-2">
                <label className="field-group">
                  <span className="field-label">Account name</span>
                  <input
                    className="input"
                    placeholder="Cash, HDFC, Card…"
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    autoFocus
                  />
                </label>
                <label className="field-group">
                  <span className="field-label">Type</span>
                  <select
                    className="select"
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountRecord['type'])}
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </label>
                <label className="field-group">
                  <span className="field-label">Currency</span>
                  <select
                    className="select"
                    value={accCurrency}
                    onChange={(e) => setAccCurrency(e.target.value)}
                  >
                    {CURRENCY_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="field-group">
                  <span className="field-label">Starting balance</span>
                  <input
                    className="input tabular-nums"
                    inputMode="decimal"
                    placeholder="0"
                    value={accOpening}
                    onChange={(e) => setAccOpening(e.target.value)}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="submit" className="btn btn-primary" style={{ minHeight: 44 }}>
                  <Check size={16} />
                  <span>Save account</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ minHeight: 44 }}
                  onClick={() => setAccFormOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ref-page-container">
      {/* Direction B Page Header */}
      <header className="arch-page-header">
        <div className="arch-page-header-left">
          <span className="arch-eyebrow">MAX · MONEY</span>
          <h1 className="arch-page-title">Money</h1>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          style={{ minHeight: 40 }}
          onClick={() => setLogFormOpen((v) => !v)}
        >
          <Plus size={15} strokeWidth={1.75} />
          <span>{logFormOpen ? 'Close' : 'Add'}</span>
        </button>
      </header>

      {/* Sub-tabs */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div className="pill-tabs" role="tablist" aria-label="Money sections">
          {(
            [
              ['overview', 'Overview'],
              ['transactions', `Transactions (${transactions.length})`],
              ['accounts', `Accounts (${accounts.length})`],
              ['budgets', 'Budgets & Bills'],
              ['goals', 'Savings & Debts'],
            ] as Array<[MoneyTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              className={`pill-tab ${subTab === id ? 'active' : ''}`}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Hero Monthly Summary (shown on Overview & Budgets) */}
      {(subTab === 'overview' || subTab === 'budgets') && (
        <section className="card" aria-label="Monthly summary">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div>
              <h2 className="serif-heading" style={{ fontSize: '1.15rem', color: 'var(--text-secondary)' }}>
                {formatMonthLabel(selectedMonth)}
              </h2>
              <div className="money-hero-stat tabular-nums" style={{ marginTop: 4 }}>
                {formatMinorAmount(periodSummary.savingsMinor, primaryCurrency, { showSign: true })}
              </div>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Net savings · {primaryCurrency}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Previous month"
                onClick={() => setSelectedMonth((m) => addMonthsPlain(`${m}-01`, -1).slice(0, 7))}
              >
                <ChevronLeft size={15} strokeWidth={1.5} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Next month"
                onClick={() => setSelectedMonth((m) => addMonthsPlain(`${m}-01`, 1).slice(0, 7))}
              >
                <ChevronRight size={15} strokeWidth={1.5} />
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setLogFormOpen((v) => !v)}
              >
                <Plus size={15} strokeWidth={1.5} />
                <span>{logFormOpen ? 'Close' : 'Add'}</span>
              </button>
            </div>
          </div>

          <div className="money-hero-metrics">
            <div>
              <div className="money-hero-metric-label">Income</div>
              <div className="money-hero-metric-val tabular-nums" style={{ color: 'var(--status-success)' }}>
                {formatMinorAmount(periodSummary.incomeMinor, primaryCurrency)}
              </div>
            </div>
            <div>
              <div className="money-hero-metric-label">Spent</div>
              <div className="money-hero-metric-val tabular-nums" style={{ color: 'var(--terracotta)' }}>
                {formatMinorAmount(periodSummary.expenseMinor, primaryCurrency)}
              </div>
            </div>
            <div>
              <div className="money-hero-metric-label">Rate</div>
              <div className="money-hero-metric-val tabular-nums">
                {periodSummary.savingsRateDisplay}
              </div>
            </div>
          </div>

          {periodSummary.incomeMinor > 0 && (
            <div className="money-ratio-bar" aria-label="Spending ratio">
              <div
                className="money-ratio-fill"
                style={{
                  width: `${Math.min(100, Math.round((periodSummary.expenseMinor / periodSummary.incomeMinor) * 100))}%`,
                }}
              />
            </div>
          )}
        </section>
      )}

      {/* Quiet CSV utility row (collapsed on mobile clutter) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
        {!(subTab === 'overview' || subTab === 'budgets') && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ marginRight: 'auto' }}
            onClick={() => setLogFormOpen((v) => !v)}
          >
            <Plus size={15} strokeWidth={1.5} />
            <span>{logFormOpen ? 'Close' : 'Add'}</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setCsvImportOpen(true)}
        >
          <Upload size={14} strokeWidth={1.5} />
          <span>Import</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={handleExportCsv}
          disabled={transactions.length === 0}
        >
          <Download size={14} strokeWidth={1.5} />
          <span>Export</span>
        </button>
      </div>

      {/* Collapsible 3-Tap Quick Transaction Drawer */}
      {logFormOpen && (
      <section className="card" aria-label="Quick transaction capture">
        <form onSubmit={handleQuickLogTx} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="pill-tabs" role="group" aria-label="Transaction type">
              {(['expense', 'income', 'transfer'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={`pill-tab ${txType === kind ? 'active' : ''}`}
                  onClick={() => {
                    setTxType(kind);
                    if (kind === 'income' && !INCOME_CATEGORIES.includes(txCategory)) {
                      setTxCategory('Salary');
                    } else if (kind === 'expense' && !EXPENSE_CATEGORIES.includes(txCategory)) {
                      setTxCategory('Food');
                    }
                  }}
                >
                  {kind === 'expense' ? 'Expense' : kind === 'income' ? 'Income' : 'Transfer'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="minimal-more-toggle"
              onClick={() => setSmsOpen((v) => !v)}
            >
              <span>{smsOpen ? 'Hide SMS parser' : 'Paste SMS alert'}</span>
            </button>
          </div>

          {smsOpen && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              className="input"
              style={{ flex: 1, minWidth: 220, fontSize: '0.88rem' }}
              placeholder="Paste Bank / UPI SMS alert (e.g. Rs. 450 debited at SWIGGY) to auto-fill..."
              value={alertText}
              onChange={(e) => setAlertText(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const parsed = parseBankAlertText(
                  alertText,
                  settings.autoCategoryRules ?? DEFAULT_AUTO_CATEGORY_RULES
                );
                if (!parsed) {
                  pushToast('Could not detect amount in alert text.', 'warning');
                  return;
                }
                setTxType(parsed.txType);
                setTxAmount((parsed.amountMinor / 100).toFixed(2));
                setTxNote(parsed.merchant);
                setTxCategory(parsed.category);
                setTxDate(parsed.date);
                setAlertText('');
                pushToast(`Parsed ${parsed.category} (${parsed.merchant}) — review & tap Log.`, 'success');
              }}
            >
              Auto-fill
            </button>
          </div>
          )}

          <div className="grid-4" style={{ alignItems: 'end' }}>
            <div className="field-group">
              <label className="field-label" htmlFor="money-quick-amount">
                Amount ({accountMap.get(txAccountId)?.currency ?? primaryCurrency})
              </label>
              <input
                id="money-quick-amount"
                type="text"
                inputMode="decimal"
                className="input tabular-nums"
                placeholder="0.00"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="money-quick-account">
                {txType === 'transfer' ? 'From account' : 'Account'}
              </label>
              <select
                id="money-quick-account"
                className="select"
                value={txAccountId}
                onChange={(e) => setTxAccountId(e.target.value)}
              >
                {accounts.length === 0 ? (
                  <option value="">No accounts yet</option>
                ) : (
                  accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))
                )}
              </select>
            </div>

            {txType === 'transfer' ? (
              <div className="field-group">
                <label className="field-label" htmlFor="money-quick-to-account">
                  To account
                </label>
                <select
                  id="money-quick-to-account"
                  className="select"
                  value={txToAccountId}
                  onChange={(e) => setTxToAccountId(e.target.value)}
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="field-group">
                <label className="field-label" htmlFor="money-quick-note">
                  Merchant or note
                </label>
                <input
                  id="money-quick-note"
                  type="text"
                  className="input"
                  placeholder="Coffee, groceries, rent…"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                />
              </div>
            )}

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="date"
                aria-label="Transaction date"
                className="input"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-accent"
                disabled={savingTx}
                style={{ whiteSpace: 'nowrap' }}
              >
                <Check size={16} />
                <span>Add</span>
              </button>
            </div>
          </div>

          {txType !== 'transfer' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {quickCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`chip ${txCategory === cat ? 'active' : ''}`}
                    onClick={() => setTxCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {txType === 'expense' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    <input
                      type="checkbox"
                      checked={txIsBill}
                      onChange={(e) => setTxIsBill(e.target.checked)}
                    />
                    Recurring bill
                  </label>
                  {txIsBill && (
                    <select
                      aria-label="Bill recurrence"
                      className="select"
                      style={{ width: 'auto', padding: '5px 10px', fontSize: '0.84rem' }}
                      value={txRecurrence}
                      onChange={(e) => setTxRecurrence(e.target.value as RecurrenceFreq)}
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  )}
                </div>
              )}
            </div>
          )}
        </form>
      </section>
      )}

      {/* OVERVIEW TAB */}
      {subTab === 'overview' && (
        <div className="grid-2">
          {/* Accounts Snapshot */}
          <section className="card" aria-label="Accounts snapshot">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div>
                <h3 className="serif-heading" style={{ fontSize: '1.1rem' }}>Accounts</h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {CALCULATED_BALANCE_LABEL}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSubTab('accounts');
                  setAccFormOpen(true);
                }}
              >
                <Plus size={15} />
                <span>Add</span>
              </button>
            </div>

            {accounts.length === 0 ? (
              <div className="empty-state">
                No accounts yet. Add a bank, cash, or card account to track balances.
              </div>
            ) : (
              <div className="row-list">
                {accounts.map((acc) => {
                  const { balanceMinor } = calculateAccountBalance(acc, transactions);
                  return (
                    <div key={acc.id} className="row-item">
                      <div className="row-item-main">
                        <Landmark size={18} style={{ color: 'var(--sage)', marginTop: 2 }} />
                        <div>
                          <div style={{ fontWeight: 600 }}>{acc.name}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                            {acc.type} · {acc.currency}
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="tabular-nums" style={{ fontWeight: 700 }}>
                          {formatMinorAmount(balanceMinor, acc.currency)}
                        </div>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          style={{ fontSize: '0.75rem', padding: '2px 6px', minHeight: 24 }}
                          onClick={() => {
                            setReconcileAccount(acc);
                            setReconcileTarget((balanceMinor / 100).toFixed(2));
                          }}
                        >
                          Reconcile
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {currencyTotals.length > 0 && (
              <div className="card-subtle" style={{ marginTop: 12 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Totals by currency
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {currencyTotals.map((ct) => (
                    <span key={ct.currency} className="badge tabular-nums">
                      {ct.currency}: {formatMinorAmount(ct.totalMinor, ct.currency)}
                    </span>
                  ))}
                  {combinedConvertedTotal !== null && (
                    <span className="badge badge-sage tabular-nums">
                      Combined ({primaryCurrency}): {formatMinorAmount(combinedConvertedTotal, primaryCurrency)}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Budgets Snapshot */}
          <section className="card" aria-label="Category budgets">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <h3 className="serif-heading" style={{ fontSize: '1.1rem' }}>
                Budgets ({formatMonthLabel(selectedMonth)})
              </h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSubTab('budgets')}
              >
                Manage
              </button>
            </div>

            {budgetProgress.length === 0 ? (
              <div className="empty-state">
                No budgets set for {selectedMonth}. Add category limits in Budgets &amp; Bills.
              </div>
            ) : (
              <div className="row-list">
                {budgetProgress.map((item) => (
                  <div key={item.budget.id} className="card-subtle">
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', marginBottom: 6 }}>
                      <strong>{item.budget.category}</strong>
                      <span className="tabular-nums" style={{ color: item.overBudget ? 'var(--terracotta)' : 'var(--text-secondary)' }}>
                        {formatMinorAmount(item.spentMinor, item.budget.currency)} / {formatMinorAmount(item.budget.limitMinor, item.budget.currency)}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-fill ${item.overBudget ? 'over' : ''}`}
                        style={{ width: `${Math.min(100, item.percentUsed)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Overview Recent Transactions */}
      {subTab === 'overview' && (
        <section className="card" aria-label="Month transactions">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h3 className="serif-heading" style={{ fontSize: '1.1rem' }}>
              Transactions in {formatMonthLabel(selectedMonth)}
            </h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSubTab('transactions')}
            >
              View all ({transactions.length})
            </button>
          </div>
          {filteredTransactions.length === 0 ? (
            <div className="empty-state">No transactions recorded in {selectedMonth} yet.</div>
          ) : (
            <TransactionList
              items={filteredTransactions.slice(0, 12)}
              accountMap={accountMap}
              onDelete={(id) => void deleteRecord(id)}
            />
          )}
        </section>
      )}

      {/* ACCOUNTS TAB */}
      {subTab === 'accounts' && (
        <section className="card" aria-label="Accounts management">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 className="serif-heading" style={{ fontSize: '1.25rem' }}>Accounts</h2>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                {CALCULATED_BALANCE_LABEL} · Integer minor units per currency
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setAccFormOpen((v) => !v)}
            >
              <Plus size={16} />
              <span>New account</span>
            </button>
          </div>

          {accFormOpen && (
            <form onSubmit={handleCreateAccount} className="card-subtle" style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="grid-4">
                <div className="field-group">
                  <label className="field-label" htmlFor="acc-name">Name</label>
                  <input
                    id="acc-name"
                    className="input"
                    placeholder="HDFC Checking, Cash…"
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="acc-type">Type</label>
                  <select
                    id="acc-type"
                    className="select"
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountRecord['type'])}
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="acc-curr">Currency</label>
                  <select
                    id="acc-curr"
                    className="select"
                    value={accCurrency}
                    onChange={(e) => setAccCurrency(e.target.value)}
                  >
                    {CURRENCY_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="acc-open">Opening balance</label>
                  <input
                    id="acc-open"
                    type="text"
                    inputMode="decimal"
                    className="input tabular-nums"
                    value={accOpening}
                    onChange={(e) => setAccOpening(e.target.value)}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAccFormOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm">
                  Create account
                </button>
              </div>
            </form>
          )}

          {accounts.length === 0 ? (
            <div className="empty-state">No accounts created yet.</div>
          ) : (
            <div className="row-list">
              {accounts.map((acc) => {
                const { balanceMinor, label } = calculateAccountBalance(acc, transactions);
                return (
                  <div key={acc.id} className="row-item">
                    <div className="row-item-main">
                      <Landmark size={18} style={{ color: 'var(--sage)', marginTop: 2 }} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{acc.name}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {acc.type.toUpperCase()} · {acc.currency} · {label}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <strong className="tabular-nums" style={{ fontSize: '1.05rem' }}>
                        {formatMinorAmount(balanceMinor, acc.currency)}
                      </strong>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setReconcileAccount(acc);
                          setReconcileTarget((balanceMinor / 100).toFixed(2));
                          setReconcileNote('');
                        }}
                      >
                        <Scale size={14} />
                        <span>Reconcile</span>
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label={`Delete ${acc.name}`}
                        onClick={() => void deleteRecord(acc.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Multi-currency totals & optional exchange rate entry */}
          {distinctCurrencies.length > 1 && (
            <div className="card-subtle" style={{ marginTop: 14 }}>
              <strong style={{ fontSize: '0.875rem' }}>
                Exchange rates to {primaryCurrency} (optional)
              </strong>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2, marginBottom: 10 }}>
                Totals stay separated per currency unless you enter an exchange rate.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {distinctCurrencies
                  .filter((c) => c !== primaryCurrency)
                  .map((curr) => (
                    <label key={curr} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                      <span>1 {curr} =</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="input tabular-nums"
                        style={{ width: 92, padding: '6px 8px' }}
                        placeholder="Rate"
                        value={exchangeRates[curr] ?? ''}
                        onChange={(e) =>
                          setExchangeRates((prev) => ({ ...prev, [curr]: e.target.value }))
                        }
                      />
                      <span>{primaryCurrency}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TRANSACTIONS TAB */}
      {subTab === 'transactions' && (
        <section className="card" aria-label="All transactions">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <input
              type="search"
              className="input"
              style={{ flex: '1 1 220px' }}
              placeholder="Search merchant, category, date…"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
            />
            <select
              aria-label="Filter by account"
              className="select"
              style={{ width: 'auto', minWidth: 160 }}
              value={txFilterAccount}
              onChange={(e) => setTxFilterAccount(e.target.value)}
            >
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter by type"
              className="select"
              style={{ width: 'auto', minWidth: 140 }}
              value={txFilterType}
              onChange={(e) => setTxFilterType(e.target.value)}
            >
              <option value="all">All types</option>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
              <option value="reconcile">Reconcile</option>
            </select>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="empty-state">No matching transactions.</div>
          ) : (
            <TransactionList
              items={filteredTransactions}
              accountMap={accountMap}
              onDelete={(id) => void deleteRecord(id)}
            />
          )}
        </section>
      )}

      {/* BUDGETS & BILLS TAB */}
      {subTab === 'budgets' && (
        <div className="grid-2">
          <section className="card" aria-label="Monthly category budgets">
            <h3 className="serif-heading" style={{ fontSize: '1.15rem', marginBottom: 12 }}>
              Category Budgets · {selectedMonth}
            </h3>
            <form onSubmit={handleCreateBudget} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              <input
                type="text"
                className="input"
                style={{ flex: '1 1 130px' }}
                placeholder="Category (e.g. Food)"
                value={budgetCat}
                onChange={(e) => setBudgetCat(e.target.value)}
              />
              <input
                type="text"
                inputMode="decimal"
                className="input tabular-nums"
                style={{ width: 110 }}
                placeholder="Limit"
                value={budgetLimit}
                onChange={(e) => setBudgetLimit(e.target.value)}
              />
              <select
                aria-label="Budget currency"
                className="select"
                style={{ width: 88 }}
                value={budgetCurrency}
                onChange={(e) => setBudgetCurrency(e.target.value)}
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={15} />
                <span>Set</span>
              </button>
            </form>

            {budgetProgress.length === 0 ? (
              <div className="empty-state">No category budgets for {selectedMonth}.</div>
            ) : (
              <div className="row-list">
                {budgetProgress.map((item) => (
                  <div key={item.budget.id} className="card-subtle">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <strong>{item.budget.category}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="tabular-nums" style={{ fontSize: '0.84rem', color: item.overBudget ? 'var(--terracotta)' : 'var(--text-secondary)' }}>
                          {formatMinorAmount(item.spentMinor, item.budget.currency)} / {formatMinorAmount(item.budget.limitMinor, item.budget.currency)} ({item.percentUsed}%)
                        </span>
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Delete ${item.budget.category} budget`}
                          onClick={() => void deleteRecord(item.budget.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-fill ${item.overBudget ? 'over' : ''}`}
                        style={{ width: `${Math.min(100, item.percentUsed)}%` }}
                      />
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 6 }}>
                      {item.overBudget
                        ? `Over by ${formatMinorAmount(Math.abs(item.remainingMinor), item.budget.currency)}`
                        : `${formatMinorAmount(item.remainingMinor, item.budget.currency)} remaining`}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card" aria-label="Recurring bills">
            <h3 className="serif-heading" style={{ fontSize: '1.15rem', marginBottom: 6 }}>
              Recurring Bills
            </h3>
            <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: 12 }}>
              Mark any expense as a recurring bill in Quick Capture to track it here.
            </p>
            {recurringBills.length === 0 ? (
              <div className="empty-state">No recurring bills yet.</div>
            ) : (
              <div className="row-list">
                {recurringBills.map((bill) => {
                  const acc = accountMap.get(bill.accountId);
                  return (
                    <div key={bill.id} className="row-item">
                      <div className="row-item-main">
                        <Repeat size={16} style={{ color: 'var(--terracotta)', marginTop: 3 }} />
                        <div>
                          <div style={{ fontWeight: 600 }}>{bill.merchantOrNote}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                            {bill.category} · {bill.recurrence} · Last logged {bill.date}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong className="tabular-nums">
                          {formatMinorAmount(bill.amountMinor, acc?.currency ?? primaryCurrency)}
                        </strong>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handlePayRecurringBill(bill)}
                        >
                          <RefreshCw size={13} />
                          <span>Log again</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SAVINGS & DEBTS TAB */}
      {subTab === 'goals' && (
        <section className="card" aria-label="Savings goals and debts">
          <h2 className="serif-heading" style={{ fontSize: '1.2rem', marginBottom: 12 }}>
            Savings Goals &amp; Debts
          </h2>
          <form onSubmit={handleCreateGoal} className="card-subtle" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="grid-4">
              <div className="field-group">
                <label className="field-label" htmlFor="mg-title">Goal or debt name</label>
                <input
                  id="mg-title"
                  className="input"
                  placeholder="Emergency fund, Car loan…"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="mg-type">Kind</label>
                <select
                  id="mg-type"
                  className="select"
                  value={goalCategory}
                  onChange={(e) => setGoalCategory(e.target.value as 'savings' | 'debt')}
                >
                  <option value="savings">Savings Goal</option>
                  <option value="debt">Debt Payoff</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="mg-target">Target ({primaryCurrency})</label>
                <input
                  id="mg-target"
                  type="text"
                  inputMode="decimal"
                  className="input tabular-nums"
                  placeholder="100000"
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="mg-current">Current / Paid</label>
                <input
                  id="mg-current"
                  type="text"
                  inputMode="decimal"
                  className="input tabular-nums"
                  value={goalCurrent}
                  onChange={(e) => setGoalCurrent(e.target.value)}
                />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <input
                type="date"
                aria-label="Target date"
                className="input"
                style={{ width: 'auto' }}
                value={goalDate}
                onChange={(e) => setGoalDate(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={15} />
                <span>Add goal</span>
              </button>
            </div>
          </form>

          {moneyGoals.length === 0 ? (
            <div className="empty-state">No savings goals or debt trackers yet.</div>
          ) : (
            <div className="row-list">
              {moneyGoals.map((goal) => {
                const target = goal.targetMinor ?? 0;
                const current = goal.currentMinor ?? 0;
                const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
                return (
                  <div key={goal.id} className="card-subtle">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Target size={16} style={{ color: goal.category === 'debt' ? 'var(--terracotta)' : 'var(--sage)' }} />
                        <strong>{goal.title}</strong>
                        <span className={`badge ${goal.category === 'debt' ? 'badge-terracotta' : 'badge-sage'}`}>
                          {goal.category === 'debt' ? 'Debt payoff' : 'Savings'}
                        </span>
                        {goal.completed && <span className="badge badge-sage">Completed</span>}
                      </div>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label={`Delete ${goal.title}`}
                        onClick={() => void deleteRecord(goal.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="progress-track" style={{ marginBottom: 8 }}>
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular-nums" style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        {formatMinorAmount(current, goal.currency)} of {formatMinorAmount(target, goal.currency)} ({pct}%)
                        {goal.targetDate ? ` · Target ${goal.targetDate}` : ''}
                      </span>

                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="input tabular-nums"
                          style={{ width: 110, padding: '5px 8px', fontSize: '0.875rem' }}
                          placeholder="Add amount"
                          value={goalProgressDrafts[goal.id] ?? ''}
                          onChange={(e) =>
                            setGoalProgressDrafts((prev) => ({ ...prev, [goal.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleGoalAddAmount(goal)}
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Reconcile Account Modal */}
      {reconcileAccount && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="reconcile-title">
          <div className="modal-dialog">
            <div className="modal-header">
              <h2 id="reconcile-title" className="serif-heading" style={{ fontSize: '1.15rem' }}>
                Reconcile · {reconcileAccount.name}
              </h2>
              <button type="button" className="btn-icon" onClick={() => setReconcileAccount(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleReconcileSubmit}>
              <div className="modal-body">
                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  Reconciling records a visible adjustment transaction instead of silently editing past transactions.
                </p>
                <div className="field-group">
                  <label className="field-label" htmlFor="reconcile-target">
                    Actual statement / cash balance ({reconcileAccount.currency})
                  </label>
                  <input
                    id="reconcile-target"
                    type="text"
                    inputMode="decimal"
                    className="input tabular-nums"
                    value={reconcileTarget}
                    onChange={(e) => setReconcileTarget(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="reconcile-note">Note (optional)</label>
                  <input
                    id="reconcile-note"
                    type="text"
                    className="input"
                    placeholder="Bank statement match"
                    value={reconcileNote}
                    onChange={(e) => setReconcileNote(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setReconcileAccount(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Record adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      <CsvImportModal
        open={csvImportOpen}
        accounts={accounts}
        existingTransactions={transactions}
        defaultAccountId={txAccountId}
        onClose={() => setCsvImportOpen(false)}
        onImport={handleCsvImport}
      />
    </div>
  );
};

interface TransactionListProps {
  items: TransactionRecord[];
  accountMap: Map<string, AccountRecord>;
  onDelete: (id: string) => void;
}

const TransactionList: React.FC<TransactionListProps> = ({ items, accountMap, onDelete }) => {
  return (
    <div className="row-list">
      {items.map((tx) => {
        const acc = accountMap.get(tx.accountId);
        const toAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined;
        const curr = acc?.currency ?? 'INR';
        const isInc = tx.txType === 'income';
        const isTransfer = tx.txType === 'transfer';
        const isRec = tx.txType === 'reconcile';
        const recDec = isRec && isReconcileDecrease(tx);

        const sign = isTransfer
          ? ''
          : isInc || (isRec && !recDec)
            ? '+'
            : '-';

        const amtColor = isTransfer
          ? 'var(--text-secondary)'
          : isInc || (isRec && !recDec)
            ? 'var(--sage)'
            : 'var(--terracotta)';

        return (
          <div key={tx.id} className="row-item">
            <div className="row-item-main">
              {isTransfer ? (
                <ArrowLeftRight size={16} style={{ color: 'var(--status-info)', marginTop: 3 }} />
              ) : isRec ? (
                <Scale size={16} style={{ color: 'var(--text-muted)', marginTop: 3 }} />
              ) : null}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>
                  {tx.merchantOrNote || tx.category}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {tx.date} · {tx.category} · {acc?.name ?? 'Account'}
                  {isTransfer && toAcc ? ` → ${toAcc.name}` : ''}
                  {tx.isRecurringBill ? ' · Recurring bill' : ''}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <strong className="tabular-nums" style={{ color: amtColor }}>
                {sign}{formatMinorAmount(Math.abs(tx.amountMinor), curr)}
              </strong>
              <button
                type="button"
                className="btn-icon"
                aria-label="Delete transaction"
                onClick={() => onDelete(tx.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
