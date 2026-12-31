import React, { useMemo } from 'react';
import { AlertTriangle, Bell, Check, ChevronRight } from 'lucide-react';
import { useApp } from '../../state/AppContext';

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

export const TodayView: React.FC = () => {
  const {
    tasks,
    habits,
    events,
    transactions,
    accounts,
    settings,
    toggleHabitDate,
    openQuickAdd,
    conflicts,
    toggleTaskDone,
    setActiveTab,
    navigateToRecord,
    setConflictModalOpen,
    missedReminders,
    dismissMissedReminders,
  } = useApp();

  const today = todayPlainDate();

  const shortDate = useMemo(() => {
    return new Date().toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }, []);

  const overdueTasks = useMemo(
    () => tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today),
    [tasks, today],
  );

  const dueTodayTasks = useMemo(
    () => tasks.filter((t) => !t.done && t.dueDate === today),
    [tasks, today],
  );

  const completedTodayCount = useMemo(
    () => tasks.filter((t) => t.done && t.dueDate === today).length,
    [tasks, today],
  );

  const weekday = new Date().getDay();
  const dueHabits = habits.filter(
    (h) => h.cadence === 'daily' || (h.cadence === 'weekdays' && weekday > 0 && weekday < 6),
  );
  const todayEvents = events
    .filter((e) => new Date(e.startInstant).toDateString() === new Date().toDateString())
    .sort((a, b) => a.startInstant.localeCompare(b.startInstant));
  const currency = settings.defaultCurrency || 'INR';
  const sameCurrency = new Set(accounts.filter((a) => a.currency === currency).map((a) => a.id));
  const spentMinor = transactions
    .filter((t) => t.txType === 'expense' && t.date === today && sameCurrency.has(t.accountId))
    .reduce((sum, t) => sum + t.amountMinor, 0);

  const totalOpen = overdueTasks.length + dueTodayTasks.length;
  const totalTodayAll = dueTodayTasks.length + completedTodayCount;
  const progressPct = totalTodayAll > 0 ? Math.round((completedTodayCount / totalTodayAll) * 100) : 0;

  return (
    <div className="minimal-today">
      {/* Ultra-minimal single-line editorial header */}
      <header className="minimal-today-header">
        <div className="minimal-today-title-row">
          <h1 className="serif-heading minimal-greeting">
            {greetingForHour(new Date().getHours())}
          </h1>
          <span className="minimal-date tabular-nums">{shortDate}</span>
        </div>
        <button
          type="button"
          className="minimal-summary-pill tabular-nums"
          onClick={() => setActiveTab('plan')}
        >
          <span>
            {totalOpen === 0
              ? 'All clear for today'
              : `${totalOpen} task${totalOpen === 1 ? '' : 's'} remaining`}
            {overdueTasks.length > 0 ? ` · ${overdueTasks.length} overdue` : ''}
          </span>
          <ChevronRight size={14} strokeWidth={1.5} />
        </button>
        {totalTodayAll > 0 && (
          <div className="minimal-progress-row" aria-label={`${progressPct}% of today's tasks complete`}>
            <div className="minimal-progress-track">
              <div className="minimal-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="minimal-progress-label tabular-nums">
              {completedTodayCount}/{totalTodayAll} done
            </span>
          </div>
        )}
      </header>

      {/* Missed Reminders (only when present) */}
      {missedReminders.length > 0 && (
        <section className="notice-banner warning" aria-label="Missed reminders">
          <Bell size={16} strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 2 }} />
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

      {/* Sync Conflicts (only when present) */}
      {conflicts.length > 0 && (
        <section className="notice-banner danger" aria-label="Sync conflicts">
          <AlertTriangle size={16} strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 2 }} />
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

      {/* Overdue (subtly grouped above due-today) */}
      {overdueTasks.length > 0 && (
        <section className="minimal-task-section" aria-label="Overdue tasks">
          <div className="minimal-section-label overdue">
            <span>Overdue</span>
            <span className="tabular-nums">{overdueTasks.length}</span>
          </div>
          <div className="minimal-row-list">
            {overdueTasks.map((task) => (
              <div key={task.id} className="minimal-row-item">
                <button
                  type="button"
                  className={`check-circle ${task.done ? 'checked' : ''}`}
                  aria-label={`Mark "${task.title}" done`}
                  onClick={() => void toggleTaskDone(task.id)}
                >
                  {task.done && <Check size={12} strokeWidth={2} />}
                </button>
                <button
                  type="button"
                  className="minimal-row-title"
                  onClick={() => navigateToRecord(task)}
                >
                  {task.title}
                </button>
                <span className="minimal-row-meta overdue tabular-nums">{task.dueDate}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Due Today */}
      <section className="minimal-task-section" aria-label="Tasks due today">
        <div className="minimal-section-label">
          <span>Today</span>
          <span className="tabular-nums">{dueTodayTasks.length}</span>
        </div>

        {dueTodayTasks.length === 0 ? (
          <div className="minimal-empty">
            <p>Nothing due today.</p>
            <button type="button" className="btn btn-secondary" onClick={() => openQuickAdd('task')}>
              Add a task
            </button>
          </div>
        ) : (
          <div className="minimal-row-list">
            {dueTodayTasks.map((task) => (
              <div key={task.id} className="minimal-row-item">
                <button
                  type="button"
                  className={`check-circle ${task.done ? 'checked' : ''}`}
                  aria-label={`Mark "${task.title}" done`}
                  onClick={() => void toggleTaskDone(task.id)}
                >
                  {task.done && <Check size={12} strokeWidth={2} />}
                </button>
                <button
                  type="button"
                  className="minimal-row-title"
                  onClick={() => navigateToRecord(task)}
                >
                  {task.title}
                </button>
                {(task.reminderTime || task.subtasks.length > 0) && (
                  <span className="minimal-row-meta tabular-nums">
                    {task.reminderTime ||
                      `${task.subtasks.filter((s) => s.done).length}/${task.subtasks.length}`}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {todayEvents.length > 0 && (
        <section className="minimal-task-section" aria-label="Events today">
          <div className="minimal-section-label"><span>Events</span></div>
          <div className="minimal-row-list">
            {todayEvents.map((e) => (
              <div key={e.id} className="minimal-row-item">
                <button type="button" className="minimal-row-title" onClick={() => navigateToRecord(e)}>
                  {e.title}
                </button>
                <span className="minimal-row-meta tabular-nums">
                  {e.allDay
                    ? 'All day'
                    : new Date(e.startInstant).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {dueHabits.length > 0 && (
        <section className="minimal-task-section" aria-label="Habits today">
          <div className="minimal-section-label"><span>Habits</span></div>
          <div className="minimal-row-list">
            {dueHabits.map((h) => {
              const done = h.completedDates.includes(today);
              return (
                <div key={h.id} className="minimal-row-item">
                  <button
                    type="button"
                    className={`check-circle ${done ? 'checked' : ''}`}
                    aria-label={`${h.title} done today`}
                    aria-pressed={done}
                    onClick={() => void toggleHabitDate(h.id, today)}
                  >
                    {done && <Check size={12} strokeWidth={2} />}
                  </button>
                  <span className="minimal-row-title">{h.title}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {spentMinor > 0 && (
        <button type="button" className="minimal-summary-pill tabular-nums" onClick={() => setActiveTab('money')}>
          <span>
            Spent today: {new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(spentMinor / 100)}
          </span>
          <ChevronRight size={14} strokeWidth={1.5} />
        </button>
      )}
    </div>
  );
};
