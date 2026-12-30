import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import type { EventRecord, TaskRecord } from '../types/domain';
import { addDaysPlain, isValidPlainDate } from './dates';

export interface ReminderItem {
  id: string;
  recordId: string;
  kind: 'task' | 'event';
  title: string;
  triggerAt: Date;
  body: string;
}

export interface MissedReminderItem {
  id: string;
  recordId: string;
  kind: 'task' | 'event';
  title: string;
  scheduledAtIso: string;
  body: string;
}

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function hashIdToNotificationInt(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) % 2_000_000_000;
  return positive === 0 ? 1 : positive;
}

function buildTaskTriggerDate(task: TaskRecord): Date | null {
  if (task.deleted || task.done || !task.dueDate || !task.reminderTime) return null;
  if (!isValidPlainDate(task.dueDate)) return null;
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(task.reminderTime.trim());
  if (!timeMatch) return null;
  const [y, m, d] = task.dueDate.split('-').map(Number);
  const hh = Number(timeMatch[1]);
  const mm = Number(timeMatch[2]);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function buildEventTriggerDate(event: EventRecord): Date | null {
  if (event.deleted || event.reminderMinutesBefore === null) return null;
  const start = new Date(event.startInstant);
  if (Number.isNaN(start.getTime())) return null;
  return new Date(start.getTime() - event.reminderMinutesBefore * 60_000);
}

export function collectUpcomingReminders(
  tasks: TaskRecord[],
  events: EventRecord[],
  now = new Date(),
  horizonHours = 48
): ReminderItem[] {
  const nowMs = now.getTime();
  const maxMs = nowMs + horizonHours * 3_600_000;
  const items: ReminderItem[] = [];

  for (const task of tasks) {
    const triggerAt = buildTaskTriggerDate(task);
    if (!triggerAt) continue;
    const ms = triggerAt.getTime();
    if (ms >= nowMs && ms <= maxMs) {
      items.push({
        id: `task:${task.id}`,
        recordId: task.id,
        kind: 'task',
        title: task.title,
        triggerAt,
        body: task.dueDate ? `Task due ${task.dueDate}` : 'Scheduled task reminder',
      });
    }
  }

  for (const event of events) {
    const triggerAt = buildEventTriggerDate(event);
    if (!triggerAt) continue;
    const ms = triggerAt.getTime();
    if (ms >= nowMs && ms <= maxMs) {
      items.push({
        id: `event:${event.id}`,
        recordId: event.id,
        kind: 'event',
        title: event.title,
        triggerAt,
        body: event.location ? `At ${event.location}` : 'Upcoming calendar event',
      });
    }
  }

  return items.sort((a, b) => a.triggerAt.getTime() - b.triggerAt.getTime());
}

/**
 * Finds reminders whose trigger time fell between lastCheckIso (or 24h ago) and now,
 * used on Windows & iPad web launch to show missed alerts (PRD 6.4).
 */
export function findMissedReminders(
  tasks: TaskRecord[],
  events: EventRecord[],
  lastCheckIso: string | null,
  now = new Date()
): MissedReminderItem[] {
  const nowMs = now.getTime();
  const defaultLookbackMs = nowMs - 24 * 3_600_000;
  const sinceMs = lastCheckIso ? Math.max(Date.parse(lastCheckIso) || defaultLookbackMs, defaultLookbackMs) : defaultLookbackMs;

  const missed: MissedReminderItem[] = [];

  for (const task of tasks) {
    const triggerAt = buildTaskTriggerDate(task);
    if (!triggerAt) continue;
    const ms = triggerAt.getTime();
    if (ms > sinceMs && ms <= nowMs) {
      missed.push({
        id: `task:${task.id}`,
        recordId: task.id,
        kind: 'task',
        title: task.title,
        scheduledAtIso: triggerAt.toISOString(),
        body: task.dueDate ? `Due ${task.dueDate} at ${task.reminderTime}` : 'Task reminder',
      });
    }
  }

  for (const event of events) {
    const triggerAt = buildEventTriggerDate(event);
    if (!triggerAt) continue;
    const ms = triggerAt.getTime();
    if (ms > sinceMs && ms <= nowMs) {
      missed.push({
        id: `event:${event.id}`,
        recordId: event.id,
        kind: 'event',
        title: event.title,
        scheduledAtIso: triggerAt.toISOString(),
        body: event.location ? `Location: ${event.location}` : 'Calendar event reminder',
      });
    }
  }

  return missed.sort((a, b) => a.scheduledAtIso.localeCompare(b.scheduledAtIso));
}

export async function requestReminderPermissions(): Promise<boolean> {
  if (isNativePlatform()) {
    try {
      const status = await LocalNotifications.requestPermissions();
      return status.display === 'granted';
    } catch {
      return false;
    }
  }
  if (typeof globalThis.Notification !== 'undefined') {
    if (globalThis.Notification.permission === 'granted') return true;
    if (globalThis.Notification.permission === 'denied') return false;
    try {
      const res = await globalThis.Notification.requestPermission();
      return res === 'granted';
    } catch {
      return false;
    }
  }
  return false;
}

export async function sendTestReminder(): Promise<{ sent: boolean; channel: 'android' | 'web' | 'in-app' }> {
  if (isNativePlatform()) {
    const granted = await requestReminderPermissions();
    if (!granted) return { sent: false, channel: 'android' };
    await LocalNotifications.schedule({
      notifications: [
        {
          id: hashIdToNotificationInt('max-test-reminder'),
          title: 'MAX Reminder Test',
          body: 'Local notifications are active on this device.',
          schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
        },
      ],
    });
    return { sent: true, channel: 'android' };
  }

  if (typeof globalThis.Notification !== 'undefined') {
    const granted = await requestReminderPermissions();
    if (granted) {
      new globalThis.Notification('MAX Reminder Test', {
        body: 'In-app & browser notifications are ready while MAX is open.',
      });
      return { sent: true, channel: 'web' };
    }
  }
  return { sent: false, channel: 'in-app' };
}

export async function scheduleUpcomingReminders(
  tasks: TaskRecord[],
  events: EventRecord[],
  options?: {
    now?: Date;
    onInAppAlert?: (item: ReminderItem) => void;
  }
): Promise<{ scheduledCount: number; cleanupTimers: () => void }> {
  const now = options?.now ?? new Date();
  const upcoming = collectUpcomingReminders(tasks, events, now, 72);

  if (isNativePlatform()) {
    try {
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length > 0) {
        await LocalNotifications.cancel({
          notifications: pending.notifications.map((n) => ({ id: n.id })),
        });
      }

      if (upcoming.length > 0) {
        const notifications: LocalNotificationSchema[] = upcoming.slice(0, 64).map((item) => ({
          id: hashIdToNotificationInt(item.id),
          title: item.title,
          body: item.body,
          schedule: { at: item.triggerAt, allowWhileIdle: true },
          extra: { recordId: item.recordId, kind: item.kind },
        }));
        await LocalNotifications.schedule({ notifications });
      }
      return { scheduledCount: Math.min(upcoming.length, 64), cleanupTimers: () => {} };
    } catch {
      return { scheduledCount: 0, cleanupTimers: () => {} };
    }
  }

  // Web: schedule in-app timers for reminders within the next 24h while app is open
  const timerIds: ReturnType<typeof setTimeout>[] = [];
  const nowMs = now.getTime();
  for (const item of upcoming) {
    const delayMs = item.triggerAt.getTime() - nowMs;
    if (delayMs >= 0 && delayMs <= 24 * 3_600_000) {
      const t = setTimeout(() => {
        options?.onInAppAlert?.(item);
        if (
          typeof globalThis.Notification !== 'undefined' &&
          globalThis.Notification.permission === 'granted'
        ) {
          try {
            new globalThis.Notification(item.title, { body: item.body });
          } catch {
            // Ignore notification errors in restricted contexts
          }
        }
      }, delayMs);
      timerIds.push(t);
    }
  }

  return {
    scheduledCount: timerIds.length,
    cleanupTimers: () => {
      for (const id of timerIds) clearTimeout(id);
    },
  };
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsUtcTimestamp(date: Date): string {
  const iso = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function formatIcsPlainDate(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [line.slice(0, 75)];
  let pos = 75;
  while (pos < line.length) {
    chunks.push(' ' + line.slice(pos, pos + 74));
    pos += 74;
  }
  return chunks.join('\r\n');
}

/**
 * Exports events (and optionally dated tasks) as an RFC 5545 .ics calendar string.
 * Note: exported .ics files are unencrypted (PRD 6.4).
 */
export function exportEventsToIcs(
  events: EventRecord[],
  tasks: TaskRecord[] = [],
  now = new Date()
): string {
  const dtStamp = formatIcsUtcTimestamp(now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MAX//Private Life OS//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const ev of events) {
    if (ev.deleted) continue;
    const start = new Date(ev.startInstant);
    const end = new Date(ev.endInstant);
    if (Number.isNaN(start.getTime())) continue;

    lines.push('BEGIN:VEVENT');
    lines.push(foldIcsLine(`UID:${escapeIcsText(ev.id)}@max.local`));
    lines.push(`DTSTAMP:${dtStamp}`);

    if (ev.allDay) {
      const startPlain = ev.startInstant.slice(0, 10);
      const endPlain = ev.endInstant ? ev.endInstant.slice(0, 10) : addDaysPlain(startPlain, 1);
      const dtEndPlain = endPlain > startPlain ? endPlain : addDaysPlain(startPlain, 1);
      lines.push(`DTSTART;VALUE=DATE:${formatIcsPlainDate(startPlain)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsPlainDate(dtEndPlain)}`);
    } else {
      const safeEnd = Number.isNaN(end.getTime()) || end <= start ? new Date(start.getTime() + 3_600_000) : end;
      lines.push(`DTSTART:${formatIcsUtcTimestamp(start)}`);
      lines.push(`DTEND:${formatIcsUtcTimestamp(safeEnd)}`);
    }

    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(ev.title)}`));
    if (ev.notes) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(ev.notes)}`));
    }
    if (ev.location) {
      lines.push(foldIcsLine(`LOCATION:${escapeIcsText(ev.location)}`));
    }
    if (ev.recurrence !== 'none') {
      lines.push(`RRULE:FREQ=${ev.recurrence.toUpperCase()}`);
    }
    lines.push('END:VEVENT');
  }

  for (const task of tasks) {
    if (task.deleted || task.done || !task.dueDate || !isValidPlainDate(task.dueDate)) continue;
    lines.push('BEGIN:VEVENT');
    lines.push(foldIcsLine(`UID:task-${escapeIcsText(task.id)}@max.local`));
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${formatIcsPlainDate(task.dueDate)}`);
    lines.push(`DTEND;VALUE=DATE:${formatIcsPlainDate(addDaysPlain(task.dueDate, 1))}`);
    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(`[Task] ${task.title}`)}`));
    if (task.notes) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(task.notes)}`));
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
