import type { EventRecord, RecurrenceFreq, TaskRecord } from '../types/domain';

const PLAIN_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidPlainDate(dateStr: string): boolean {
  const m = PLAIN_DATE_RE.exec(dateStr);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function todayPlainDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentPlainMonth(now = new Date()): string {
  return todayPlainDate(now).slice(0, 7);
}

export function parsePlainDateParts(dateStr: string): { year: number; month: number; day: number } {
  const m = PLAIN_DATE_RE.exec(dateStr);
  if (!m || !isValidPlainDate(dateStr)) {
    throw new Error(`Invalid plain calendar date: "${dateStr}"`);
  }
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
  };
}

export function formatPlainDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysPlain(dateStr: string, days: number): string {
  const { year, month, day } = parsePlainDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatPlainDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonthsPlain(dateStr: string, months: number): string {
  const { year, month, day } = parsePlainDateParts(dateStr);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthZero = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthZero + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return formatPlainDateParts(targetYear, targetMonthZero + 1, clampedDay);
}

export function nextRecurrenceDate(dateStr: string, freq: RecurrenceFreq): string | null {
  switch (freq) {
    case 'none':
      return null;
    case 'daily':
      return addDaysPlain(dateStr, 1);
    case 'weekly':
      return addDaysPlain(dateStr, 7);
    case 'monthly':
      return addMonthsPlain(dateStr, 1);
    case 'yearly':
      return addMonthsPlain(dateStr, 12);
  }
}

/**
 * PRD 6.3: Each recurring occurrence gets a deterministic ID derived from rule ID and date
 * (`ruleId:YYYY-MM-DD`), so two offline devices cannot create duplicate occurrences.
 */
export function buildRecurringOccurrenceId(ruleId: string, occurrenceDate: string): string {
  parsePlainDateParts(occurrenceDate);
  return `${ruleId}:${occurrenceDate}`;
}

export function createNextTaskOccurrence(
  task: TaskRecord,
  deviceId: string,
  now = new Date()
): TaskRecord | null {
  if (task.recurrence === 'none') return null;
  const baseDate = task.occurrenceDate ?? task.dueDate ?? todayPlainDate(now);
  const nextDate = nextRecurrenceDate(baseDate, task.recurrence);
  if (!nextDate) return null;

  const ruleId = task.recurrenceRuleId ?? task.id;
  const nextId = buildRecurringOccurrenceId(ruleId, nextDate);
  const ts = now.toISOString();

  return {
    ...task,
    id: nextId,
    done: false,
    inbox: false,
    dueDate: nextDate,
    recurrenceRuleId: ruleId,
    occurrenceDate: nextDate,
    subtasks: task.subtasks.map((s) => ({ ...s, done: false })),
    revision: 0,
    clock: 0,
    updatedBy: deviceId,
    createdAt: ts,
    updatedAt: ts,
    conflicts: [],
  };
}

export function expandRecurringOccurrences(
  anchorDate: string,
  freq: RecurrenceFreq,
  rangeStart: string,
  rangeEnd: string,
  maxOccurrences = 366
): string[] {
  if (!isValidPlainDate(anchorDate)) return [];
  if (freq === 'none') {
    return anchorDate >= rangeStart && anchorDate <= rangeEnd ? [anchorDate] : [];
  }
  const results: string[] = [];
  let cursor: string | null = anchorDate;
  let guard = 0;
  while (cursor && cursor <= rangeEnd && guard < maxOccurrences) {
    if (cursor >= rangeStart) {
      results.push(cursor);
    }
    cursor = nextRecurrenceDate(cursor, freq);
    guard += 1;
  }
  return results;
}

export function formatPlainDate(dateStr: string, locale = 'en-US'): string {
  const { year, month, day } = parsePlainDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

export function instantToPlainDateInTimeZone(isoInstant: string, timeZone: string): string {
  const dt = new Date(isoInstant);
  if (Number.isNaN(dt.getTime())) {
    return todayPlainDate();
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC date
  }
  return dt.toISOString().slice(0, 10);
}

export function formatEventTimeRange(event: EventRecord, locale = 'en-US'): string {
  if (event.allDay) {
    return 'All day';
  }
  const start = new Date(event.startInstant);
  const end = new Date(event.endInstant);
  if (Number.isNaN(start.getTime())) return '';
  try {
    const fmt = new Intl.DateTimeFormat(locale, {
      timeZone: event.timeZone || 'UTC',
      hour: 'numeric',
      minute: '2-digit',
    });
    return Number.isNaN(end.getTime())
      ? fmt.format(start)
      : `${fmt.format(start)} – ${fmt.format(end)}`;
  } catch {
    return start.toISOString().slice(11, 16);
  }
}

export function getMonthGridDates(monthStr: string): string[] {
  const [y, m] = monthStr.split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const startOffset = (firstDay.getUTCDay() + 6) % 7; // Monday = 0
  const startDate = formatPlainDateParts(y, m, 1);
  const gridStart = addDaysPlain(startDate, -startOffset);
  const days: string[] = [];
  for (let i = 0; i < 42; i++) {
    days.push(addDaysPlain(gridStart, i));
  }
  return days;
}
