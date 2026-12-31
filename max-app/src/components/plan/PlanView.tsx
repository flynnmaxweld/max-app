import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderKanban,
  Pencil,
  Plus,
  Repeat,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { SwipeRow } from '../common/SwipeRow';
import { exportEventsToIcs } from '../../services/reminders';
import type {
  EventRecord,
  GoalRecord,
  HabitRecord,
  ProjectMilestone,
  ProjectRecord,
  RecurrenceFreq,
  TaskRecord,
} from '../../types/domain';

type PlanSection = 'tasks' | 'calendar' | 'projects' | 'habits' | 'goals';
type TaskBucket = 'inbox' | 'today' | 'upcoming' | 'completed' | 'all';
type CalendarMode = 'month' | 'week' | 'day' | 'agenda';

function toPlainDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysPlain(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return toPlainDate(dt);
}

function startOfWeekMonday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = (dt.getDay() + 6) % 7;
  dt.setDate(dt.getDate() - dow);
  return toPlainDate(dt);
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

function parseMinor(val: string): number {
  const n = Number.parseFloat(val.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function newLocalId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const PlanView: React.FC = () => {
  const {
    tasks,
    events,
    projects,
    habits,
    goals,
    settings,
    focusedRecordId,
    clearFocusedRecord,
    createRecord,
    updateRecord,
    deleteRecord,
    toggleTaskDone,
    toggleHabitDate,
    openQuickAdd,
    pushToast,
  } = useApp();

  const today = toPlainDate(new Date());
  const [section, setSection] = useState<PlanSection>('tasks');

  // Tasks state
  const [taskBucket, setTaskBucket] = useState<TaskBucket>('today');
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [subtaskDraft, setSubtaskDraft] = useState('');

  // Calendar state
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('month');
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(today);
  const [evStartTime, setEvStartTime] = useState('09:00');
  const [evEndTime, setEvEndTime] = useState('10:00');
  const [evAllDay, setEvAllDay] = useState(false);
  const [evLocation, setEvLocation] = useState('');
  const [evNotes, setEvNotes] = useState('');
  const [evRecurrence, setEvRecurrence] = useState<RecurrenceFreq>('none');
  const [evReminderMins, setEvReminderMins] = useState('15');

  // Projects state
  const [projTitle, setProjTitle] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projTargetDate, setProjTargetDate] = useState('');
  const [milestoneDraftByProject, setMilestoneDraftByProject] = useState<Record<string, string>>({});

  // Habits state
  const [habitTitle, setHabitTitle] = useState('');
  const [habitCadence, setHabitCadence] = useState<HabitRecord['cadence']>('daily');
  const [habitTime, setHabitTime] = useState<HabitRecord['routineTime']>('morning');

  // Goals state
  const [goalTitle, setGoalTitle] = useState('');
  const [goalCategory, setGoalCategory] = useState<GoalRecord['category']>('savings');
  const [goalTargetAmt, setGoalTargetAmt] = useState('');
  const [goalCurrentAmt, setGoalCurrentAmt] = useState('');
  const [goalTargetDate, setGoalTargetDate] = useState('');
  const [goalNotes, setGoalNotes] = useState('');

  // Handle jump-to-record from Search or Command Palette
  useEffect(() => {
    if (!focusedRecordId) return;
    const t = tasks.find((x) => x.id === focusedRecordId);
    if (t) {
      setSection('tasks');
      setTaskBucket(t.done ? 'completed' : 'all');
      setEditingTask(t);
      clearFocusedRecord();
      return;
    }
    const ev = events.find((x) => x.id === focusedRecordId);
    if (ev) {
      setSection('calendar');
      setSelectedDate(toPlainDate(new Date(ev.startInstant)));
      clearFocusedRecord();
      return;
    }
    if (projects.some((p) => p.id === focusedRecordId)) {
      setSection('projects');
      clearFocusedRecord();
      return;
    }
    if (habits.some((h) => h.id === focusedRecordId)) {
      setSection('habits');
      clearFocusedRecord();
      return;
    }
    if (goals.some((g) => g.id === focusedRecordId)) {
      setSection('goals');
      clearFocusedRecord();
    }
  }, [focusedRecordId, tasks, events, projects, habits, goals, clearFocusedRecord]);

  // Filtered tasks
  const filteredTasks = useMemo(() => {
    const list = tasks.filter((t) => {
      if (taskBucket === 'inbox') return !t.done && t.inbox;
      if (taskBucket === 'today') return !t.done && !t.inbox && t.dueDate !== null && t.dueDate <= today;
      if (taskBucket === 'upcoming') return !t.done && t.dueDate !== null && t.dueDate > today;
      if (taskBucket === 'completed') return t.done;
      return true;
    });
    return list.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      const pOrder = { high: 0, medium: 1, low: 2 };
      if (pOrder[a.priority] !== pOrder[b.priority]) {
        return pOrder[a.priority] - pOrder[b.priority];
      }
      return (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99');
    });
  }, [tasks, taskBucket, today]);

  const handleSaveTaskEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    await updateRecord<TaskRecord>(editingTask.id, {
      title: editingTask.title,
      notes: editingTask.notes,
      inbox: editingTask.inbox,
      dueDate: editingTask.inbox ? null : editingTask.dueDate,
      priority: editingTask.priority,
      recurrence: editingTask.recurrence,
      reminderTime: editingTask.reminderTime,
      projectId: editingTask.projectId,
      subtasks: editingTask.subtasks,
    });
    setEditingTask(null);
    pushToast('Task updated.', 'success');
  };

  const addSubtaskToEditing = () => {
    if (!editingTask || !subtaskDraft.trim()) return;
    setEditingTask({
      ...editingTask,
      subtasks: [
        ...editingTask.subtasks,
        { id: newLocalId(), title: subtaskDraft.trim(), done: false },
      ],
    });
    setSubtaskDraft('');
  };

  // Calendar helpers
  const openNewEventModal = (dateStr = selectedDate) => {
    setEditingEventId(null);
    setEvTitle('');
    setEvDate(dateStr);
    setEvStartTime('09:00');
    setEvEndTime('10:00');
    setEvAllDay(false);
    setEvLocation('');
    setEvNotes('');
    setEvRecurrence('none');
    setEvReminderMins('15');
    setEventModalOpen(true);
  };

  const openEditEventModal = (ev: EventRecord) => {
    const start = new Date(ev.startInstant);
    const end = new Date(ev.endInstant);
    setEditingEventId(ev.id);
    setEvTitle(ev.title);
    setEvDate(toPlainDate(start));
    setEvStartTime(
      `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
    );
    setEvEndTime(
      `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`
    );
    setEvAllDay(ev.allDay);
    setEvLocation(ev.location);
    setEvNotes(ev.notes);
    setEvRecurrence(ev.recurrence);
    setEvReminderMins(ev.reminderMinutesBefore === null ? 'none' : String(ev.reminderMinutesBefore));
    setEventModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const startDt = evAllDay
      ? new Date(`${evDate}T00:00:00`)
      : new Date(`${evDate}T${evStartTime || '09:00'}:00`);
    const endDt = evAllDay
      ? new Date(`${evDate}T23:59:00`)
      : new Date(`${evDate}T${evEndTime || '10:00'}:00`);

    const payload = {
      title: evTitle.trim(),
      notes: evNotes.trim(),
      startInstant: startDt.toISOString(),
      endInstant: endDt.toISOString(),
      timeZone: tz,
      allDay: evAllDay,
      location: evLocation.trim(),
      reminderMinutesBefore: evReminderMins === 'none' ? null : Number(evReminderMins) || 15,
      recurrence: evRecurrence,
    };

    if (editingEventId) {
      await updateRecord<EventRecord>(editingEventId, payload);
      pushToast('Event updated.', 'success');
    } else {
      await createRecord('event', payload);
      pushToast('Event saved on device.', 'success');
    }
    setEventModalOpen(false);
  };

  const handleExportIcs = () => {
    const ics = exportEventsToIcs(events, tasks);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `max-calendar-${today}.ics`;
    link.click();
    URL.revokeObjectURL(url);
    pushToast('Exported unencrypted .ics calendar file.', 'warning');
  };

  // Calendar grid computation
  const monthDays = useMemo(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday start
    const gridStart = new Date(y, m - 1, 1 - startOffset);
    const cells: Array<{ date: string; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      cells.push({
        date: toPlainDate(dt),
        inMonth: dt.getMonth() === m - 1,
      });
    }
    return cells;
  }, [selectedDate]);

  const weekDays = useMemo(() => {
    const start = startOfWeekMonday(selectedDate);
    return Array.from({ length: 7 }, (_, i) => addDaysPlain(start, i));
  }, [selectedDate]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, { events: EventRecord[]; tasks: TaskRecord[] }>();
    const ensure = (d: string) => {
      let entry = map.get(d);
      if (!entry) {
        entry = { events: [], tasks: [] };
        map.set(d, entry);
      }
      return entry;
    };
    for (const ev of events) {
      ensure(toPlainDate(new Date(ev.startInstant))).events.push(ev);
    }
    for (const t of tasks) {
      if (t.dueDate && !t.done) {
        ensure(t.dueDate).tasks.push(t);
      }
    }
    return map;
  }, [events, tasks]);

  // Projects handlers
  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projTitle.trim()) return;
    await createRecord('project', {
      title: projTitle.trim(),
      description: projDesc.trim(),
      status: 'active',
      targetDate: projTargetDate || null,
      milestones: [],
    });
    setProjTitle('');
    setProjDesc('');
    setProjTargetDate('');
    pushToast('Project created.', 'success');
  };

  const handleAddMilestone = async (project: ProjectRecord) => {
    const draft = (milestoneDraftByProject[project.id] ?? '').trim();
    if (!draft) return;
    const next: ProjectMilestone[] = [
      ...project.milestones,
      { id: newLocalId(), title: draft, done: false, targetDate: null },
    ];
    await updateRecord<ProjectRecord>(project.id, { milestones: next });
    setMilestoneDraftByProject((prev) => ({ ...prev, [project.id]: '' }));
  };

  const handleToggleMilestone = async (project: ProjectRecord, milestoneId: string) => {
    const next = project.milestones.map((m) =>
      m.id === milestoneId ? { ...m, done: !m.done } : m
    );
    await updateRecord<ProjectRecord>(project.id, { milestones: next });
  };

  // Habits handlers
  const last7Days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysPlain(today, i - 6)),
    [today]
  );

  const handleCreateHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!habitTitle.trim()) return;
    await createRecord('habit', {
      title: habitTitle.trim(),
      cadence: habitCadence,
      completedDates: [],
      routineTime: habitTime,
    });
    setHabitTitle('');
    pushToast('Habit added.', 'success');
  };

  // Goals handlers
  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    const targetMinor = goalCategory === 'life' ? null : parseMinor(goalTargetAmt);
    const currentMinor = goalCategory === 'life' ? null : parseMinor(goalCurrentAmt);
    await createRecord('goal', {
      title: goalTitle.trim(),
      category: goalCategory,
      targetMinor,
      currentMinor,
      currency: settings.defaultCurrency || 'INR',
      targetDate: goalTargetDate || null,
      notes: goalNotes.trim(),
      completed: false,
    });
    setGoalTitle('');
    setGoalTargetAmt('');
    setGoalCurrentAmt('');
    setGoalTargetDate('');
    setGoalNotes('');
    pushToast('Goal created.', 'success');
  };

  return (
    <div className="ref-page-container">
      {/* Direction B Page Header */}
      <header className="arch-page-header">
        <div className="arch-page-header-left">
          <span className="arch-eyebrow">MAX · PLAN</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <h1 className="arch-page-title">
              {section === 'tasks'
                ? 'Tasks'
                : section === 'calendar'
                  ? 'Calendar'
                  : section === 'projects'
                    ? 'Projects'
                    : section === 'habits'
                      ? 'Habits'
                      : 'Goals'}
            </h1>
            <select
              aria-label="Plan section"
              className="select"
              style={{ width: 'auto', minHeight: 36, padding: '4px 10px', fontSize: '0.82rem', background: 'var(--bg-surface)' }}
              value={section}
              onChange={(e) => setSection(e.target.value as PlanSection)}
            >
              <option value="tasks">Tasks</option>
              <option value="calendar">Calendar</option>
              <option value="projects">Projects</option>
              <option value="habits">Habits</option>
              <option value="goals">Goals</option>
            </select>
          </div>
        </div>

        {section === 'tasks' && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ minHeight: 40 }}
            onClick={() => openQuickAdd('task')}
          >
            <Plus size={15} strokeWidth={1.75} />
            <span>New task</span>
          </button>
        )}
      </header>

      {/* ======================== TASKS ======================== */}
      {section === 'tasks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Bento-lite summary tiles */}
          <div className="arch-tiles">
            <div className="arch-tile-compact">
              <span className="arch-card-label">OPEN</span>
              <span className="arch-tile-num tabular-nums">
                {tasks.filter((t) => !t.done).length}
              </span>
            </div>
            <div className="arch-tile-compact">
              <span className="arch-card-label">DUE TODAY</span>
              <span className="arch-tile-num accent tabular-nums">
                {tasks.filter((t) => !t.done && t.dueDate && t.dueDate <= today).length}
              </span>
            </div>
          </div>
          {/* Single clean row of filter chips */}
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', maxWidth: '100%', paddingBottom: 2 }}>
            {(
              [
                ['today', 'Today'],
                ['inbox', 'Inbox'],
                ['upcoming', 'Upcoming'],
                ['completed', 'Done'],
                ['all', 'All'],
              ] as Array<[TaskBucket, string]>
            ).map(([b, label]) => (
              <button
                key={b}
                type="button"
                className={`chip ${taskBucket === b ? 'active' : ''}`}
                style={{ minHeight: 40 }}
                onClick={() => setTaskBucket(b)}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="empty-state" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <span>No tasks here yet.</span>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 44 }}
                onClick={() => openQuickAdd('task')}
              >
                <Plus size={15} strokeWidth={1.75} />
                <span>Add a task</span>
              </button>
            </div>
          ) : (
            <div className="row-list">
              {filteredTasks.map((task) => {
                const project = projects.find((p) => p.id === task.projectId);
                return (
                  <SwipeRow
                    key={task.id}
                    rightLabel={task.done ? 'Reopen' : 'Done'}
                    onSwipeRight={() => void toggleTaskDone(task.id)}
                    onSwipeLeft={() => void deleteRecord(task.id)}
                  >
                    <div className="row-item">
                    <div className="row-item-main">
                      <button
                        type="button"
                        className={`check-circle ${task.done ? 'checked' : ''}`}
                        aria-label={`Toggle ${task.title}`}
                        onClick={() => void toggleTaskDone(task.id)}
                      >
                        {task.done && <Check size={13} />}
                      </button>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            textDecoration: task.done ? 'line-through' : 'none',
                            color: task.done ? 'var(--text-muted)' : 'var(--text-primary)',
                          }}
                        >
                          {task.title}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 3, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {task.dueDate && <span className="tabular-nums">Due {task.dueDate}</span>}
                          {task.inbox && <span>Inbox</span>}
                          {task.reminderTime && <span className="tabular-nums">Alert {task.reminderTime}</span>}
                          {task.recurrence !== 'none' && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Repeat size={12} /> {task.recurrence}
                            </span>
                          )}
                          {project && (
                            <span className="badge badge-sage">{project.title}</span>
                          )}
                          {task.subtasks.length > 0 && (
                            <span>
                              {task.subtasks.filter((s) => s.done).length}/{task.subtasks.length} steps
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className={`badge ${task.priority === 'high' ? 'badge-terracotta' : ''}`}
                        style={{ textTransform: 'capitalize' }}
                      >
                        {task.priority}
                      </span>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label={`Edit ${task.title}`}
                        onClick={() => setEditingTask(structuredClone(task))}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label={`Delete ${task.title}`}
                        onClick={() => void deleteRecord(task.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  </SwipeRow>
                );
              })}
            </div>
          )}

          {/* Task Edit Modal */}
          {editingTask && (
            <div
              className="modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Edit task"
              onClick={(e) => {
                if (e.target === e.currentTarget) setEditingTask(null);
              }}
            >
              <div className="modal-dialog">
                <div className="modal-header">
                  <h3 className="serif-heading" style={{ fontSize: '1.25rem' }}>
                    Edit Task
                  </h3>
                  <button type="button" className="btn-icon" onClick={() => setEditingTask(null)}>
                    <X size={18} />
                  </button>
                </div>
                <form onSubmit={handleSaveTaskEdits}>
                  <div className="modal-body">
                    <div className="field-group">
                      <label className="field-label" htmlFor="ed-task-title">
                        Title
                      </label>
                      <input
                        id="ed-task-title"
                        className="input"
                        value={editingTask.title}
                        onChange={(e) =>
                          setEditingTask({ ...editingTask, title: e.target.value })
                        }
                      />
                    </div>

                    <div className="field-group">
                      <label className="field-label" htmlFor="ed-task-notes">
                        Notes
                      </label>
                      <textarea
                        id="ed-task-notes"
                        className="textarea"
                        rows={3}
                        value={editingTask.notes}
                        onChange={(e) =>
                          setEditingTask({ ...editingTask, notes: e.target.value })
                        }
                      />
                    </div>

                    <div className="grid-2">
                      <div className="field-group">
                        <label className="field-label" htmlFor="ed-task-due">
                          Due date
                        </label>
                        <input
                          id="ed-task-due"
                          type="date"
                          className="input"
                          disabled={editingTask.inbox}
                          value={editingTask.dueDate ?? ''}
                          onChange={(e) =>
                            setEditingTask({ ...editingTask, dueDate: e.target.value || null })
                          }
                        />
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 22 }}>
                        <input
                          type="checkbox"
                          checked={editingTask.inbox}
                          onChange={(e) =>
                            setEditingTask({ ...editingTask, inbox: e.target.checked })
                          }
                          style={{ width: 18, height: 18 }}
                        />
                        Keep in Inbox (no date)
                      </label>
                    </div>

                    <div className="grid-3">
                      <div className="field-group">
                        <label className="field-label" htmlFor="ed-task-prio">
                          Priority
                        </label>
                        <select
                          id="ed-task-prio"
                          className="select"
                          value={editingTask.priority}
                          onChange={(e) =>
                            setEditingTask({
                              ...editingTask,
                              priority: e.target.value as 'low' | 'medium' | 'high',
                            })
                          }
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="ed-task-rec">
                          Repeat
                        </label>
                        <select
                          id="ed-task-rec"
                          className="select"
                          value={editingTask.recurrence}
                          onChange={(e) =>
                            setEditingTask({
                              ...editingTask,
                              recurrence: e.target.value as RecurrenceFreq,
                            })
                          }
                        >
                          <option value="none">None</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                        </select>
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="ed-task-rem">
                          Reminder
                        </label>
                        <input
                          id="ed-task-rem"
                          type="time"
                          className="input"
                          value={editingTask.reminderTime ?? ''}
                          onChange={(e) =>
                            setEditingTask({
                              ...editingTask,
                              reminderTime: e.target.value || null,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="field-group">
                      <label className="field-label" htmlFor="ed-task-proj">
                        Project
                      </label>
                      <select
                        id="ed-task-proj"
                        className="select"
                        value={editingTask.projectId ?? ''}
                        onChange={(e) =>
                          setEditingTask({
                            ...editingTask,
                            projectId: e.target.value || null,
                          })
                        }
                      >
                        <option value="">No project</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Subtasks */}
                    <div className="field-group">
                      <span className="field-label">Subtasks</span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          className="input"
                          value={subtaskDraft}
                          onChange={(e) => setSubtaskDraft(e.target.value)}
                          placeholder="Add a step…"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addSubtaskToEditing();
                            }
                          }}
                        />
                        <button type="button" className="btn btn-secondary" onClick={addSubtaskToEditing}>
                          Add
                        </button>
                      </div>
                      <div className="row-list" style={{ marginTop: 6 }}>
                        {editingTask.subtasks.map((sub) => (
                          <div key={sub.id} className="row-item" style={{ padding: '7px 10px' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                              <input
                                type="checkbox"
                                checked={sub.done}
                                onChange={() =>
                                  setEditingTask({
                                    ...editingTask,
                                    subtasks: editingTask.subtasks.map((s) =>
                                      s.id === sub.id ? { ...s, done: !s.done } : s
                                    ),
                                  })
                                }
                              />
                              <span style={{ textDecoration: sub.done ? 'line-through' : 'none' }}>
                                {sub.title}
                              </span>
                            </label>
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() =>
                                setEditingTask({
                                  ...editingTask,
                                  subtasks: editingTask.subtasks.filter((s) => s.id !== sub.id),
                                })
                              }
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="modal-footer">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setEditingTask(null)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary">
                      Save changes
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================== CALENDAR ======================== */}
      {section === 'calendar' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="btn-icon"
                aria-label="Previous period"
                onClick={() =>
                  setSelectedDate((d) =>
                    addDaysPlain(d, calendarMode === 'month' ? -28 : calendarMode === 'week' ? -7 : -1)
                  )
                }
              >
                <ChevronLeft size={18} />
              </button>
              <strong className="serif-heading" style={{ fontSize: '1.15rem' }}>
                {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, {
                  month: 'long',
                  year: 'numeric',
                })}
              </strong>
              <button
                type="button"
                className="btn-icon"
                aria-label="Next period"
                onClick={() =>
                  setSelectedDate((d) =>
                    addDaysPlain(d, calendarMode === 'month' ? 28 : calendarMode === 'week' ? 7 : 1)
                  )
                }
              >
                <ChevronRight size={18} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSelectedDate(today)}
              >
                Today
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <div className="pill-tabs">
                {(['month', 'week', 'day', 'agenda'] as CalendarMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`pill-tab ${calendarMode === m ? 'active' : ''}`}
                    style={{ textTransform: 'capitalize' }}
                    onClick={() => setCalendarMode(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportIcs}>
                <Download size={14} />
                Export .ics
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openNewEventModal(selectedDate)}
              >
                <Plus size={15} />
                New Event
              </button>
            </div>
          </div>

          {calendarMode === 'month' && (
            <>
              <div className="calendar-month-grid" style={{ gap: 4 }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <div
                    key={d}
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      padding: '4px 6px',
                    }}
                  >
                    {d}
                  </div>
                ))}
                {monthDays.map(({ date, inMonth }) => {
                  const dayData = itemsByDate.get(date);
                  const count = (dayData?.events.length ?? 0) + (dayData?.tasks.length ?? 0);
                  return (
                    <button
                      key={date}
                      type="button"
                      className={`calendar-cell ${date === today ? 'today' : ''} ${date === selectedDate ? 'selected' : ''} ${!inMonth ? 'other-month' : ''}`}
                      onClick={() => setSelectedDate(date)}
                    >
                      <span className="tabular-nums" style={{ fontWeight: 700 }}>
                        {Number(date.slice(8))}
                      </span>
                      {dayData?.events.slice(0, 2).map((ev) => (
                        <span
                          key={ev.id}
                          style={{
                            fontSize: '0.7rem',
                            padding: '1px 4px',
                            borderRadius: 4,
                            background: 'var(--sage-soft)',
                            color: 'var(--sage)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            width: '100%',
                          }}
                        >
                          {ev.title}
                        </span>
                      ))}
                      {dayData?.tasks.slice(0, 1).map((t) => (
                        <span
                          key={t.id}
                          style={{
                            fontSize: '0.7rem',
                            padding: '1px 4px',
                            borderRadius: 4,
                            background: 'var(--terracotta-soft)',
                            color: 'var(--terracotta)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            width: '100%',
                          }}
                        >
                          {t.title}
                        </span>
                      ))}
                      {count > 3 && (
                        <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                          +{count - 3} more
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {calendarMode === 'week' && (
            <div className="grid-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              {weekDays.map((d) => {
                const dayData = itemsByDate.get(d);
                return (
                  <div
                    key={d}
                    className="card"
                    style={{
                      padding: 12,
                      borderColor: d === today ? 'var(--terracotta)' : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      <strong className="tabular-nums" style={{ fontSize: '0.88rem' }}>
                        {new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
                          weekday: 'short',
                          day: 'numeric',
                        })}
                      </strong>
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ minWidth: 28, minHeight: 28 }}
                        onClick={() => openNewEventModal(d)}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    <div className="row-list">
                      {dayData?.events.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          className="badge badge-sage"
                          style={{ justifyContent: 'flex-start', width: '100%' }}
                          onClick={() => openEditEventModal(ev)}
                        >
                          {ev.title}
                        </button>
                      ))}
                      {dayData?.tasks.map((t) => (
                        <span key={t.id} className="badge badge-terracotta">
                          {t.title}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(calendarMode === 'day' || calendarMode === 'month') && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>
                  {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                  })}
                </h3>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openNewEventModal(selectedDate)}
                >
                  <Plus size={14} />
                  Add event
                </button>
              </div>
              {(() => {
                const dayData = itemsByDate.get(selectedDate);
                if (!dayData || (dayData.events.length === 0 && dayData.tasks.length === 0)) {
                  return <div className="empty-state">Nothing scheduled for this day.</div>;
                }
                return (
                  <div className="row-list">
                    {dayData.events.map((ev) => (
                      <div key={ev.id} className="row-item">
                        <div>
                          <div style={{ fontWeight: 600 }}>{ev.title}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            {ev.allDay
                              ? 'All day'
                              : `${new Date(ev.startInstant).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – ${new Date(ev.endInstant).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => openEditEventModal(ev)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => void deleteRecord(ev.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                    {dayData.tasks.map((t) => (
                      <div key={t.id} className="row-item">
                        <div className="row-item-main">
                          <button
                            type="button"
                            className={`check-circle ${t.done ? 'checked' : ''}`}
                            onClick={() => void toggleTaskDone(t.id)}
                          >
                            {t.done && <Check size={13} />}
                          </button>
                          <div>
                            <div style={{ fontWeight: 600 }}>{t.title}</div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--terracotta)' }}>
                              Task due
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </section>
          )}

          {calendarMode === 'agenda' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Upcoming Agenda</h3>
              {events.length === 0 ? (
                <div className="empty-state">No calendar events yet.</div>
              ) : (
                <div className="row-list">
                  {[...events]
                    .sort((a, b) => a.startInstant.localeCompare(b.startInstant))
                    .map((ev) => (
                      <div key={ev.id} className="row-item">
                        <div>
                          <div style={{ fontWeight: 600 }}>{ev.title}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }} className="tabular-nums">
                            {toPlainDate(new Date(ev.startInstant))} ·{' '}
                            {ev.allDay
                              ? 'All day'
                              : new Date(ev.startInstant).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => openEditEventModal(ev)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => void deleteRecord(ev.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Event Modal */}
          {eventModalOpen && (
            <div
              className="modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={editingEventId ? 'Edit event' : 'New event'}
              onClick={(e) => {
                if (e.target === e.currentTarget) setEventModalOpen(false);
              }}
            >
              <div className="modal-dialog">
                <div className="modal-header">
                  <h3 className="serif-heading" style={{ fontSize: '1.25rem' }}>
                    {editingEventId ? 'Edit Event' : 'New Event'}
                  </h3>
                  <button
                    type="button"
                    className="btn-icon"
                    onClick={() => setEventModalOpen(false)}
                  >
                    <X size={18} />
                  </button>
                </div>
                <form onSubmit={handleSaveEvent}>
                  <div className="modal-body">
                    <div className="field-group">
                      <label className="field-label" htmlFor="cal-ev-title">
                        Title
                      </label>
                      <input
                        id="cal-ev-title"
                        className="input"
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        autoFocus
                      />
                    </div>
                    <div className="grid-2">
                      <div className="field-group">
                        <label className="field-label" htmlFor="cal-ev-date">
                          Date
                        </label>
                        <input
                          id="cal-ev-date"
                          type="date"
                          className="input"
                          value={evDate}
                          onChange={(e) => setEvDate(e.target.value)}
                        />
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 22 }}>
                        <input
                          type="checkbox"
                          checked={evAllDay}
                          onChange={(e) => setEvAllDay(e.target.checked)}
                          style={{ width: 18, height: 18 }}
                        />
                        All day
                      </label>
                    </div>
                    {!evAllDay && (
                      <div className="grid-2">
                        <div className="field-group">
                          <label className="field-label" htmlFor="cal-ev-start">
                            Start
                          </label>
                          <input
                            id="cal-ev-start"
                            type="time"
                            className="input"
                            value={evStartTime}
                            onChange={(e) => setEvStartTime(e.target.value)}
                          />
                        </div>
                        <div className="field-group">
                          <label className="field-label" htmlFor="cal-ev-end">
                            End
                          </label>
                          <input
                            id="cal-ev-end"
                            type="time"
                            className="input"
                            value={evEndTime}
                            onChange={(e) => setEvEndTime(e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                    <div className="grid-3">
                      <div className="field-group">
                        <label className="field-label" htmlFor="cal-ev-loc">
                          Location
                        </label>
                        <input
                          id="cal-ev-loc"
                          className="input"
                          value={evLocation}
                          onChange={(e) => setEvLocation(e.target.value)}
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="cal-ev-rem">
                          Reminder
                        </label>
                        <select
                          id="cal-ev-rem"
                          className="select"
                          value={evReminderMins}
                          onChange={(e) => setEvReminderMins(e.target.value)}
                        >
                          <option value="none">None</option>
                          <option value="0">At start</option>
                          <option value="15">15 min before</option>
                          <option value="60">1 hr before</option>
                        </select>
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="cal-ev-rec">
                          Repeat
                        </label>
                        <select
                          id="cal-ev-rec"
                          className="select"
                          value={evRecurrence}
                          onChange={(e) => setEvRecurrence(e.target.value as RecurrenceFreq)}
                        >
                          <option value="none">None</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                        </select>
                      </div>
                    </div>
                    <div className="field-group">
                      <label className="field-label" htmlFor="cal-ev-notes">
                        Notes
                      </label>
                      <textarea
                        id="cal-ev-notes"
                        className="textarea"
                        rows={2}
                        value={evNotes}
                        onChange={(e) => setEvNotes(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="modal-footer">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setEventModalOpen(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary">
                      Save event
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================== PROJECTS ======================== */}
      {section === 'projects' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form onSubmit={handleCreateProject} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderKanban size={18} style={{ color: 'var(--sage)' }} />
              <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>New Project</h3>
            </div>
            <div className="grid-2">
              <input
                className="input"
                value={projTitle}
                onChange={(e) => setProjTitle(e.target.value)}
                placeholder="Project name…"
              />
              <input
                type="date"
                className="input"
                value={projTargetDate}
                onChange={(e) => setProjTargetDate(e.target.value)}
              />
            </div>
            <input
              className="input"
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder="Short outcome or description (optional)"
            />
            <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
              <Plus size={15} />
              Create Project
            </button>
          </form>

          {projects.length === 0 ? (
            <div className="empty-state">No projects yet.</div>
          ) : (
            <div className="grid-2">
              {projects.map((project) => {
                const linkedTasks = tasks.filter((t) => t.projectId === project.id);
                return (
                  <article key={project.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <h4 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{project.title}</h4>
                        {project.description && (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            {project.description}
                          </p>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <select
                          className="select"
                          style={{ padding: '4px 8px', fontSize: '0.8rem', width: 'auto' }}
                          value={project.status}
                          onChange={(e) =>
                            void updateRecord<ProjectRecord>(project.id, {
                              status: e.target.value as ProjectRecord['status'],
                            })
                          }
                        >
                          <option value="active">Active</option>
                          <option value="paused">Paused</option>
                          <option value="completed">Completed</option>
                        </select>
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Delete ${project.title}`}
                          onClick={() => void deleteRecord(project.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {project.targetDate && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }} className="tabular-nums">
                        Target: {project.targetDate}
                      </div>
                    )}

                    <div>
                      <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                        MILESTONES ({project.milestones.filter((m) => m.done).length}/{project.milestones.length})
                      </div>
                      <div className="row-list">
                        {project.milestones.map((m) => (
                          <label key={m.id} className="row-item" style={{ padding: '7px 10px', cursor: 'pointer' }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <input
                                type="checkbox"
                                checked={m.done}
                                onChange={() => void handleToggleMilestone(project, m.id)}
                              />
                              <span style={{ textDecoration: m.done ? 'line-through' : 'none' }}>
                                {m.title}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                        <input
                          className="input"
                          style={{ padding: '7px 10px' }}
                          value={milestoneDraftByProject[project.id] ?? ''}
                          onChange={(e) =>
                            setMilestoneDraftByProject((prev) => ({
                              ...prev,
                              [project.id]: e.target.value,
                            }))
                          }
                          placeholder="Add milestone…"
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleAddMilestone(project)}
                        >
                          Add
                        </button>
                      </div>
                    </div>

                    {linkedTasks.length > 0 && (
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        Linked tasks: {linkedTasks.filter((t) => !t.done).length} open,{' '}
                        {linkedTasks.filter((t) => t.done).length} done
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================== HABITS ======================== */}
      {section === 'habits' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="notice-banner sage">
            <CalendarIcon size={17} style={{ flexShrink: 0, color: 'var(--sage)' }} />
            <span>
              Calm check-ins without streak pressure. Tap any recent day to record when you showed
              up.
            </span>
          </div>

          <form onSubmit={handleCreateHabit} className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div className="field-group" style={{ flex: '1 1 220px' }}>
              <label className="field-label" htmlFor="hab-title">
                Habit or routine
              </label>
              <input
                id="hab-title"
                className="input"
                value={habitTitle}
                onChange={(e) => setHabitTitle(e.target.value)}
                placeholder="Walk outside, read 10 pages, stretch…"
              />
            </div>
            <div className="field-group" style={{ width: 140 }}>
              <label className="field-label" htmlFor="hab-cad">
                Cadence
              </label>
              <select
                id="hab-cad"
                className="select"
                value={habitCadence}
                onChange={(e) => setHabitCadence(e.target.value as HabitRecord['cadence'])}
              >
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <div className="field-group" style={{ width: 140 }}>
              <label className="field-label" htmlFor="hab-time">
                Routine
              </label>
              <select
                id="hab-time"
                className="select"
                value={habitTime}
                onChange={(e) => setHabitTime(e.target.value as HabitRecord['routineTime'])}
              >
                <option value="morning">Morning</option>
                <option value="afternoon">Afternoon</option>
                <option value="evening">Evening</option>
                <option value="anytime">Anytime</option>
              </select>
            </div>
            <button type="submit" className="btn btn-primary">
              <Plus size={16} />
              Add
            </button>
          </form>

          {habits.length === 0 ? (
            <div className="empty-state">No habits yet.</div>
          ) : (
            <div className="row-list">
              {habits.map((habit) => (
                <div key={habit.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: '1rem' }}>{habit.title}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                        {habit.routineTime} · {habit.cadence}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={`Delete ${habit.title}`}
                      onClick={() => void deleteRecord(habit.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {last7Days.map((d) => {
                      const done = habit.completedDates.includes(d);
                      const label = new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
                        weekday: 'short',
                      });
                      return (
                        <button
                          key={d}
                          type="button"
                          className={`chip ${done ? 'active' : ''}`}
                          onClick={() => void toggleHabitDate(habit.id, d)}
                        >
                          {done && <Check size={12} />}
                          <span>
                            {label} {Number(d.slice(8))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ======================== GOALS ======================== */}
      {section === 'goals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form onSubmit={handleCreateGoal} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Target size={18} style={{ color: 'var(--terracotta)' }} />
              <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>New Goal</h3>
            </div>
            <div className="grid-3">
              <div className="field-group">
                <label className="field-label" htmlFor="g-title">
                  Title
                </label>
                <input
                  id="g-title"
                  className="input"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="Emergency fund, finish book, pay off card…"
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="g-cat">
                  Category
                </label>
                <select
                  id="g-cat"
                  className="select"
                  value={goalCategory}
                  onChange={(e) => setGoalCategory(e.target.value as GoalRecord['category'])}
                >
                  <option value="savings">Savings</option>
                  <option value="debt">Debt payoff</option>
                  <option value="life">Life</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="g-date">
                  Target date
                </label>
                <input
                  id="g-date"
                  type="date"
                  className="input"
                  value={goalTargetDate}
                  onChange={(e) => setGoalTargetDate(e.target.value)}
                />
              </div>
            </div>
            {goalCategory !== 'life' && (
              <div className="grid-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="g-curr">
                    Current amount ({settings.defaultCurrency})
                  </label>
                  <input
                    id="g-curr"
                    className="input tabular-nums"
                    inputMode="decimal"
                    value={goalCurrentAmt}
                    onChange={(e) => setGoalCurrentAmt(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="g-targ">
                    Target amount ({settings.defaultCurrency})
                  </label>
                  <input
                    id="g-targ"
                    className="input tabular-nums"
                    inputMode="decimal"
                    value={goalTargetAmt}
                    onChange={(e) => setGoalTargetAmt(e.target.value)}
                    placeholder="10000.00"
                  />
                </div>
              </div>
            )}
            <input
              className="input"
              value={goalNotes}
              onChange={(e) => setGoalNotes(e.target.value)}
              placeholder="Notes (optional)"
            />
            <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
              <Plus size={15} />
              Add Goal
            </button>
          </form>

          {goals.length === 0 ? (
            <div className="empty-state">No goals added yet.</div>
          ) : (
            <div className="grid-2">
              {goals.map((goal) => {
                const pct =
                  goal.targetMinor && goal.targetMinor > 0 && goal.currentMinor !== null
                    ? Math.min(100, Math.round((goal.currentMinor / goal.targetMinor) * 100))
                    : null;
                return (
                  <article key={goal.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="badge badge-sage" style={{ textTransform: 'capitalize' }}>
                            {goal.category}
                          </span>
                          {goal.completed && <span className="badge badge-terracotta">Completed</span>}
                        </div>
                        <h4 style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: 6 }}>
                          {goal.title}
                        </h4>
                      </div>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label={`Delete ${goal.title}`}
                        onClick={() => void deleteRecord(goal.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    {pct !== null && (
                      <>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', color: 'var(--text-secondary)' }} className="tabular-nums">
                          <span>
                            {formatMoneyMinor(goal.currentMinor ?? 0, goal.currency)} /{' '}
                            {formatMoneyMinor(goal.targetMinor ?? 0, goal.currency)}
                          </span>
                          <strong>{pct}%</strong>
                        </div>
                      </>
                    )}

                    {goal.notes && (
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {goal.notes}
                      </p>
                    )}

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      {goal.category !== 'life' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            const next = (goal.currentMinor ?? 0) + 10000;
                            void updateRecord<GoalRecord>(goal.id, {
                              currentMinor: next,
                              completed:
                                goal.targetMinor !== null && next >= goal.targetMinor
                                  ? true
                                  : goal.completed,
                            });
                          }}
                        >
                          +100 {goal.currency}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void updateRecord<GoalRecord>(goal.id, {
                            completed: !goal.completed,
                          })
                        }
                      >
                        <Check size={14} />
                        {goal.completed ? 'Reopen' : 'Mark completed'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
