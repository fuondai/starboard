// Dates found in speech, and a Google Calendar event filled in with them.
// A date is YYYY-MM-DDTHH:MM, or YYYY-MM-DD for a whole day, in Vietnam time, as it was spoken.
import type { Lang } from './types';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const VIETNAM_MS = 7 * HOUR_MS;

const isDay = (start: string) => !start.includes('T');
/** The clock time in Vietnam, held in the UTC fields. */
const toDate = (start: string) => new Date(isDay(start) ? `${start}T00:00:00Z` : `${start}:00Z`);

/** Keeps a date only if it is real, so the calendar button never gets a broken one. */
export function cleanDate(text: string): string {
  const start = /^(\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?)(?::\d\d)?$/.exec(text.trim())?.[1];
  if (!start) return '';
  const at = toDate(start);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(start) ? start : '';
}

/** Today in Vietnam. */
export const isoDay = (now: Date): string => new Date(now.getTime() + VIETNAM_MS).toISOString().slice(0, 10);

export const dateLabel = (start: string, lang: Lang): string =>
  toDate(start).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'numeric', ...(isDay(start) ? {} : { hour: '2-digit', minute: '2-digit' }),
  });

/** Opens Google Calendar with the event filled in. Nothing is saved until the person presses Save there. */
export function calendarLink({ title, start, place, details }: { title: string; start: string; place: string; details: string }): string {
  const from = toDate(start);
  const to = new Date(from.getTime() + (isDay(start) ? DAY_MS : HOUR_MS));
  const stamp = (d: Date) => d.toISOString().slice(0, isDay(start) ? 10 : 19).replace(/[-:]/g, '');
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: title, dates: `${stamp(from)}/${stamp(to)}`, ctz: 'Asia/Ho_Chi_Minh', location: place, details,
  })}`;
}

/** Urgent: the date is within the next 24 hours, or, when no date is known, the AI heard that it is pressing. */
export function isUrgent({ start, urgent }: { start: string; urgent: boolean }, now = Date.now()): boolean {
  if (!start) return urgent;
  const from = toDate(start).getTime() - VIETNAM_MS;
  const over = isDay(start) ? from + DAY_MS : from;
  return over > now && (urgent || from - now <= DAY_MS);
}

/** Today in Vietnam and the two weeks after it, so the AI can turn "next Friday" into a date. */
export function upcomingDays(now: Date): string {
  const here = now.getTime() + VIETNAM_MS;
  const days = Array.from({ length: 15 }, (_, n) => new Date(here + n * DAY_MS))
    .map((d) => `${d.toLocaleString('en-GB', { timeZone: 'UTC', weekday: 'long' })} ${d.toISOString().slice(0, 10)}`);
  return `It is now ${new Date(here).toISOString().slice(11, 16)} on ${days[0]}.\n${days.slice(1).join('\n')}`;
}
