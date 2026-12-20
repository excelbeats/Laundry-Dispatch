import type { Plan } from "../../public/js/pricing.js";
import { CITY_IDS, type CityId, type WindowId } from "./area.ts";
import { addDays, daySpan, today, weekday } from "./dates.ts";

/** Everything the owner can change from the dispatch board. */
export interface Settings {
  rate_cents: number;
  min_cents: number;
  fee_cents: number;
  comforter_cents: number;
  plans: Plan[];
  route_days: Record<CityId, number[]>;
  /** Days we have other work, so we only pick up 6am to 8am or after 5pm. 0 is Sunday. */
  work_days: number[];
  pickups_per_day: number;
  closed_dates: string[];
  taking_bookings: boolean;
  free_first_fee_spots: number;
  referral_cents: number;
  phone: string;
  /** Everyone who hears about bookings and problems. Empty means ALERT_EMAIL only. */
  alert_emails: string[];
}

export const DEFAULTS: Settings = {
  rate_cents: 225,
  min_cents: 4000,
  fee_cents: 700,
  comforter_cents: 1500,
  plans: [
    { id: "basic", name: "Basic", price_cents: 4900, included_lb: 20 },
    { id: "plus", name: "Plus", price_cents: 6900, included_lb: 30 },
    { id: "family", name: "Family", price_cents: 10900, included_lb: 50 },
  ],
  route_days: { whittier: [0, 1, 2, 3, 4, 5, 6], "la-habra": [0, 1, 2, 3, 4, 5, 6] },
  work_days: [1, 2, 3, 4, 5],
  pickups_per_day: 5,
  closed_dates: ["2026-12-25", "2027-01-01"],
  taking_bookings: true,
  free_first_fee_spots: 10,
  referral_cents: 1000,
  phone: "",
  alert_emails: [],
};

export async function getSettings(db: D1Database): Promise<Settings> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'site'").first<{ value: string }>();
  return row ? { ...DEFAULTS, ...JSON.parse(row.value) } : DEFAULTS;
}

export async function saveSettings(db: D1Database, s: Settings) {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(s))
    .run();
}

/** The pickup times a customer can choose on a day. The last one is the most flexible. */
export const timesOn = (s: Settings, date: string): WindowId[] =>
  s.work_days.includes(weekday(date)) ? ["early", "evening", "either"] : ["morning", "afternoon", "evening", "any"];

/** "between 6am and 8am or after 5pm Monday to Friday, and any time Saturday and Sunday" */
export function pickupHours(s: Settings): string {
  const days = [...new Set(CITY_IDS.flatMap((c) => s.route_days[c]))];
  const work = days.filter((d) => s.work_days.includes(d));
  const free = days.filter((d) => !s.work_days.includes(d));
  return [work.length ? `between 6am and 8am or after 5pm ${daySpan(work)}` : "", free.length ? `any time ${daySpan(free)}` : ""].filter(Boolean).join(", and ");
}

export const BOOKING_DAYS = 14;

/** Days in the next two weeks we can still take a pickup in this city. */
export function openDays(s: Settings, city: CityId, booked: Record<string, number>, from = today()): string[] {
  if (!s.taking_bookings) return [];
  const days: string[] = [];
  for (let i = 1; i <= BOOKING_DAYS; i++) {
    const d = addDays(from, i);
    if (!s.route_days[city].includes(weekday(d))) continue;
    if (s.closed_dates.includes(d)) continue;
    if ((booked[d] ?? 0) >= s.pickups_per_day) continue;
    days.push(d);
  }
  return days;
}

export async function bookedCounts(db: D1Database, from = today()): Promise<Record<string, number>> {
  const { results } = await db
    .prepare(`SELECT pickup_date d, COUNT(*) n FROM orders WHERE pickup_date > ? AND status NOT IN ('cancelled','skipped')
      AND NOT (card_state = 'needed' AND created_at < datetime('now','-1 hour')) GROUP BY pickup_date`)
    .bind(from)
    .all<{ d: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.d, r.n]));
}
