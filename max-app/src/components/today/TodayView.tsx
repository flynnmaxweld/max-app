import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronRight,
  Flame,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { AppSettings, JournalRecord } from '../../types/domain';

const DAILY_PROMPTS = [
  'What deserves your calm attention today?',
  'What is one thing you can finish before evening to feel lighter?',
  'Notice something ordinary that went well today.',
  'What felt heavy or draining, and what can wait until tomorrow?',
  'Who or what are you grateful for right now?',
  'What small habit made today steadier?',
  'If today had a single quiet headline, what would it be?',
];

const WIDGET_LABELS: Array<{
  id: AppSettings['dashboardWidgets'][number];
  label: string;
}> = [
  { id: 'today-tasks', label: 'Tasks, Events & Bills' },
  { id: 'habits', label: 'Habit Check-ins' },
  { id: 'journal-prompt', label: 'Daily Journal Prompt' },
  { id: 'money-pulse', label: 'Monthly Money Pulse' },
  { id: 'goals', label: 'Active Goals' },
];

const MOODS: Array<NonNullable<JournalRecord['mood']>> = [
  'calm',
  'focused',
  'grateful',
  'tired',
  'heavy',
];

function todayPlainDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfWeekPlainDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = (dt.getDay() + 6) % 7; // Monday = 0
  dt.setDate(dt.getDate() - dow);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatMoneyMinor(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const TodayView: React.FC = () => {
  const {
    tasks,
    events,
    transactions,
    habits,
    journals,
    goals,
    conflicts,
    settings,
    updateSettings,
    createRecord,
    toggleTaskDone,
    toggleHabitDate,
    setActiveTab,
    navigateToRecord,
    openQuickAdd,
    setConflictModalOpen,
    missedReminders,
    dismissMissedReminders,
    pushToast,
  } = useApp();

  const today = todayPlainDate();
  const currentMonth = today.slice(0, 7);
  const weekStart = startOfWeekPlainDate(today);

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [inlineTaskTitle, setInlineTaskTitle] = useState('');
  const [journalDraft, setJournalDraft] = useState('');
  const [journalMood, setJournalMood] = useState<JournalRecord['mood']>('calm');
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);

  useEffect(() => {
    if (!focusRunning) return;
    const id = window.setInterval(() => {
      setFocusSeconds((prev) => {
        if (prev <= 1) {
          setFocusRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [focusRunning]);

  const todayFormatted = useMemo(() => {
    return new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }, []);

  const promptForToday = useMemo(() => {
    const dayIndex = Number(today.replace(/-/g, '')) % DAILY_PROMPTS.length;
    return DAILY_PROMPTS[dayIndex];
  }, [today]);

  const overdueTasks = useMemo(
    () => tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today),
    [tasks, today]
  );

  const dueTodayTasks = useMemo(
    () => tasks.filter((t) => !t.done && t.dueDate === today),
    [tasks, today]
  );

  const todayEvents = useMemo(() => {
    return events
      .filter((ev) => {
        const startLocal = new Date(ev.startInstant);
        const y = startLocal.getFullYear();
        const m = String(startLocal.getMonth() + 1).padStart(2, '0');
        const d = String(startLocal.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}` === today;
      })
      .sort((a, b) => a.startInstant.localeCompare(b.startInstant));
  }, [events, today]);

  const recurringBillsDue = useMemo(() => {
    return transactions
      .filter((tx) => tx.isRecurringBill && tx.date >= today && tx.date.slice(0, 7) === currentMonth)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);
  }, [transactions, today, currentMonth]);

  const todayJournal = useMemo(
    () => journals.find((j) => j.date === today) ?? null,
    [journals, today]
  );

  const monthlyPulse = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of transactions) {
      if (!tx.date.startsWith(currentMonth)) continue;
      if (tx.txType === 'income') income += tx.amountMinor;
      if (tx.txType === 'expense') expense += tx.amountMinor;
    }
    const savings = income - expense;
    const rate = income > 0 ? `${Math.round((savings / income) * 100)}%` : '—';
    return { income, expense, savings, rate };
  }, [transactions, currentMonth]);

  const activeGoals = useMemo(
    () => goals.filter((g) => !g.completed).slice(0, 4),
    [goals]
  );

  const widgets = settings.dashboardWidgets;
  const hasWidget = (id: AppSettings['dashboardWidgets'][number]) => widgets.includes(id);

  const toggleWidget = (id: AppSettings['dashboardWidgets'][number]) => {
    const next = hasWidget(id)
      ? widgets.filter((w) => w !== id)
      : [...widgets, id];
    void updateSettings({ dashboardWidgets: next });
  };

  const handleAddTodayTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = inlineTaskTitle.trim();
    if (!title) return;
    await createRecord('task', {
      title,
      notes: '',
      done: false,
      inbox: false,
      dueDate: today,
      priority: 'medium',
      subtasks: [],
      recurrence: 'none',
      projectId: null,
      reminderTime: null,
    });
    setInlineTaskTitle('');
    pushToast('Task added for today.', 'success');
  };

  const handleSaveQuickJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = journalDraft.trim();
    if (!text) return;
    await createRecord('journal', {
      date: today,
      prompt: promptForToday,
      mood: journalMood,
      contentHtml: text
        .split('\n')
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join(''),
      contentText: text,
      yjsUpdateB64: null,
    });
    setJournalDraft('');
    pushToast('Journal entry saved on device.', 'success');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 500 }}>
            {todayFormatted}
          </p>
          <h2 style={{ fontSize: '1.85rem', fontWeight: 700, letterSpacing: '-0.03em', marginTop: 2 }}>
            {greetingForHour(new Date().getHours())}
          </h2>
        </div>

        <button
          type="button"
          className="btn-icon"
          style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          onClick={() => setCustomizeOpen((v) => !v)}
          aria-expanded={customizeOpen}
          aria-label="Customize Home widgets"
          title="Customize Home"
        >
          <SlidersHorizontal size={17} />
        </button>
      </div>

      {/* Apple Fitness+ Activity Rings Summary Card */}
      {(() => {
        const totalTodayTasks = dueTodayTasks.length + overdueTasks.length;
        const doneTodayTasks = tasks.filter((t) => t.done && t.dueDate === today).length;
        const taskTotal = Math.max(1, totalTodayTasks + doneTodayTasks);
        const taskPct = Math.min(100, Math.round((doneTodayTasks / taskTotal) * 100));

        const habitsDone = habits.filter((h) => h.completedDates.includes(today)).length;
        const habitTotal = Math.max(1, habits.length);
        const habitPct = Math.min(100, Math.round((habitsDone / habitTotal) * 100));

        const focusElapsedMin = Math.round((25 * 60 - focusSeconds) / 60);
        const focusPct = Math.min(100, Math.round((focusElapsedMin / 25) * 100));

        return (
          <section className="apple-rings-card" aria-label="Daily Activity Rings">
            <div className="apple-rings-header">
              <span>Daily Rings</span>
              <span className="muted" style={{ fontSize: '0.78rem' }}>{todayFormatted}</span>
            </div>
            <div className="apple-rings-body">
              <div className="apple-rings-stack" aria-hidden="true">
                <div
                  className="apple-ring apple-ring-outer"
                  style={{
                    background: `conic-gradient(#FF375F ${Math.max(6, taskPct * 3.6)}deg, rgba(255, 55, 95, 0.18) 0deg)`,
                  }}
                >
                  <div className="apple-ring-cutout">
                    <div
                      className="apple-ring apple-ring-mid"
                      style={{
                        background: `conic-gradient(#92E82A ${Math.max(6, habitPct * 3.6)}deg, rgba(146, 232, 42, 0.18) 0deg)`,
                      }}
                    >
                      <div className="apple-ring-cutout">
                        <div
                          className="apple-ring apple-ring-inner"
                          style={{
                            background: `conic-gradient(#00D4FF ${Math.max(6, focusPct * 3.6)}deg, rgba(0, 212, 255, 0.18) 0deg)`,
                          }}
                        >
                          <div className="apple-ring-cutout" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="apple-rings-metrics">
                <div>
                  <div className="apple-metric-label">Tasks</div>
                  <div className="apple-metric-val" style={{ color: '#FF375F' }}>
                    {doneTodayTasks}/{totalTodayTasks + doneTodayTasks} <small>DONE</small>
                  </div>
                </div>
                <div>
                  <div className="apple-metric-label">Habits</div>
                  <div className="apple-metric-val" style={{ color: '#92E82A' }}>
                    {habitsDone}/{habits.length} <small>TODAY</small>
                  </div>
                </div>
                <div>
                  <div className="apple-metric-label">Focus</div>
                  <div className="apple-metric-val" style={{ color: '#00D4FF' }}>
                    {focusElapsedMin}/25 <small>MIN</small>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Apple Bento Quick-Access Grid + Focus Timer */}
      <section className="apple-home-top" aria-label="Overview and Focus">
        <div className="apple-bento-grid">
          <button type="button" className="apple-bento-tile" onClick={() => setActiveTab('plan')}>
            <div className="apple-tile-top">
              <span className="apple-row-icon" style={{ background: '#0A84FF' }}>
                <CheckCircle2 size={17} />
              </span>
              <ChevronRight size={16} className="muted" />
            </div>
            <div className="apple-bento-title">Tasks</div>
            <div className="apple-bento-num" style={{ color: '#0A84FF' }}>
              {dueTodayTasks.length + overdueTasks.length}
            </div>
            <div className="apple-bento-sub">pending today</div>
          </button>

          <button type="button" className="apple-bento-tile" onClick={() => setActiveTab('plan')}>
            <div className="apple-tile-top">
              <span className="apple-row-icon" style={{ background: '#92E82A', color: '#000000' }}>
                <Flame size={17} />
              </span>
              <ChevronRight size={16} className="muted" />
            </div>
            <div className="apple-bento-title">Habits</div>
            <div className="apple-bento-num" style={{ color: '#92E82A' }}>
              {habits.length}
            </div>
            <div className="apple-bento-sub">active routines</div>
          </button>

          <button type="button" className="apple-bento-tile" onClick={() => setActiveTab('money')}>
            <div className="apple-tile-top">
              <span className="apple-row-icon" style={{ background: '#FFD60A', color: '#000000' }}>
                <Wallet size={17} />
              </span>
              <ChevronRight size={16} className="muted" />
            </div>
            <div className="apple-bento-title">Money</div>
            <div className="apple-bento-num" style={{ color: '#FFD60A', fontSize: '1.15rem' }}>
              {formatMoneyMinor(monthlyPulse.savings, settings.defaultCurrency)}
            </div>
            <div className="apple-bento-sub">monthly net</div>
          </button>

          <button type="button" className="apple-bento-tile" onClick={() => setActiveTab('library')}>
            <div className="apple-tile-top">
              <span className="apple-row-icon" style={{ background: '#BF5AF2' }}>
                <BookOpen size={17} />
              </span>
              <ChevronRight size={16} className="muted" />
            </div>
            <div className="apple-bento-title">Notes</div>
            <div className="apple-bento-num" style={{ color: '#BF5AF2' }}>
              {journals.length}
            </div>
            <div className="apple-bento-sub">journal entries</div>
          </button>

          <button type="button" className="apple-bento-tile" onClick={() => setFocusRunning((r) => !r)}>
            <div className="apple-tile-top">
              <span className="apple-row-icon" style={{ background: '#FF375F' }}>
                <Target size={17} />
              </span>
              <ChevronRight size={16} className="muted" />
            </div>
            <div className="apple-bento-title">Focus</div>
            <div className="apple-bento-num" style={{ color: '#FF375F' }}>
              {String(Math.floor(focusSeconds / 60)).padStart(2, '0')}:
              {String(focusSeconds % 60).padStart(2, '0')}
            </div>
            <div className="apple-bento-sub">{focusRunning ? 'tap to pause' : 'tap to start'}</div>
          </button>

          <button type="button" className="apple-bento-tile" onClick={() => setActiveTab('plan')}>
            <div className="apple-tile-top">
              <span className="apple-row-icon" style={{ background: '#FF9F0A' }}>
                <CalendarIcon size={17} />
              </span>
              <ChevronRight size={16} className="muted" />
            </div>
            <div className="apple-bento-title">Calendar</div>
            <div className="apple-bento-num" style={{ color: '#FF9F0A' }}>
              {todayEvents.length}
            </div>
            <div className="apple-bento-sub">events today</div>
          </button>
        </div>

        <div className="card apple-focus-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>Focus Timer</span>
            <button
              type="button"
              className="btn-icon"
              aria-label="Reset focus timer"
              onClick={() => {
                setFocusRunning(false);
                setFocusSeconds(25 * 60);
              }}
            >
              <RotateCcw size={15} />
            </button>
          </div>

          <div
            className="apple-focus-ring"
            style={{
              background: `conic-gradient(#FF375F ${Math.round(((25 * 60 - focusSeconds) / (25 * 60)) * 360)}deg, rgba(255, 55, 95, 0.18) 0deg)`,
            }}
          >
            <div className="apple-focus-ring-inner">
              <span style={{ fontSize: '1.65rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {String(Math.floor(focusSeconds / 60)).padStart(2, '0')}:
                {String(focusSeconds % 60).padStart(2, '0')}
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {focusRunning ? 'Focusing' : 'Focus'}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ borderRadius: 9999, padding: '8px 18px' }}
            onClick={() => setFocusRunning((r) => !r)}
          >
            {focusRunning ? <Pause size={15} /> : <Play size={15} />}
            <span>{focusRunning ? 'Pause' : 'Start Focus'}</span>
          </button>
        </div>
      </section>

      {/* Customize Widget Toggles */}
      {customizeOpen && (
        <section className="card-subtle" aria-label="Customize Today widgets">
          <div style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: 10 }}>
            Show on Today
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {WIDGET_LABELS.map((w) => (
              <button
                key={w.id}
                type="button"
                className={`chip ${hasWidget(w.id) ? 'active' : ''}`}
                onClick={() => toggleWidget(w.id)}
              >
                {hasWidget(w.id) && <Check size={13} />}
                {w.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Missed Reminders Banner */}
      {missedReminders.length > 0 && (
        <section className="notice-banner warning" aria-label="Missed reminders">
          <Bell size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              {missedReminders.length} reminder{missedReminders.length > 1 ? 's' : ''} since your last visit
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {missedReminders.slice(0, 4).map((m) => (
                <div key={m.id} style={{ fontSize: '0.84rem' }}>
                  <strong>{m.title}</strong> · {m.dueLabel}
                </div>
              ))}
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={dismissMissedReminders}>
            Dismiss
          </button>
        </section>
      )}

      {/* Unresolved Conflicts Banner */}
      {conflicts.length > 0 && (
        <section className="notice-banner danger" aria-label="Sync conflicts">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            <strong>
              {conflicts.length} record{conflicts.length > 1 ? 's have' : ' has'} conflicting edits
            </strong>{' '}
            from another device. Both values were kept safely.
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

      {/* Main Grid */}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* Left Column: Tasks, Events, Bills */}
        {hasWidget('today-tasks') && (
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Focus for Today</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveTab('plan')}
              >
                All in Plan <ChevronRight size={14} />
              </button>
            </div>

            <form onSubmit={handleAddTodayTask} style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                value={inlineTaskTitle}
                onChange={(e) => setInlineTaskTitle(e.target.value)}
                placeholder="Add a task for today…"
                aria-label="Add a task for today"
              />
              <button type="submit" className="btn btn-primary" aria-label="Add task">
                <Plus size={18} />
              </button>
            </form>

            {overdueTasks.length > 0 && (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--terracotta)', marginBottom: 6 }}>
                  CARRIED OVER ({overdueTasks.length})
                </div>
                <div className="row-list">
                  {overdueTasks.map((task) => (
                    <div key={task.id} className="row-item">
                      <div className="row-item-main">
                        <button
                          type="button"
                          className={`check-circle ${task.done ? 'checked' : ''}`}
                          aria-label={`Mark "${task.title}" done`}
                          onClick={() => void toggleTaskDone(task.id)}
                        >
                          {task.done && <Check size={13} />}
                        </button>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <button
                            type="button"
                            style={{ textAlign: 'left', fontWeight: 600, fontSize: '0.9375rem' }}
                            onClick={() => navigateToRecord(task)}
                          >
                            {task.title}
                          </button>
                          <div style={{ fontSize: '0.78rem', color: 'var(--terracotta)' }} className="tabular-nums">
                            Due {task.dueDate}
                          </div>
                        </div>
                      </div>
                      <span className="badge badge-terracotta" style={{ textTransform: 'capitalize' }}>
                        {task.priority}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                DUE TODAY ({dueTodayTasks.length})
              </div>
              {dueTodayTasks.length === 0 ? (
                <div className="empty-state" style={{ padding: '18px 14px' }}>
                  No tasks due today yet. Capture one above or check your Inbox in Plan.
                </div>
              ) : (
                <div className="row-list">
                  {dueTodayTasks.map((task) => (
                    <div key={task.id} className="row-item">
                      <div className="row-item-main">
                        <button
                          type="button"
                          className={`check-circle ${task.done ? 'checked' : ''}`}
                          aria-label={`Mark "${task.title}" done`}
                          onClick={() => void toggleTaskDone(task.id)}
                        >
                          {task.done && <Check size={13} />}
                        </button>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <button
                            type="button"
                            style={{ textAlign: 'left', fontWeight: 600, fontSize: '0.9375rem' }}
                            onClick={() => navigateToRecord(task)}
                          >
                            {task.title}
                          </button>
                          {(task.reminderTime || task.subtasks.length > 0) && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                              {task.reminderTime ? `Reminder ${task.reminderTime}` : ''}
                              {task.reminderTime && task.subtasks.length > 0 ? ' · ' : ''}
                              {task.subtasks.length > 0
                                ? `${task.subtasks.filter((s) => s.done).length}/${task.subtasks.length} steps`
                                : ''}
                            </div>
                          )}
                        </div>
                      </div>
                      {task.priority === 'high' && <span className="badge badge-terracotta">High</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Today's Events */}
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                SCHEDULED TODAY ({todayEvents.length})
              </div>
              {todayEvents.length === 0 ? (
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  No calendar events scheduled today.
                </p>
              ) : (
                <div className="row-list">
                  {todayEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      className="row-item"
                      style={{ textAlign: 'left', width: '100%' }}
                      onClick={() => navigateToRecord(ev)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <CalendarIcon size={16} style={{ color: 'var(--sage)', flexShrink: 0 }} />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{ev.title}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }} className="tabular-nums">
                            {ev.allDay
                              ? 'All day'
                              : `${new Date(ev.startInstant).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – ${new Date(ev.endInstant).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Recurring Bills Due */}
            {recurringBillsDue.length > 0 && (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                  UPCOMING RECURRING BILLS
                </div>
                <div className="row-list">
                  {recurringBillsDue.map((bill) => (
                    <div key={bill.id} className="row-item">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                          {bill.merchantOrNote || bill.category}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }} className="tabular-nums">
                          {bill.date} · {bill.category}
                        </div>
                      </div>
                      <span className="tabular-nums" style={{ fontWeight: 700 }}>
                        {formatMoneyMinor(bill.amountMinor, settings.defaultCurrency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Right Column: Habits, Journal Prompt, Money Pulse, Goals */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {hasWidget('habits') && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Habits & Routines</h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setActiveTab('plan')}
                >
                  Manage <ChevronRight size={14} />
                </button>
              </div>
              {habits.length === 0 ? (
                <div className="empty-state" style={{ padding: '16px 14px' }}>
                  No routines added yet. Create calm daily or weekly check-ins under Plan.
                </div>
              ) : (
                <div className="row-list">
                  {habits.map((habit) => {
                    const checkedToday = habit.completedDates.includes(today);
                    const weekCount = habit.completedDates.filter(
                      (d) => d >= weekStart && d <= today
                    ).length;
                    return (
                      <div key={habit.id} className="row-item" style={{ alignItems: 'center' }}>
                        <div className="row-item-main" style={{ alignItems: 'center' }}>
                          <button
                            type="button"
                            className={`check-circle ${checkedToday ? 'checked' : ''}`}
                            aria-label={`Check in ${habit.title} for today`}
                            onClick={() => void toggleHabitDate(habit.id, today)}
                          >
                            {checkedToday && <Check size={13} />}
                          </button>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{habit.title}</div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                              {habit.routineTime} · {weekCount} day{weekCount === 1 ? '' : 's'} this week
                            </div>
                          </div>
                        </div>
                        <span className={`badge ${checkedToday ? 'badge-sage' : ''}`}>
                          {checkedToday ? 'Checked in' : habit.cadence}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {hasWidget('journal-prompt') && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={16} style={{ color: 'var(--terracotta)' }} />
                  <h3 className="serif-heading" style={{ fontSize: '1.18rem' }}>
                    Evening & Daily Reflection
                  </h3>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setActiveTab('library')}
                >
                  Open Journal <ChevronRight size={14} />
                </button>
              </div>

              {todayJournal ? (
                <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.78rem', color: 'var(--sage)', fontWeight: 700 }}>
                      WRITTEN TODAY
                    </span>
                    {todayJournal.mood && (
                      <span className="badge badge-sage" style={{ textTransform: 'capitalize' }}>
                        {todayJournal.mood}
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                    {todayJournal.contentText.slice(0, 180)}
                    {todayJournal.contentText.length > 180 ? '…' : ''}
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'flex-start', marginTop: 4 }}
                    onClick={() => navigateToRecord(todayJournal)}
                  >
                    Continue writing
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSaveQuickJournal} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p className="serif-heading" style={{ fontSize: '1.05rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                    “{promptForToday}”
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {MOODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`chip ${journalMood === m ? 'active' : ''}`}
                        style={{ textTransform: 'capitalize', minHeight: 28, padding: '2px 10px' }}
                        onClick={() => setJournalMood(journalMood === m ? null : m)}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={journalDraft}
                    onChange={(e) => setJournalDraft(e.target.value)}
                    placeholder="Write a few honest lines…"
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    style={{ alignSelf: 'flex-end' }}
                    disabled={!journalDraft.trim()}
                  >
                    Save entry
                  </button>
                </form>
              )}
            </section>
          )}

          {hasWidget('money-pulse') && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Wallet size={16} style={{ color: 'var(--sage)' }} />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>This Month’s Money</h3>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openQuickAdd('transaction')}
                >
                  <Plus size={14} />
                  Log spend
                </button>
              </div>
              <div className="grid-2">
                <div className="card-subtle">
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    INCOME
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--sage)' }}>
                    {formatMoneyMinor(monthlyPulse.income, settings.defaultCurrency)}
                  </div>
                </div>
                <div className="card-subtle">
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    EXPENSES
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                    {formatMoneyMinor(monthlyPulse.expense, settings.defaultCurrency)}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                <span>
                  Savings:{' '}
                  <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {formatMoneyMinor(monthlyPulse.savings, settings.defaultCurrency)}
                  </strong>
                </span>
                <span>
                  Savings rate:{' '}
                  <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {monthlyPulse.rate}
                  </strong>
                </span>
              </div>
            </section>
          )}

          {hasWidget('goals') && activeGoals.length > 0 && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Active Goals</h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setActiveTab('plan')}
                >
                  Open Plan <ChevronRight size={14} />
                </button>
              </div>
              <div className="row-list">
                {activeGoals.map((goal) => {
                  const pct =
                    goal.targetMinor && goal.targetMinor > 0 && goal.currentMinor !== null
                      ? Math.min(100, Math.round((goal.currentMinor / goal.targetMinor) * 100))
                      : null;
                  return (
                    <div key={goal.id} className="row-item" style={{ flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
                        <strong style={{ fontSize: '0.92rem' }}>{goal.title}</strong>
                        <span className="badge" style={{ textTransform: 'capitalize' }}>
                          {goal.category}
                        </span>
                      </div>
                      {pct !== null && (
                        <>
                          <div className="progress-track">
                            <div className="progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }} className="tabular-nums">
                            {formatMoneyMinor(goal.currentMinor ?? 0, goal.currency)} of{' '}
                            {formatMoneyMinor(goal.targetMinor ?? 0, goal.currency)} ({pct}%)
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
