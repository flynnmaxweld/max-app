import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useApp } from '../../state/AppContext';
import type { QuickAddKind } from '../../state/appTypes';
import type { JournalRecord, RecurrenceFreq } from '../../types/domain';

const QUICK_CATEGORIES = [
  'Food',
  'Groceries',
  'Transport',
  'Bills',
  'Health',
  'Shopping',
  'Salary',
  'Other',
];

const MOODS: Array<NonNullable<JournalRecord['mood']>> = [
  'calm',
  'focused',
  'grateful',
  'tired',
  'heavy',
];

function localDateIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseMinorUnits(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export const QuickAddModal: React.FC = () => {
  const {
    quickAddOpen,
    setQuickAddOpen,
    quickAddInitialKind,
    accounts,
    projects,
    settings,
    createRecord,
    pushToast,
  } = useApp();

  const [kind, setKind] = useState<QuickAddKind>('task');
  const [saving, setSaving] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragYRef = useRef(0);

  // Task fields
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState<string>(localDateIso(0));
  const [taskInbox, setTaskInbox] = useState(false);
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskReminder, setTaskReminder] = useState('');
  const [taskProjectId, setTaskProjectId] = useState('');
  const [taskRecurrence, setTaskRecurrence] = useState<RecurrenceFreq>('none');

  // Transaction fields
  const [txType, setTxType] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('Food');
  const [txAccountId, setTxAccountId] = useState('');
  const [txToAccountId, setTxToAccountId] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txDate, setTxDate] = useState(localDateIso(0));

  // Note fields
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteTags, setNoteTags] = useState('');
  const [notePinned, setNotePinned] = useState(false);

  // Event fields
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(localDateIso(0));
  const [eventStartTime, setEventStartTime] = useState('09:00');
  const [eventEndTime, setEventEndTime] = useState('10:00');
  const [eventAllDay, setEventAllDay] = useState(false);
  const [eventLocation, setEventLocation] = useState('');
  const [eventReminderMins, setEventReminderMins] = useState<string>('15');

  // Journal fields
  const [journalDate, setJournalDate] = useState(localDateIso(0));
  const [journalMood, setJournalMood] = useState<JournalRecord['mood']>('calm');
  const [journalText, setJournalText] = useState('');

  useEffect(() => {
    if (!quickAddOpen) return;
    setKind(quickAddInitialKind);
    setShowMore(false);
    setTaskTitle('');
    setTaskDue(localDateIso(0));
    setTaskInbox(false);
    setTaskPriority('medium');
    setTaskReminder('');
    setTaskProjectId('');
    setTaskRecurrence('none');

    setTxType('expense');
    setTxAmount('');
    setTxCategory('Food');
    setTxAccountId(accounts[0]?.id ?? '');
    setTxToAccountId(accounts[1]?.id ?? '');
    setTxNote('');
    setTxDate(localDateIso(0));

    setNoteTitle('');
    setNoteBody('');
    setNoteTags('');
    setNotePinned(false);

    setEventTitle('');
    setEventDate(localDateIso(0));
    setEventStartTime('09:00');
    setEventEndTime('10:00');
    setEventAllDay(false);
    setEventLocation('');
    setEventReminderMins('15');

    setJournalDate(localDateIso(0));
    setJournalMood('calm');
    setJournalText('');
  }, [quickAddOpen, quickAddInitialKind, accounts]);

  if (!quickAddOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (kind === 'task') {
        if (!taskTitle.trim()) {
          pushToast('Enter a task title.', 'warning');
          return;
        }
        await createRecord('task', {
          title: taskTitle.trim(),
          notes: '',
          done: false,
          inbox: taskInbox,
          dueDate: taskInbox ? null : taskDue || null,
          priority: taskPriority,
          subtasks: [],
          recurrence: taskRecurrence,
          projectId: taskProjectId || null,
          reminderTime: taskReminder || null,
        });
        pushToast('Task saved on device.', 'success');
      } else if (kind === 'transaction') {
        const minor = parseMinorUnits(txAmount);
        if (minor <= 0) {
          pushToast('Enter an amount greater than 0.', 'warning');
          return;
        }
        let accountId = txAccountId || accounts[0]?.id;
        if (!accountId) {
          const created = await createRecord('account', {
            name: 'Cash',
            type: 'cash',
            currency: settings.defaultCurrency || 'INR',
            openingBalanceMinor: 0,
          });
          accountId = created.id;
        }
        await createRecord('transaction', {
          txType,
          amountMinor: minor,
          accountId,
          toAccountId: txType === 'transfer' ? txToAccountId || null : null,
          category: txType === 'transfer' ? 'Transfer' : txCategory,
          merchantOrNote: txNote.trim(),
          date: txDate || localDateIso(0),
          isRecurringBill: false,
          recurrence: 'none',
        });
        pushToast('Transaction saved on device.', 'success');
      } else if (kind === 'note') {
        const body = noteBody.trim();
        const title = noteTitle.trim() || body.split('\n')[0]?.slice(0, 60) || 'Quick Note';
        if (!body && !noteTitle.trim()) {
          pushToast('Write a title or note first.', 'warning');
          return;
        }
        const tags = noteTags
          .split(',')
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean);
        await createRecord('note', {
          title,
          parentId: null,
          contentHtml: body
            ? body
                .split('\n')
                .map((line) => `<p>${escapeHtml(line)}</p>`)
                .join('')
            : '<p></p>',
          contentText: body,
          yjsUpdateB64: null,
          pinned: notePinned,
          tags,
        });
        pushToast('Note saved on device.', 'success');
      } else if (kind === 'event') {
        if (!eventTitle.trim()) {
          pushToast('Enter an event title.', 'warning');
          return;
        }
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const startDt = eventAllDay
          ? new Date(`${eventDate}T00:00:00`)
          : new Date(`${eventDate}T${eventStartTime || '09:00'}:00`);
        const endDt = eventAllDay
          ? new Date(`${eventDate}T23:59:00`)
          : new Date(`${eventDate}T${eventEndTime || '10:00'}:00`);
        await createRecord('event', {
          title: eventTitle.trim(),
          notes: '',
          startInstant: startDt.toISOString(),
          endInstant: endDt.toISOString(),
          timeZone: tz,
          allDay: eventAllDay,
          location: eventLocation.trim(),
          reminderMinutesBefore:
            eventReminderMins === 'none' ? null : Number(eventReminderMins) || 15,
          recurrence: 'none',
        });
        pushToast('Event saved on device.', 'success');
      } else if (kind === 'journal') {
        const text = journalText.trim();
        if (!text) {
          pushToast('Write a few words before saving.', 'warning');
          return;
        }
        await createRecord('journal', {
          date: journalDate || localDateIso(0),
          prompt: 'Quick reflection',
          mood: journalMood,
          contentHtml: text
            .split('\n')
            .map((line) => `<p>${escapeHtml(line)}</p>`)
            .join(''),
          contentText: text,
          yjsUpdateB64: null,
        });
        pushToast('Journal entry saved on device.', 'success');
      }
      setQuickAddOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    dragStartYRef.current = t.clientY;
    dragYRef.current = 0;
  };
  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t || dragStartYRef.current === null) return;
    const dy = t.clientY - dragStartYRef.current;
    if (dy > 0) {
      dragYRef.current = dy;
      setSheetDragY(dy);
    }
  };
  const handleSheetTouchEnd = () => {
    dragStartYRef.current = null;
    if (dragYRef.current > 84) {
      setQuickAddOpen(false);
    }
    dragYRef.current = 0;
    setSheetDragY(0);
  };

  return (
    <div
      className="modal-backdrop qa-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setQuickAddOpen(false);
      }}
    >
      <div
        className="modal-dialog qa-half-sheet"
        style={{
          transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
          transition: sheetDragY > 0 ? 'none' : undefined,
        }}
      >
        <div
          className="qa-sheet-handle-area"
          onTouchStart={handleSheetTouchStart}
          onTouchMove={handleSheetTouchMove}
          onTouchEnd={handleSheetTouchEnd}
          onTouchCancel={handleSheetTouchEnd}
        >
          <div className="qa-sheet-handle" aria-hidden="true" />
        </div>
        <div
          className="modal-header"
          onTouchStart={handleSheetTouchStart}
          onTouchMove={handleSheetTouchMove}
          onTouchEnd={handleSheetTouchEnd}
          onTouchCancel={handleSheetTouchEnd}
        >
          <h2 id="quick-add-title" className="serif-heading" style={{ fontSize: '1.25rem' }}>
            Quick Add
          </h2>
          <button
            type="button"
            className="btn-icon"
            aria-label="Close quick add"
            onClick={() => setQuickAddOpen(false)}
          >
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="pill-tabs" style={{ width: '100%' }}>
              {(
                [
                  ['task', 'Task'],
                  ['transaction', 'Money'],
                  ['note', 'Note'],
                  ['event', 'Event'],
                  ['journal', 'Journal'],
                ] as Array<[QuickAddKind, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`pill-tab ${kind === id ? 'active' : ''}`}
                  style={{ flex: 1, padding: '6px 8px' }}
                  onClick={() => {
                    setKind(id);
                    setShowMore(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {kind === 'task' && (
              <>
                <div className="field-group">
                  <label className="field-label" htmlFor="qa-task-title">
                    What needs doing?
                  </label>
                  <input
                    id="qa-task-title"
                    className="input"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Pay internet bill, call clinic, review draft…"
                    autoFocus
                    enterKeyHint="done"
                  />
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`chip ${!taskInbox && taskDue === localDateIso(0) ? 'active' : ''}`}
                    onClick={() => {
                      setTaskInbox(false);
                      setTaskDue(localDateIso(0));
                    }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className={`chip ${!taskInbox && taskDue === localDateIso(1) ? 'active' : ''}`}
                    onClick={() => {
                      setTaskInbox(false);
                      setTaskDue(localDateIso(1));
                    }}
                  >
                    Tomorrow
                  </button>
                  <button
                    type="button"
                    className={`chip ${taskInbox ? 'active' : ''}`}
                    onClick={() => setTaskInbox(true)}
                  >
                    Inbox (no date)
                  </button>
                </div>
                {showMore && (
                  <>
                    <div className="grid-2">
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-task-due">
                          Due date
                        </label>
                        <input
                          id="qa-task-due"
                          type="date"
                          className="input"
                          disabled={taskInbox}
                          value={taskDue}
                          onChange={(e) => setTaskDue(e.target.value)}
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-task-priority">
                          Priority
                        </label>
                        <select
                          id="qa-task-priority"
                          className="select"
                          value={taskPriority}
                          onChange={(e) =>
                            setTaskPriority(e.target.value as 'low' | 'medium' | 'high')
                          }
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid-3">
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-task-rem">
                          Reminder
                        </label>
                        <input
                          id="qa-task-rem"
                          type="time"
                          className="input"
                          value={taskReminder}
                          onChange={(e) => setTaskReminder(e.target.value)}
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-task-rep">
                          Repeat
                        </label>
                        <select
                          id="qa-task-rep"
                          className="select"
                          value={taskRecurrence}
                          onChange={(e) => setTaskRecurrence(e.target.value as RecurrenceFreq)}
                        >
                          <option value="none">Does not repeat</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                        </select>
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-task-proj">
                          Project
                        </label>
                        <select
                          id="qa-task-proj"
                          className="select"
                          value={taskProjectId}
                          onChange={(e) => setTaskProjectId(e.target.value)}
                        >
                          <option value="">None</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {kind === 'transaction' && (
              <>
                <div className="pill-tabs">
                  {(['expense', 'income', 'transfer'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`pill-tab ${txType === t ? 'active' : ''}`}
                      style={{ flex: 1, textTransform: 'capitalize' }}
                      onClick={() => setTxType(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="grid-2">
                  <div className="field-group">
                    <label className="field-label" htmlFor="qa-tx-amt">
                      Amount ({settings.defaultCurrency})
                    </label>
                    <input
                      id="qa-tx-amt"
                      className="input tabular-nums"
                      inputMode="decimal"
                      value={txAmount}
                      onChange={(e) => setTxAmount(e.target.value)}
                      placeholder="0.00"
                      autoFocus
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="qa-tx-date">
                      Date
                    </label>
                    <input
                      id="qa-tx-date"
                      type="date"
                      className="input"
                      value={txDate}
                      onChange={(e) => setTxDate(e.target.value)}
                    />
                  </div>
                </div>

                {txType !== 'transfer' && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {QUICK_CATEGORIES.map((cat) => (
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
                )}

                {showMore && (
                  <div className="grid-2">
                    <div className="field-group">
                      <label className="field-label" htmlFor="qa-tx-date">
                        Date
                      </label>
                      <input
                        id="qa-tx-date"
                        type="date"
                        className="input"
                        value={txDate}
                        onChange={(e) => setTxDate(e.target.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label className="field-label" htmlFor="qa-tx-acc">
                        {txType === 'transfer' ? 'From account' : 'Account'}
                      </label>
                      <select
                        id="qa-tx-acc"
                        className="select"
                        value={txAccountId}
                        onChange={(e) => setTxAccountId(e.target.value)}
                      >
                        {accounts.length === 0 ? (
                          <option value="">Cash (created automatically)</option>
                        ) : (
                          accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.currency})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    {txType === 'transfer' ? (
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-tx-to-acc">
                          To account
                        </label>
                        <select
                          id="qa-tx-to-acc"
                          className="select"
                          value={txToAccountId}
                          onChange={(e) => setTxToAccountId(e.target.value)}
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.currency})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-tx-note">
                          Merchant or note
                        </label>
                        <input
                          id="qa-tx-note"
                          className="input"
                          value={txNote}
                          onChange={(e) => setTxNote(e.target.value)}
                          placeholder="Optional"
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {kind === 'note' && (
              <>
                <div className="field-group">
                  <label className="field-label" htmlFor="qa-note-title">
                    Title (optional)
                  </label>
                  <input
                    id="qa-note-title"
                    className="input"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Captured thought…"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="qa-note-body">
                    Note
                  </label>
                  <textarea
                    id="qa-note-body"
                    className="textarea"
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Capture anything without picking a folder…"
                    autoFocus
                  />
                </div>
                {showMore && (
                  <div className="grid-2">
                    <div className="field-group">
                      <label className="field-label" htmlFor="qa-note-tags">
                        Tags (comma-separated)
                      </label>
                      <input
                        id="qa-note-tags"
                        className="input"
                        value={noteTags}
                        onChange={(e) => setNoteTags(e.target.value)}
                        placeholder="ideas, reading"
                      />
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 22, fontSize: '0.9rem' }}>
                      <input
                        type="checkbox"
                        checked={notePinned}
                        onChange={(e) => setNotePinned(e.target.checked)}
                        style={{ width: 18, height: 18 }}
                      />
                      Pin to top of Library
                    </label>
                  </div>
                )}
              </>
            )}

            {kind === 'event' && (
              <>
                <div className="grid-2">
                  <div className="field-group">
                    <label className="field-label" htmlFor="qa-ev-title">
                      Event title
                    </label>
                    <input
                      id="qa-ev-title"
                      className="input"
                      value={eventTitle}
                      onChange={(e) => setEventTitle(e.target.value)}
                      placeholder="Dentist appointment, dinner, flight…"
                      autoFocus
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="qa-ev-date">
                      Date
                    </label>
                    <input
                      id="qa-ev-date"
                      type="date"
                      className="input"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                    />
                  </div>
                </div>
                {showMore && (
                  <>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
                      <input
                        type="checkbox"
                        checked={eventAllDay}
                        onChange={(e) => setEventAllDay(e.target.checked)}
                        style={{ width: 18, height: 18 }}
                      />
                      All day
                    </label>
                    {!eventAllDay && (
                      <div className="grid-2">
                        <div className="field-group">
                          <label className="field-label" htmlFor="qa-ev-start">
                            Start
                          </label>
                          <input
                            id="qa-ev-start"
                            type="time"
                            className="input"
                            value={eventStartTime}
                            onChange={(e) => setEventStartTime(e.target.value)}
                          />
                        </div>
                        <div className="field-group">
                          <label className="field-label" htmlFor="qa-ev-end">
                            End
                          </label>
                          <input
                            id="qa-ev-end"
                            type="time"
                            className="input"
                            value={eventEndTime}
                            onChange={(e) => setEventEndTime(e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                    <div className="grid-2">
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-ev-loc">
                          Location
                        </label>
                        <input
                          id="qa-ev-loc"
                          className="input"
                          value={eventLocation}
                          onChange={(e) => setEventLocation(e.target.value)}
                          placeholder="Optional"
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="qa-ev-rem">
                          Reminder
                        </label>
                        <select
                          id="qa-ev-rem"
                          className="select"
                          value={eventReminderMins}
                          onChange={(e) => setEventReminderMins(e.target.value)}
                        >
                          <option value="none">No reminder</option>
                          <option value="0">At time of event</option>
                          <option value="15">15 minutes before</option>
                          <option value="60">1 hour before</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {kind === 'journal' && (
              <>
                <div className="grid-2">
                  <div className="field-group">
                    <label className="field-label" htmlFor="qa-j-date">
                      Date
                    </label>
                    <input
                      id="qa-j-date"
                      type="date"
                      className="input"
                      value={journalDate}
                      onChange={(e) => setJournalDate(e.target.value)}
                    />
                  </div>
                  <div className="field-group">
                    <span className="field-label">Mood (optional)</span>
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
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="qa-j-text">
                    A few lines from today
                  </label>
                  <textarea
                    id="qa-j-text"
                    className="textarea"
                    rows={4}
                    value={journalText}
                    onChange={(e) => setJournalText(e.target.value)}
                    placeholder="What stood out today?"
                    autoFocus
                  />
                </div>
              </>
            )}
            <button
              type="button"
              className="minimal-more-toggle"
              onClick={() => setShowMore((v) => !v)}
            >
              {showMore ? <ChevronUp size={15} strokeWidth={1.5} /> : <ChevronDown size={15} strokeWidth={1.5} />}
              <span>{showMore ? 'Fewer options' : 'More options'}</span>
            </button>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={() => setQuickAddOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Check size={16} />
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
