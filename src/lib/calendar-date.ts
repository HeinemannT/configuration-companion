/**
 * Calendar dates of date properties (`CorpoTime`), read and written without
 * shifting the day.
 *
 * Measured on BMP 5.6.20: `_o.change(start := date("2026-02-01"))` stores
 * midnight of that day in the SERVER's time zone, and the object read gives
 * that instant in UTC (`2026-08-31 22:00:00 UTC` for 1 September on a server
 * at UTC+2). The read does not name the server's zone, and no rounding can
 * tell midnight from a real time of day (14:00 UTC is midnight at UTC-10 and
 * at UTC+14). So a value is a calendar date only when it is exactly midnight
 * in the time zone of this browser (DST included), which is the zone the
 * server uses when both sit in one place (Steadfast DEV: Europe/Berlin).
 * Every other value is a date with a time: shown as read, never edited here,
 * and refused by the gate (the service worker runs in the same browser, so
 * window and gate agree). A browser in another zone than the server sees its
 * dates as timed: read-only, never rewritten to a wrong day or time.
 *
 * A custom date property (DateMethodConfig) reads differently: its value
 * carries the server's own text, the day without a time (`Mar 1, 2026`,
 * measured on BMP 5.6.20), which the object read keeps. That text is the
 * day in the server's zone: a calendar date, no zone arithmetic needed.
 * Only this English form is known; any other text is treated as timed.
 *
 * Pure (the zone is the runtime's unless set).
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** The object read's form (object-read.ts timeText): `YYYY-MM-DD HH:MM:SS UTC`. */
const READ_INSTANT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?: ?UTC|Z)$/;
/** The server's text of a custom date (`Mar 1, 2026`): a day, no time. */
const SERVER_DAY = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whether `iso` is a real calendar date (`YYYY-MM-DD`, 1000–9999). */
export function isCalendarDate(iso: string): boolean {
  const m = ISO_DATE.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000 || mo < 1 || mo > 12 || d < 1) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** The zone calendar dates are read in: the runtime's, unless set (tests). */
let zone: string | undefined;
const formats = new Map<string, Intl.DateTimeFormat>();

/** Read calendar dates in `timeZone` (an IANA name); undefined: the runtime's zone again. */
export function setCalendarZone(timeZone: string | undefined): void {
  zone = timeZone;
}

function formatFor(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? '';
  let f = formats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      ...(timeZone ? { timeZone } : {}), year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    formats.set(key, f);
  }
  return f;
}

/**
 * The calendar date of a date value as the object read gives it, or null
 * when the text is no instant this module knows or is not exactly midnight
 * in the zone (a date with a time). '' is null as well.
 */
export function calendarDateOf(readText: string, timeZone: string | undefined = zone): string | null {
  const t = readText.trim();
  if (ISO_DATE.test(t)) return isCalendarDate(t) ? t : null;
  const day = SERVER_DAY.exec(t);
  if (day) {
    const iso = `${day[3]}-${String(MONTHS.indexOf(day[1]) + 1).padStart(2, '0')}-${day[2].padStart(2, '0')}`;
    return isCalendarDate(iso) ? iso : null;
  }
  const m = READ_INSTANT.exec(t);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (s !== 0) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!Number.isFinite(ms)) return null;
  let parts: Record<string, string>;
  try {
    parts = Object.fromEntries(formatFor(timeZone).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  } catch {
    return null;
  }
  if (Number(parts.hour) !== 0 || Number(parts.minute) !== 0 || Number(parts.second) !== 0) return null;
  const iso = `${parts.year}-${parts.month}-${parts.day}`;
  return isCalendarDate(iso) ? iso : null;
}

/** The EC right-hand side of a calendar date: `date("YYYY-MM-DD")`. */
export function dateLiteral(iso: string): { rhs: string } | { error: string } {
  if (!isCalendarDate(iso)) return { error: 'Not a date (YYYY-MM-DD)' };
  return { rhs: `date("${iso}")` };
}

/** A calendar date in words for the row and the review (`1 Feb 2026`, the
 *  same short months everywhere: never "Sept"), without any time zone
 *  conversion. A `locale` formats it that locale's way instead. */
export function formatCalendarDate(iso: string, locale?: string): string {
  if (!isCalendarDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  if (!locale) return `${d} ${MONTHS[m - 1]} ${y}`;
  try {
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  } catch {
    return iso;
  }
}

/** A time BMP sets (created, last modified) as the object read gives it
 *  (`2026-12-17 14:32:44 UTC`), in the browser's zone: `17 Dec 2026,
 *  15:32`, and in UTC for the hover. Null for any other text. */
export function formatSystemTime(readText: string, timeZone: string | undefined = zone): { text: string; utc: string } | null {
  const m = READ_INSTANT.exec(readText.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!Number.isFinite(ms)) return null;
  let p: Record<string, string>;
  try {
    p = Object.fromEntries(formatFor(timeZone).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  } catch {
    return null;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    text: `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${p.hour}:${p.minute}`,
    utc: `${d} ${MONTHS[mo - 1]} ${y}, ${pad(h)}:${pad(mi)}:${pad(s)} UTC`,
  };
}
