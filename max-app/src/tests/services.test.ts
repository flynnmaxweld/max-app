import { describe, expect, it } from 'vitest';
import {
  addDaysPlain,
  addMonthsPlain,
  buildRecurringOccurrenceId,
  createNextTaskOccurrence,
  expandRecurringOccurrences,
} from '../services/dates';
import {
  exportAllToJson,
  exportTransactionsToCsv,
  exportWritingToMarkdown,
  previewCsvTransactionImport,
} from '../services/exporters';
import {
  CALCULATED_BALANCE_LABEL,
  buildReconcileAdjustment,
  calculateAccountBalance,
  calculatePeriodSummary,
  parseAmountToMinor,
} from '../services/money';
import { exportEventsToIcs, findMissedReminders } from '../services/reminders';
import { SearchIndex } from '../services/searchIndex';
import type {
  AccountRecord,
  EventRecord,
  JournalRecord,
  NoteRecord,
  TaskRecord,
  TransactionRecord,
} from '../types/domain';

const baseMeta = {
  deleted: false,
  revision: 1,
  clock: 1,
  updatedBy: 'dev-1',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  tags: [],
  links: [],
  conflicts: [],
};

describe('money service', () => {
  it('parses integer minor units without floating point drift and excludes transfers from income/expense', () => {
    expect(parseAmountToMinor('19.99')).toBe(1999);
    expect(parseAmountToMinor('1,234.5')).toBe(123450);
    expect(parseAmountToMinor('₹500')).toBe(50000);

    const bank: AccountRecord = {
      ...baseMeta,
      id: 'acc-bank',
      kind: 'account',
      name: 'Main Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000, // 1000.00
    };
    const cash: AccountRecord = {
      ...baseMeta,
      id: 'acc-cash',
      kind: 'account',
      name: 'Wallet',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 10000, // 100.00
    };

    const txs: TransactionRecord[] = [
      {
        ...baseMeta,
        id: 'tx-inc',
        kind: 'transaction',
        txType: 'income',
        amountMinor: 200000,
        accountId: 'acc-bank',
        toAccountId: null,
        category: 'Salary',
        merchantOrNote: 'Payroll',
        date: '2026-12-05',
        isRecurringBill: false,
        recurrence: 'none',
      },
      {
        ...baseMeta,
        id: 'tx-exp',
        kind: 'transaction',
        txType: 'expense',
        amountMinor: 50000,
        accountId: 'acc-bank',
        toAccountId: null,
        category: 'Groceries',
        merchantOrNote: 'Supermarket',
        date: '2026-12-06',
        isRecurringBill: false,
        recurrence: 'none',
      },
      {
        ...baseMeta,
        id: 'tx-xfer',
        kind: 'transaction',
        txType: 'transfer',
        amountMinor: 25000,
        accountId: 'acc-bank',
        toAccountId: 'acc-cash',
        category: 'Transfer',
        merchantOrNote: 'ATM withdrawal',
        date: '2026-12-07',
        isRecurringBill: false,
        recurrence: 'none',
      },
    ];

    const bankBal = calculateAccountBalance(bank, txs);
    expect(bankBal.balanceMinor).toBe(225000); // 100000 + 200000 - 50000 - 25000
    expect(bankBal.label).toBe(CALCULATED_BALANCE_LABEL);

    const cashBal = calculateAccountBalance(cash, txs);
    expect(cashBal.balanceMinor).toBe(35000); // 10000 + 25000

    // Reconcile down to 220000 (-5000 adjustment)
    const adj = buildReconcileAdjustment(bankBal.balanceMinor, 220000);
    txs.push({
      ...baseMeta,
      id: 'tx-rec',
      kind: 'transaction',
      txType: 'reconcile',
      amountMinor: adj.amountMinor,
      accountId: 'acc-bank',
      toAccountId: adj.toAccountId,
      category: adj.category,
      merchantOrNote: 'Statement check',
      date: '2026-12-08',
      isRecurringBill: false,
      recurrence: 'none',
    });
    expect(calculateAccountBalance(bank, txs).balanceMinor).toBe(220000);

    const summary = calculatePeriodSummary(txs, {
      month: '2026-12',
      currency: 'INR',
      accounts: [bank, cash],
    });
    expect(summary.incomeMinor).toBe(200000);
    expect(summary.expenseMinor).toBe(50000);
    expect(summary.savingsMinor).toBe(150000);
    expect(summary.savingsRateDisplay).toBe('75.0%');

    // Savings rate returns '—' when income is zero
    const zeroIncome = calculatePeriodSummary([txs[1]], { month: '2026-12' });
    expect(zeroIncome.savingsRate).toBeNull();
    expect(zeroIncome.savingsRateDisplay).toBe('—');
  });
});

