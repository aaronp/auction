import type { IsoDate, Timestamp } from '../api/schemas';

/** "Sat 15 May 2027". Interpreted as a calendar date, independent of the viewer's time zone. */
export function formatDay(iso: IsoDate): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`bug: not an ISO date "${iso}"`);
  const parts = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(`${iso}T12:00:00Z`));
  const part = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? missing(t, iso);
  return `${part('weekday')} ${part('day')} ${part('month')} ${part('year')}`;
}

function missing(part: string, iso: string): never {
  throw new Error(`bug: Intl gave no ${part} for "${iso}"`);
}

/** "Sat 15 May, 19:00" in the viewer's local time. */
export function formatWhen(t: Timestamp): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
}

export const credits = (n: number): string => `${n} ${n === 1 ? 'credit' : 'credits'}`;
export const units = (n: number): string => `${n} ${n === 1 ? 'unit' : 'units'}`;
