import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  Printer,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import {
  addDaysPlain,
  addMonthsPlain,
  currentPlainMonth,
  todayPlainDate,
} from '../../services/dates';
import { calculatePeriodSummary, formatMinorAmount } from '../../services/money';

type ReviewMode = 'weekly' | 'monthly';

function startOfWeekMonday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  return addDaysPlain(dateStr, -dow);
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

export const ReviewReportModal: React.FC = () => {
  const {
    reviewReportOpen,
    setReviewReportOpen,
    tasks,
    events,
    accounts,
    transactions,
    notes,
    journals,
    projects,
    habits,
    goals,
    settings,
  } = useApp();

  const today = todayPlainDate();
  const [mode, setMode] = useState<ReviewMode>('weekly');
  const [weekStart, setWeekStart] = useState<string>(startOfWeekMonday(today));
  const [month, setMonth] = useState<string>(currentPlainMonth());

  const range = useMemo(() => {
    if (mode === 'weekly') {
      const end = addDaysPlain(weekStart, 6);
      return {
        start: weekStart,
        end,
        label: `Week of ${weekStart} – ${end}`,
      };
    }
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      start: `${month}-01`,
      end: `${month}-${String(daysInMonth).padStart(2, '0')}`,
      label: formatMonthLabel(month),
    };
  }, [mode, weekStart, month]);

  const currency = (settings.defaultCurrency || 'INR').toUpperCase();

  const reportData = useMemo(() => {
    const inRange = (dateStr: string | null | undefined) =>
      Boolean(dateStr && dateStr >= range.start && dateStr <= range.end);

    const completedTasks = tasks.filter(
      (t) => t.done && (inRange(t.dueDate) || inRange(t.updatedAt.slice(0, 10))),
    );
    const openDueTasks = tasks.filter((t) => !t.done && inRange(t.dueDate));

    const periodEvents = events.filter((ev) => {
      const d = ev.startInstant.slice(0, 10);
      return d >= range.start && d <= range.end;
    });

    const periodTransactions = transactions.filter((tx) => inRange(tx.date));
    const moneySummary = calculatePeriodSummary(periodTransactions, {
      currency,
      accounts,
    });

    const categorySpend = new Map<string, number>();
    for (const tx of periodTransactions) {
      if (tx.txType !== 'expense') continue;
      const acc = accounts.find((a) => a.id === tx.accountId);
      if (acc && acc.currency.toUpperCase() !== currency) continue;
      categorySpend.set(
        tx.category,
        (categorySpend.get(tx.category) ?? 0) + Math.abs(tx.amountMinor),
      );
    }
    const topCategories = Array.from(categorySpend.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    const periodJournals = journals
      .filter((j) => inRange(j.date))
      .sort((a, b) => a.date.localeCompare(b.date));

    const periodNotes = notes.filter((n) => inRange(n.updatedAt.slice(0, 10)));

    const habitStats = habits.map((h) => {
      const checkins = h.completedDates.filter((d) => inRange(d)).length;
      return { habit: h, checkins };
    });

    const activeProjects = projects.filter((p) => p.status === 'active');
    const activeGoals = goals.filter((g) => !g.completed);

    return {
      completedTasks,
      openDueTasks,
      periodEvents,
      moneySummary,
      topCategories,
      periodJournals,
      periodNotes,
      habitStats,
      activeProjects,
      activeGoals,
    };
  }, [range, tasks, events, transactions, accounts, currency, journals, notes, habits, projects, goals]);

  if (!reviewReportOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="review-report-title">
      <div className="modal-dialog modal-lg">
        <div className="modal-header no-print">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileBarChart2 size={18} style={{ color: 'var(--sage)' }} />
            <h2 id="review-report-title" className="serif-heading" style={{ fontSize: '1.2rem' }}>
              Review &amp; Printable Report
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={() => setReviewReportOpen(false)}
            aria-label="Close review report"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body printable-report">
          {/* Period Controls (hidden when printing) */}
          <div className="no-print" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div className="pill-tabs">
              <button
                type="button"
                className={`pill-tab ${mode === 'weekly' ? 'active' : ''}`}
                onClick={() => setMode('weekly')}
              >
                Weekly Review
              </button>
              <button
                type="button"
                className={`pill-tab ${mode === 'monthly' ? 'active' : ''}`}
                onClick={() => setMode('monthly')}
              >
                Monthly Review
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Previous period"
                onClick={() => {
                  if (mode === 'weekly') setWeekStart((w) => addDaysPlain(w, -7));
                  else setMonth((m) => addMonthsPlain(`${m}-01`, -1).slice(0, 7));
                }}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setWeekStart(startOfWeekMonday(today));
                  setMonth(currentPlainMonth());
                }}
              >
                Current
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Next period"
                onClick={() => {
                  if (mode === 'weekly') setWeekStart((w) => addDaysPlain(w, 7));
                  else setMonth((m) => addMonthsPlain(`${m}-01`, 1).slice(0, 7));
                }}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          {/* Printable Header */}
          <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 10 }}>
            <h1 className="serif-heading" style={{ fontSize: '1.6rem' }}>
              MAX {mode === 'weekly' ? 'Weekly' : 'Monthly'} Review
            </h1>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              {range.label} · Generated {today}
            </p>
          </div>

          {/* Money Summary */}
          <section className="card">
            <h3 className="serif-heading" style={{ fontSize: '1.1rem', marginBottom: 10 }}>
              Money ({currency})
            </h3>
            <div className="grid-4">
              <div className="card-subtle">
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Income</div>
                <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                  {formatMinorAmount(reportData.moneySummary.incomeMinor, currency)}
                </strong>
              </div>
              <div className="card-subtle">
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Expenses</div>
                <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                  {formatMinorAmount(reportData.moneySummary.expenseMinor, currency)}
                </strong>
              </div>
              <div className="card-subtle">
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Savings</div>
                <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                  {formatMinorAmount(reportData.moneySummary.savingsMinor, currency, { showSign: true })}
                </strong>
              </div>
              <div className="card-subtle">
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Savings rate</div>
                <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                  {reportData.moneySummary.savingsRateDisplay}
                </strong>
              </div>
            </div>

            {reportData.topCategories.length > 0 && (
              <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {reportData.topCategories.map(([cat, amt]) => (
                  <span key={cat} className="badge tabular-nums">
                    {cat}: {formatMinorAmount(amt, currency)}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Tasks & Habits */}
          <div className="grid-2">
            <section className="card">
              <h3 className="serif-heading" style={{ fontSize: '1.1rem', marginBottom: 8 }}>
                Tasks &amp; Events
              </h3>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
                Completed: <strong>{reportData.completedTasks.length}</strong> · Open in period:{' '}
                <strong>{reportData.openDueTasks.length}</strong> · Events:{' '}
                <strong>{reportData.periodEvents.length}</strong>
              </p>
              {reportData.completedTasks.slice(0, 8).map((t) => (
                <div key={t.id} style={{ fontSize: '0.84rem', padding: '3px 0' }}>
                  ✓ {t.title}
                </div>
              ))}
            </section>

            <section className="card">
              <h3 className="serif-heading" style={{ fontSize: '1.1rem', marginBottom: 8 }}>
                Habits (Check-ins)
              </h3>
              {reportData.habitStats.length === 0 ? (
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No habits tracked.</p>
              ) : (
                reportData.habitStats.map(({ habit, checkins }) => (
                  <div key={habit.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', padding: '4px 0' }}>
                    <span>{habit.title}</span>
                    <span className="tabular-nums badge badge-sage">{checkins} check-in{checkins === 1 ? '' : 's'}</span>
                  </div>
                ))
              )}
            </section>
          </div>

          {/* Writing & Goals */}
          <div className="grid-2">
            <section className="card">
              <h3 className="serif-heading" style={{ fontSize: '1.1rem', marginBottom: 8 }}>
                Journal &amp; Notes
              </h3>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
                {reportData.periodJournals.length} journal entr{reportData.periodJournals.length === 1 ? 'y' : 'ies'} ·{' '}
                {reportData.periodNotes.length} updated note{reportData.periodNotes.length === 1 ? '' : 's'}
              </p>
              {reportData.periodJournals.map((j) => (
                <div key={j.id} style={{ fontSize: '0.84rem', padding: '4px 0', borderTop: '1px solid var(--border-subtle)' }}>
                  <strong>{j.date}</strong> {j.mood ? `(${j.mood})` : ''} — {j.contentText.slice(0, 90) || 'No text'}
                </div>
              ))}
            </section>

            <section className="card">
              <h3 className="serif-heading" style={{ fontSize: '1.1rem', marginBottom: 8 }}>
                Projects &amp; Goals
              </h3>
              {reportData.activeProjects.length === 0 && reportData.activeGoals.length === 0 ? (
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No active projects or goals.</p>
              ) : (
                <>
                  {reportData.activeProjects.map((p) => {
                    const doneM = p.milestones.filter((m) => m.done).length;
                    return (
                      <div key={p.id} style={{ fontSize: '0.84rem', padding: '3px 0' }}>
                        <strong>{p.title}</strong> ({doneM}/{p.milestones.length} milestones)
                      </div>
                    );
                  })}
                  {reportData.activeGoals.map((g) => (
                    <div key={g.id} style={{ fontSize: '0.84rem', padding: '3px 0' }}>
                      {g.title}
                      {g.targetMinor !== null && g.currentMinor !== null
                        ? ` — ${formatMinorAmount(g.currentMinor, g.currency)} / ${formatMinorAmount(g.targetMinor, g.currency)}`
                        : ''}
                    </div>
                  ))}
                </>
              )}
            </section>
          </div>
        </div>

        <div className="modal-footer no-print">
          <button type="button" className="btn btn-secondary" onClick={() => setReviewReportOpen(false)}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.print()}
          >
            <Printer size={16} />
            <span>Print / Save as PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
};
