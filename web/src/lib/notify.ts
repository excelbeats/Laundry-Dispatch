import type { Env } from "../env.ts";
import { sendMail } from "./email.ts";
import { driverLetter, driverWelcome, planLetter, stopChanges, ticketLetter, type Letter, type PlanNews, type TicketNews } from "./letters.ts";
import { customerById, ticketById, tickets, type Driver, type Subscription, type Ticket } from "./store.ts";
import { stripeOn } from "./stripe.ts";

/** More than any real customer needs in a day. Stops someone booking over and over to fill a stranger's inbox. */
const MOST_PER_DAY = 12;

/** Sends one update, once. True means the customer has it, now or from an earlier send. */
async function deliver(env: Env, about: string, to: string, token: string, letter: Letter): Promise<boolean> {
  if (!to) return false;
  const seen = await env.DB
    .prepare("SELECT (SELECT COUNT(*) FROM email_off WHERE email = ?1) off, (SELECT COUNT(*) FROM emails WHERE sent_to = ?1 AND sent_at > datetime('now','-1 day')) today")
    .bind(to)
    .first<{ off: number; today: number }>();
  if (seen!.off) return false;
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO emails (about, kind, sent_to) SELECT ?1, ?2, ?3 WHERE ?4 < ?5 OR EXISTS (SELECT 1 FROM emails WHERE about = ?1 AND kind = ?2)")
    .bind(about, letter.kind, to, seen!.today, MOST_PER_DAY)
    .run();
  if (!claim.meta.changes) return Boolean(await env.DB.prepare("SELECT 1 FROM emails WHERE about = ? AND kind = ?").bind(about, letter.kind).first());
  const sent = await sendMail(env, { to, ...letter }, {
    from: "orders@laundrydispatch.com", replyTo: env.CONTACT_EMAIL,
    footer: ["You're getting this because this address was used to book with Laundry Dispatch. Reply to reach us."],
    stopUrl: `${env.SITE_URL}/email-off/${token}`,
  });
  if (!sent) await env.DB.prepare("DELETE FROM emails WHERE about = ? AND kind = ?").bind(about, letter.kind).run(); // so it can be tried again
  return sent;
}

/** An update must never break the step that caused it. */
async function safely(job: () => Promise<boolean>): Promise<boolean> {
  try {
    return await job();
  } catch (e) {
    console.error("customer email", e);
    return false;
  }
}

/** Emails the customer about their ticket as it stands now. False when there is no email, or it didn't go. */
export const tellTicket = (env: Env, id: number, news: TicketNews) => safely(async () => {
  const t = await ticketById(env.DB, id);
  return Boolean(t?.email) && deliver(env, `ticket-${id}`, t!.email, t!.token, ticketLetter(news, t!, env.SITE_URL, stripeOn(env)));
});

export const tellPlan = (env: Env, id: number, news: PlanNews) => safely(async () => {
  const s = await env.DB.prepare("SELECT * FROM subscriptions WHERE id = ?").bind(id).first<Subscription>();
  if (!s?.email) return false;
  const customer = (await customerById(env.DB, s.customer_id))!;
  const first = await env.DB.prepare("SELECT MIN(pickup_date) d FROM orders WHERE subscription_id = ?").bind(id).first<{ d: string | null }>();
  return deliver(env, `plan-${id}`, s.email, s.token, planLetter(news, s, customer.name, env.SITE_URL, first?.d ?? undefined));
});

const mailDriver = (env: Env, d: Driver, letter: Omit<Letter, "kind">) =>
  sendMail(env, { to: d.email, ...letter }, { replyTo: env.CONTACT_EMAIL, footer: ["Dispatch sends these so you don't have to keep checking your route."] });

/** Sends a driver their private link. */
export const welcomeDriver = (env: Env, id: number) => safely(async () => {
  const d = await env.DB.prepare("SELECT * FROM drivers WHERE id = ? AND active = 1").bind(id).first<Driver>();
  return Boolean(d?.email) && mailDriver(env, d!, driverWelcome(d!, env.SITE_URL));
});

/**
 * Does something to some tickets, then emails each driver whose stops changed because of it.
 * Returns what the job returned, and the names of the drivers who were emailed.
 */
export async function tellingDrivers<T>(env: Env, before: Ticket[], job: () => Promise<T>): Promise<{ result: T; told: string[] }> {
  const result = await job();
  const told = new Set<string>();
  await safely(async () => {
    if (!before.length) return true;
    const after = new Map((await tickets(env.DB, `WHERE o.id IN (${before.map(() => "?").join(",")})`, ...before.map((t) => t.id))).map((t) => [t.id, t]));
    const groups = new Map<string, { driver: number; news: Parameters<typeof driverLetter>[1]; leg: "pickup" | "delivery"; stops: Ticket[] }>();
    for (const b of before) {
      const a = after.get(b.id);
      if (!a) continue;
      for (const { driver, news, leg } of stopChanges(b, a)) {
        const key = `${driver} ${news} ${leg}`;
        if (!groups.has(key)) groups.set(key, { driver, news, leg, stops: [] });
        groups.get(key)!.stops.push(a);
      }
    }
    for (const g of groups.values()) {
      const d = await env.DB.prepare("SELECT * FROM drivers WHERE id = ? AND active = 1 AND email != ''").bind(g.driver).first<Driver>();
      if (d && (await mailDriver(env, d, driverLetter(d, g.news, g.leg, g.stops, env.SITE_URL)))) told.add(d.name);
    }
    return true;
  });
  return { result, told: [...told] };
}
