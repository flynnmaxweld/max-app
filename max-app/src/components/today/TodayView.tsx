import React, { useMemo } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { SwipeRow } from '../common/SwipeRow';

function todayPlainDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatCompactCurrency(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
    }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(0)}`;
  }
}

export const TodayView: React.FC = () => {
  const {
    tasks,
    habits,
    events,
    transactions,
    accounts,
    settings,
    conflicts,
    toggleTaskDone,
    deleteRecord,
    toggleHabitDate,
    setActiveTab,
    navigateToRecord,
    openQuickAdd,
    setConflictModalOpen,
    missedReminders,
    dismissMissedReminders,
  } = useApp();

  const today = todayPlainDate();

  const overdueTasks = useMemo(
    () => tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today),
    [tasks, today],
  );

  const dueTodayOpen = useMemo(
    () => tasks.filter((t) => !t.done && t.dueDate === today),
    [tasks, today],
  );

  const dueTodayDone = useMemo(
    () => tasks.filter((t) => t.done && t.dueDate === today),
    [tasks, today],
  );

  const allTodayTasks = useMemo(
    () => [...overdueTasks, ...dueTodayOpen, ...dueTodayDone],
    [overdueTasks, dueTodayOpen, dueTodayDone],
  );

  const totalCount = allTodayTasks.length;
  const doneCount = dueTodayDone.length;
  const remainingCount = overdueTasks.length + dueTodayOpen.length;
  const pct = totalCount > 0 ? doneCount / totalCount : 0;

  const weekday = new Date().getDay();
  const dueHabits = useMemo(
    () =>
      habits.filter(
        (h) => h.cadence === 'daily' || (h.cadence === 'weekdays' && weekday > 0 && weekday < 6),
      ),
    [habits, weekday],
  );

  const todayEvents = useMemo(
    () =>
      events
        .filter((e) => new Date(e.startInstant).toDateString() === new Date().toDateString())
        .sort((a, b) => a.startInstant.localeCompare(b.startInstant)),
    [events],
  );

  const upcomingEvents = useMemo(() => {
    if (todayEvents.length > 0) return [];
    const nowMs = Date.now();
    return events
      .filter((e) => new Date(e.startInstant).getTime() >= nowMs)
      .sort((a, b) => a.startInstant.localeCompare(b.startInstant))
      .slice(0, 2);
  }, [events, todayEvents.length]);

  const currency = settings.defaultCurrency || 'INR';
  const sameCurrency = useMemo(
    () => new Set(accounts.filter((a) => a.currency === currency).map((a) => a.id)),
    [accounts, currency],
  );

  const todayExpenseTxs = useMemo(
    () =>
      transactions.filter(
        (t) => t.txType === 'expense' && t.date === today && sameCurrency.has(t.accountId),
      ),
    [transactions, today, sameCurrency],
  );

  const spentMinor = useMemo(
    () => todayExpenseTxs.reduce((sum, t) => sum + t.amountMinor, 0),
    [todayExpenseTxs],
  );

  // SVG progress ring geometry
  const ringSize = 84;
  const stroke = 6.5;
  const radius = (ringSize - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct);

  return (
    <div className="arch-today">
      {/* Header: tracked eyebrow + crisp Newsreader greeting */}
      <header className="arch-header">
        <span className="arch-eyebrow">MAX · TODAY</span>
        <h1 className="serif-heading arch-greeting">
          {greetingForHour(new Date().getHours())}
        </h1>
      </header>

      {/* Banners (only when needed) */}
      {missedReminders.length > 0 && (
        <section className="notice-banner warning" aria-label="Missed reminders">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
              {missedReminders.length} missed reminder{missedReminders.length > 1 ? 's' : ''}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              {missedReminders.slice(0, 2).map((m) => m.title).join(' · ')}
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={dismissMissedReminders}>
            Dismiss
          </button>
        </section>
      )}

      {conflicts.length > 0 && (
        <section className="notice-banner danger" aria-label="Sync conflicts">
          <div style={{ flex: 1 }}>
            <strong>{conflicts.length} sync conflict{conflicts.length > 1 ? 's' : ''}</strong> — both edits kept safely.
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setConflictModalOpen(true)}
          >
            Review
          </button>
        </section>
      )}

      {/* Bento-lite 2-column summary tiles */}
      <div className="arch-tiles">
        <button
          type="button"
          className="arch-tile"
          onClick={() => setActiveTab('plan')}
          aria-label={`Tasks: ${doneCount} of ${totalCount} done`}
        >
          <span className="arch-card-label">TASKS</span>
          <div className="arch-ring-wrap">
            <svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`} aria-hidden="true">
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke="#262626"
                strokeWidth={stroke}
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke="#D97757"
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
                style={{ transition: 'stroke-dashoffset 420ms var(--ease-out)' }}
              />
            </svg>
            <span className="arch-ring-text tabular-nums">
              <strong>{doneCount}</strong>
              <span className="arch-ring-denom">/{totalCount}</span>
            </span>
          </div>
          <span className="arch-tile-sub tabular-nums">
            {totalCount === 0
              ? 'No tasks yet'
              : remainingCount === 0
                ? 'All done'
                : `${remainingCount} remaining`}
          </span>
        </button>

        <button
          type="button"
          className="arch-tile"
          onClick={() => setActiveTab('money')}
          aria-label={`Spent today: ${formatCompactCurrency(spentMinor, currency)}`}
        >
          <span className="arch-card-label">SPENT TODAY</span>
          <span className="serif-heading arch-spent-value tabular-nums">
            {formatCompactCurrency(spentMinor, currency)}
          </span>
          <span className="arch-tile-sub tabular-nums">
            {todayExpenseTxs.length === 0
              ? accounts.length === 0
                ? 'Add account'
                : 'No entries yet'
              : `${todayExpenseTxs.length} entr${todayExpenseTxs.length === 1 ? 'y' : 'ies'} today`}
          </span>
        </button>
      </div>

      {/* Grouped Tasks Card */}
      <section className="arch-card" aria-label="Tasks for today">
        <div className="arch-card-head">
          <span className="arch-card-label">TASKS</span>
          {remainingCount === 0 && totalCount > 0 && (
            <span className="arch-card-hint">Done for today</span>
          )}
        </div>

        {allTodayTasks.length === 0 ? (
          <div className="arch-empty">
            <span>Nothing due today.</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ minHeight: 40 }}
              onClick={() => openQuickAdd('task')}
            >
              <Plus size={14} strokeWidth={1.75} />
              <span>Add a task</span>
            </button>
          </div>
        ) : (
          <div className="arch-list">
            {allTodayTasks.map((task) => {
              const isOverdue = !task.done && Boolean(task.dueDate && task.dueDate < today);
              return (
                <SwipeRow
                  key={task.id}
                  rightLabel={task.done ? 'Reopen' : 'Done'}
                  onSwipeRight={() => void toggleTaskDone(task.id)}
                  onSwipeLeft={() => void deleteRecord(task.id)}
                >
                  <div className="arch-task-row">
                    <button
                      type="button"
                      className={`arch-check ${task.done ? 'checked' : ''}`}
                      aria-label={task.done ? `Reopen ${task.title}` : `Complete ${task.title}`}
                      aria-pressed={task.done}
                      onClick={() => void toggleTaskDone(task.id)}
                    >
                      {task.done && <Check size={13} strokeWidth={2.5} />}
                    </button>
                    <button
                      type="button"
                      className={`arch-task-title ${task.done ? 'done' : ''}`}
                      onClick={() => navigateToRecord(task)}
                    >
                      {task.title}
                    </button>
                    {isOverdue && (
                      <span className="arch-task-meta overdue tabular-nums">{task.dueDate}</span>
                    )}
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ minWidth: 32, minHeight: 32, padding: 0, opacity: 0.45 }}
                      aria-label={`Delete ${task.title}`}
                      onClick={() => void deleteRecord(task.id)}
                    >
                      <Trash2 size={14} strokeWidth={1.5} />
                    </button>
                  </div>
                </SwipeRow>
              );
            })}
          </div>
        )}
      </section>

      {/* Grouped Events Card (today, or next 1–2 upcoming quietly) */}
      {(todayEvents.length > 0 || upcomingEvents.length > 0) && (
        <section className="arch-card" aria-label={todayEvents.length > 0 ? 'Events today' : 'Upcoming events'}>
          <span className="arch-card-label">{todayEvents.length > 0 ? 'EVENTS' : 'UPCOMING'}</span>
          <div className="arch-list">
            {(todayEvents.length > 0 ? todayEvents : upcomingEvents).map((e) => (
              <button
                key={e.id}
                type="button"
                className="arch-event-row"
                onClick={() => navigateToRecord(e)}
              >
                <span className="arch-dot" aria-hidden="true" />
                <span className="arch-event-text tabular-nums">
                  {todayEvents.length > 0
                    ? e.allDay
                      ? 'All day'
                      : new Date(e.startInstant).toLocaleTimeString(undefined, {
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                    : new Date(e.startInstant).toLocaleDateString(undefined, {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                  · {e.title}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Grouped Habits Card with 1-tap pills */}
      <section className="arch-card" aria-label="Habits today">
        <div className="arch-card-head">
          <span className="arch-card-label">HABITS</span>
          <button
            type="button"
            className="arch-card-hint"
            style={{ background: 'transparent', border: 'none', padding: '2px 0' }}
            onClick={() => setActiveTab('plan')}
          >
            + Habit
          </button>
        </div>
        {dueHabits.length === 0 ? (
          <div style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            No daily habits yet.
          </div>
        ) : (
          <div className="arch-habit-row">
            {dueHabits.map((h) => {
              const done = h.completedDates.includes(today);
              return (
                <button
                  key={h.id}
                  type="button"
                  className={`arch-habit-pill ${done ? 'done' : ''}`}
                  aria-pressed={done}
                  onClick={() => void toggleHabitDate(h.id, today)}
                >
                  <span className="arch-dot" aria-hidden="true" />
                  <span>{h.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
