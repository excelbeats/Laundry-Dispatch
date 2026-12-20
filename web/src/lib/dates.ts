// Every date on the site is a Los Angeles calendar day, written YYYY-MM-DD.

export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
}

/** The hour of the day in Los Angeles, 0 to 23. */
export const hourNow = (now = new Date()) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(now));

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function addDays(iso: string, days: number): string {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 is Sunday. */
export const weekday = (iso: string) => utc(iso).getUTCDay();

export const isDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s).getTime()) && utc(s).toISOString().startsWith(s);

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(utc(iso));

/** Thu, Dec 24 */
export const shortDate = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric" });
/** Thursday, December 24 */
export const longDate = (iso: string) => fmt(iso, { weekday: "long", month: "long", day: "numeric" });
export const dayName = (iso: string) => fmt(iso, { weekday: "long" });

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "Monday to Friday", "Saturday and Sunday", or "Monday, Wednesday and Friday". */
export function daySpan(days: number[]): string {
  const week = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d));
  const names = week.map((d) => DAY_NAMES[d]!);
  const inARow = week.every((d, i) => !i || d === (week[i - 1]! + 1) % 7);
  if (week.length === 7) return "every day";
  if (week.length > 2 && inARow) return `${names[0]} to ${names.at(-1)}`;
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
}

/** Today / Tomorrow / Thu, Dec 24 */
export function relativeDay(iso: string, now = today()): string {
  if (iso === now) return "Today";
  if (iso === addDays(now, 1)) return "Tomorrow";
  return shortDate(iso);
}
