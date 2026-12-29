/** Store days. The business is in Lagos, so "today" and daily totals follow its calendar. */
const LAGOS_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Lagos',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Lagos calendar day of an instant, as YYYY-MM-DD. */
export function lagosDay(date: Date): string {
  const parts = LAGOS_PARTS.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const LAGOS_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The Lagos day and time of an instant, as YYYY-MM-DD HH:MM. */
export function lagosDateTime(date: Date): string {
  return `${lagosDay(date)} ${LAGOS_CLOCK.format(date)}`;
}

/** The calendar day `days` after `day`; negative goes back. */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** True for a real YYYY-MM-DD day, so 30 February is refused. */
export function isCalendarDay(value: string): boolean {
  const time = Date.parse(`${value}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(time) &&
    new Date(time).toISOString().startsWith(value)
  );
}