describe('dates, reminders, exporters & searchIndex services', () => {
  it('computes plain calendar dates and deterministic recurring occurrence IDs', () => {
    expect(addDaysPlain('2026-12-30', 3)).toBe('2027-01-02');
    expect(addMonthsPlain('2026-01-31', 1)).toBe('2026-02-28');
    expect(buildRecurringOccurrenceId('rule-rent', '2027-01-01')).toBe('rule-rent:2027-01-01');

    const occs = expandRecurringOccurrences('2026-12-01', 'weekly', '2026-12-01', '2026-12-22');
    expect(occs).toEqual(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22']);

    const recurringTask: TaskRecord = {
      ...baseMeta,
      id: 'rule-water',
      kind: 'task',
      title: 'Water plants',
      notes: '',
      done: true,
      inbox: false,
      dueDate: '2026-12-30',
      priority: 'low',
      subtasks: [],
      recurrence: 'weekly',
      projectId: null,
      reminderTime: null,
    };
    const next = createNextTaskOccurrence(recurringTask, 'dev-1');
    expect(next?.id).toBe('rule-water:2027-01-06');
    expect(next?.dueDate).toBe('2027-01-06');
    expect(next?.done).toBe(false);
  });

  it('exports valid RFC 5545 .ics and detects missed reminders', () => {
    const ev: EventRecord = {
      ...baseMeta,
      id: 'ev-1',
      kind: 'event',
      title: 'Dentist, Checkup; Room 2',
      notes: 'Bring X-rays\nArrive early',
      startInstant: '2026-12-30T10:00:00.000Z',
      endInstant: '2026-12-30T10:45:00.000Z',
      timeZone: 'Asia/Kolkata',
      allDay: false,
      location: 'Clinic',
      reminderMinutesBefore: 15,
      recurrence: 'none',
    };

    const ics = exportEventsToIcs([ev], [], new Date('2026-12-30T08:00:00.000Z'));
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('SUMMARY:Dentist\\, Checkup\\; Room 2');
    expect(ics).toContain('UID:ev-1@max.local');
    expect(ics).toContain('END:VCALENDAR\r\n');

    const missed = findMissedReminders(
      [],
      [ev],
      '2026-12-30T09:00:00.000Z',
      new Date('2026-12-30T10:00:00.000Z')
    );
    expect(missed).toHaveLength(1);
    expect(missed[0].recordId).toBe('ev-1');
  });

  it('exports JSON/CSV/Markdown and previews CSV import with duplicate detection', () => {
    const acc: AccountRecord = {
      ...baseMeta,
      id: 'acc-1',
      kind: 'account',
      name: 'Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0,
    };
    const existingTx: TransactionRecord = {
      ...baseMeta,
      id: 'tx-1',
      kind: 'transaction',
      txType: 'expense',
      amountMinor: 45000,
      accountId: 'acc-1',
      toAccountId: null,
      category: 'Food',
      merchantOrNote: 'Cafe Mocha',
      date: '2026-12-28',
      isRecurringBill: false,
      recurrence: 'none',
    };

    const csvOut = exportTransactionsToCsv([existingTx], [acc]);
    expect(csvOut).toContain('2026-12-28,expense,450.00,INR,Bank,,Food,Cafe Mocha');

    const note: NoteRecord = {
      ...baseMeta,
      id: 'note-1',
      kind: 'note',
      title: 'Reading List',
      parentId: null,
      contentHtml: '<p>Dune</p>',
      contentText: 'Dune',
      yjsUpdateB64: null,
      pinned: true,
    };
    const journal: JournalRecord = {
      ...baseMeta,
      id: 'j-1',
      kind: 'journal',
      date: '2026-12-30',
      prompt: 'One win today?',
      mood: 'calm',
      contentHtml: '<p>Shipped tests</p>',
      contentText: 'Shipped tests',
      yjsUpdateB64: null,
    };

    const mdFiles = exportWritingToMarkdown([note], [journal]);
    expect(mdFiles).toHaveLength(2);
    expect(mdFiles[0].content).toContain('# Reading List');
    expect(mdFiles[1].filename).toBe('journal/2026-12-30.md');
    expect(exportAllToJson([acc, existingTx, note])).toContain('UNENCRYPTED EXPORT');

    const importCsv = [
      'Date,Merchant,Amount,Category,Type',
      '2026-12-28,Cafe Mocha,450.00,Food,expense',
      '29/12/2026,Metro Card,200.00,Transport,expense',
      '29/12/2026,Metro Card,200.00,Transport,expense',
      'bad-date,Broken,10.00,Misc,expense',
    ].join('\n');

    const preview = previewCsvTransactionImport(
      importCsv,
      {
        dateColumn: 0,
        merchantColumn: 1,
        amountColumn: 2,
        categoryColumn: 3,
        typeColumn: 4,
      },
      [existingTx],
      'acc-1'
    );

    expect(preview.validCount).toBe(1);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.errorCount).toBe(1);
    expect(preview.rows[0].isDuplicate).toBe(true);
    expect(preview.rows[1].date).toBe('2026-12-29');
    expect(preview.rows[1].amountMinor).toBe(20000);
    expect(preview.rows[2].isDuplicate).toBe(true);
  });

  it('indexes and searches records quickly and clears completely on lock', () => {
    const index = new SearchIndex();
    const records: TaskRecord[] = [];
    for (let i = 0; i < 5000; i++) {
      records.push({
        ...baseMeta,
        id: `task-${i}`,
        kind: 'task',
        title: i === 4242 ? 'Renew passport appointment' : `Routine chore ${i}`,
        notes: 'Personal item',
        done: false,
        inbox: false,
        dueDate: null,
        priority: 'medium',
        subtasks: [],
        recurrence: 'none',
        projectId: null,
        reminderTime: null,
        tags: i === 4242 ? ['travel'] : ['daily'],
      });
    }
    index.rebuild(records);
    expect(index.size()).toBe(5000);

    const t0 = performance.now();
    const hits = index.search('passport', { kind: 'task', tag: 'travel' });
    const elapsed = performance.now() - t0;

    expect(hits).toHaveLength(1);
    expect(hits[0].record.id).toBe('task-4242');
    expect(elapsed).toBeLessThan(100);

    index.clear();
    expect(index.size()).toBe(0);
    expect(index.search('passport')).toHaveLength(0);
  });
});
