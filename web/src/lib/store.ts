import type { Env } from "../env.ts";
import { money, oneOff, planWeek, pounds, type Line, type Plan } from "../../public/js/pricing.js";
import { CITIES, windowName, type CityId } from "./area.ts";
import { addDays, hourNow, shortDate, today } from "./dates.ts";
import { alertOwner } from "./email.ts";
import { referralCode, showPhone, token } from "./ids.ts";
import { tellPlan, tellTicket } from "./notify.ts";
import type { Settings } from "./settings.ts";
import * as stripe from "./stripe.ts";

export type OrderStatus = "new" | "confirmed" | "picked_up" | "ready" | "delivered" | "cancelled" | "skipped";

export interface Customer {
  id: number; phone: string; name: string; email: string; referral_code: string; credit_cents: number; stripe_customer_id: string | null;
}
export interface Driver { id: number; name: string; phone: string; token: string; active: number }
export interface Subscription {
  id: number; token: string; customer_id: number; status: "checkout" | "requested" | "active" | "ending" | "cancelled";
  plan_id: string; plan_name: string; price_cents: number; included_lb: number; rate_cents: number; next_date: string;
  pickup_window: string; address: string; unit: string; city: CityId; zip: string; detergent: string; notes: string;
  referrer_id: number | null; referral_cents: number; ends_on: string | null; payment_problem: number;
  stripe_session_id: string | null; stripe_subscription_id: string | null; created_at: string; started_at: string | null; email: string;
}
export interface Order {
  id: number; token: string; customer_id: number; subscription_id: number | null; status: OrderStatus;
  pickup_date: string; pickup_window: string; address: string; unit: string; city: CityId; zip: string; detergent: string; notes: string;
  est_lb: number | null; rate_cents: number; min_cents: number; fee_cents: number; fee_waived: number; included_lb: number; plan_cents: number;
  referrer_id: number | null; referral_cents: number; referral_paid: number; credit_cents: number; adjust_cents: number; adjust_note: string;
  bags: number | null; weight_lb: number | null; total_cents: number | null; pay_status: "unpaid" | "paid"; pay_method: string | null;
  stripe_session_id: string | null; stripe_invoice_item_id: string | null;
  pickup_driver_id: number | null; delivery_driver_id: number | null;
  created_at: string; picked_up_at: string | null; ready_at: string | null; delivered_at: string | null; paid_at: string | null; email: string;
}
/** An order with the names the screens need. */
export interface Ticket extends Order {
  name: string; phone: string; stripe_customer_id: string | null;
  plan_name: string | null; plan_token: string | null; plan_status: string | null; stripe_subscription_id: string | null;
  pickup_driver: string | null; delivery_driver: string | null;
}

/** A message we can show the person who caused it. */
export class Problem extends Error {}

export const ticketNo = (id: number) => 1000 + id;
export const cityName = (id: string) => CITIES[id as CityId]?.name ?? id;
export const fullAddress = (o: { address: string; unit: string; city: string; zip: string }) =>
  `${o.address}${o.unit ? ` ${o.unit}` : ""}, ${cityName(o.city)}, CA ${o.zip}`;

const TICKET_SQL = `SELECT o.*, c.name, c.phone, c.stripe_customer_id,
  s.plan_name, s.token plan_token, s.status plan_status, s.stripe_subscription_id, pd.name pickup_driver, dd.name delivery_driver
  FROM orders o JOIN customers c ON c.id = o.customer_id
  LEFT JOIN subscriptions s ON s.id = o.subscription_id
  LEFT JOIN drivers pd ON pd.id = o.pickup_driver_id LEFT JOIN drivers dd ON dd.id = o.delivery_driver_id`;

export async function tickets(db: D1Database, where: string, ...args: unknown[]): Promise<Ticket[]> {
  return (await db.prepare(`${TICKET_SQL} ${where}`).bind(...args).all<Ticket>()).results;
}
export const ticketByToken = async (db: D1Database, t: string) => (await tickets(db, "WHERE o.token = ?", t))[0] ?? null;
export const ticketById = async (db: D1Database, id: number) => (await tickets(db, "WHERE o.id = ?", id))[0] ?? null;
export const customerById = (db: D1Database, id: number) =>
  db.prepare("SELECT * FROM customers WHERE id = ?").bind(id).first<Customer>();
export const planByToken = (db: D1Database, t: string) =>
  db.prepare("SELECT * FROM subscriptions WHERE token = ?").bind(t).first<Subscription>();

const logEvent = (db: D1Database, orderId: number, who: string, what: string) =>
  db.prepare("INSERT INTO events (order_id, who, what) VALUES (?, ?, ?)").bind(orderId, who, what);

// ---------- the bill ----------

type Billable = Pick<Order, "subscription_id" | "rate_cents" | "min_cents" | "fee_cents" | "fee_waived" | "included_lb" | "plan_cents" | "referral_cents" | "credit_cents" | "adjust_cents" | "adjust_note">;

/** Every line on a ticket for a given weight. Used for estimates and for the final total. */
export function bill(o: Billable, lb: number, planName = "Weekly"): { lines: Line[]; total: number } {
  const lines: Line[] = [];
  if (o.subscription_id) {
    const week = planWeek(lb, { price_cents: o.plan_cents, included_lb: o.included_lb }, o.rate_cents);
    if (o.plan_cents) lines.push({ label: `${planName} plan, this week`, cents: o.plan_cents });
    if (week.extra) lines.push({ label: `${pounds(week.extraLb)} over your plan`, cents: week.extra });
  } else {
    const q = oneOff(lb, o);
    lines.push({ label: q.atMinimum ? "Wash and fold, minimum order" : `Wash and fold, ${pounds(lb)}`, cents: q.wash });
    lines.push({ label: "Pickup and delivery", cents: o.fee_cents });
    if (o.fee_waived) lines.push({ label: "First pickup fee waived", cents: -o.fee_cents });
  }
  let total = lines.reduce((sum, l) => sum + l.cents, 0);
  const take = (label: string, cents: number) => {
    const c = cents < 0 ? Math.max(cents, -total) : cents;
    if (c) lines.push({ label, cents: c });
    total += c;
  };
  take("Referral discount", -o.referral_cents);
  take(o.adjust_note || "Adjustment", o.adjust_cents);
  take("Credit", -o.credit_cents);
  return { lines, total };
}

// ---------- booking ----------

export interface Booking {
  name: string; phone: string; email: string; address: string; unit: string; city: CityId; zip: string;
  date: string; window: string; detergent: string; notes: string; est_lb: number | null; referral: string;
}

/** How many "first pickup fee waived" spots are left. */
export async function freeFeeSpots(db: D1Database, s: Settings): Promise<number> {
  const used = await db.prepare("SELECT COUNT(*) n FROM orders WHERE fee_waived = 1 AND status != 'cancelled'").first<{ n: number }>();
  return Math.max(0, s.free_first_fee_spots - (used?.n ?? 0));
}

async function findOrMakeCustomer(db: D1Database, b: Booking): Promise<{ customer: Customer; isNew: boolean }> {
  const existing = await db.prepare("SELECT * FROM customers WHERE phone = ?").bind(b.phone).first<Customer>();
  if (existing) {
    const email = b.email || existing.email;
    await db.prepare("UPDATE customers SET name = ?, email = ? WHERE id = ?").bind(b.name, email, existing.id).run();
    const past = await db
      .prepare("SELECT (SELECT COUNT(*) FROM orders WHERE customer_id = ?1 AND status != 'cancelled') + (SELECT COUNT(*) FROM subscriptions WHERE customer_id = ?1 AND status IN ('requested','active','ending')) n")
      .bind(existing.id)
      .first<{ n: number }>();
    return { customer: { ...existing, name: b.name, email }, isNew: !past?.n };
  }
  const customer = await db
    .prepare("INSERT INTO customers (phone, name, email, referral_code) VALUES (?, ?, ?, ?) RETURNING *")
    .bind(b.phone, b.name, b.email, referralCode())
    .first<Customer>();
  return { customer: customer!, isNew: true };
}

async function findReferrer(db: D1Database, code: string, self: Customer, isNew: boolean): Promise<Customer | null> {
  if (!code) return null;
  const r = await db.prepare("SELECT * FROM customers WHERE referral_code = ?").bind(code.trim().toUpperCase()).first<Customer>();
  if (!r) throw new Problem("We don't recognize that referral code. Check it, or leave it blank.");
  if (r.id === self.id || !isNew) throw new Problem("Referral codes are for a first order with a friend's code. Leave it blank to continue.");
  return r;
}

export async function bookOneOff(env: Env, s: Settings, b: Booking): Promise<Ticket> {
  const { customer, isNew } = await findOrMakeCustomer(env.DB, b);
  const referrer = await findReferrer(env.DB, b.referral, customer, isNew);
  const waive = isNew && (await freeFeeSpots(env.DB, s)) > 0;
  const row = await env.DB
    .prepare(`INSERT INTO orders (token, customer_id, status, pickup_date, pickup_window, address, unit, city, zip, detergent, notes, est_lb,
      rate_cents, min_cents, fee_cents, fee_waived, referrer_id, referral_cents, email) VALUES (?,?,'new',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id, token`)
    .bind(token(), customer.id, b.date, b.window, b.address, b.unit, b.city, b.zip, b.detergent, b.notes, b.est_lb,
      s.rate_cents, s.min_cents, s.fee_cents, waive ? 1 : 0, referrer?.id ?? null, referrer ? s.referral_cents : 0, b.email)
    .first<{ id: number; token: string }>();
  await logEvent(env.DB, row!.id, "customer", "Booked online").run();
  return (await ticketById(env.DB, row!.id))!;
}

export async function bookPlan(env: Env, s: Settings, plan: Plan, b: Booking): Promise<{ sub: Subscription; customer: Customer }> {
  const { customer, isNew } = await findOrMakeCustomer(env.DB, b);
  const referrer = await findReferrer(env.DB, b.referral, customer, isNew);
  const sub = await env.DB
    .prepare(`INSERT INTO subscriptions (token, customer_id, status, plan_id, plan_name, price_cents, included_lb, rate_cents, next_date, pickup_window,
      address, unit, city, zip, detergent, notes, referrer_id, referral_cents, email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`)
    .bind(token(), customer.id, "requested", plan.id, plan.name, plan.price_cents, plan.included_lb, s.rate_cents,
      b.date, b.window, b.address, b.unit, b.city, b.zip, b.detergent, b.notes, referrer?.id ?? null, referrer ? s.referral_cents : 0, b.email)
    .first<Subscription>();
  return { sub: sub!, customer };
}

// ---------- weekly plans ----------

/**
 * The owner approves a plan request, which opens its payment page. Nobody can reach a
 * card form before this, so bots have nothing to test stolen cards on.
 */
export async function approvePlan(env: Env, sub: Subscription) {
  await env.DB.prepare("UPDATE subscriptions SET status = 'checkout' WHERE id = ? AND status = 'requested'").bind(sub.id).run();
}

/** Starts a plan once: after its first payment, or by hand when the customer pays another way. */
export async function startPlan(env: Env, sub: Subscription, paid?: { customer: string; subscription: string }): Promise<boolean> {
  let first = sub.next_date;
  while (first <= today()) first = addDays(first, 7); // paid after the day they picked
  const done = await env.DB
    .prepare("UPDATE subscriptions SET status = 'active', started_at = datetime('now'), next_date = ?, stripe_subscription_id = ? WHERE id = ? AND status IN ('checkout','requested')")
    .bind(first, paid?.subscription ?? null, sub.id)
    .run();
  if (!done.meta.changes) return false;
  if (paid) await env.DB.prepare("UPDATE customers SET stripe_customer_id = ? WHERE id = ?").bind(paid.customer, sub.customer_id).run();
  await fillPlans(env, sub.id);
  if (sub.referrer_id) await giveCredit(env, sub.referrer_id, sub.referral_cents, `plan-${sub.id}`);
  await tellPlan(env, sub.id, "started");
  return true;
}

/** Makes sure every active plan has its pickups on the board for the week ahead. Safe to run any time. */
export async function fillPlans(env: Env, onlyId?: number) {
  const now = today();
  const horizon = addDays(now, 7);
  const { results } = await env.DB
    .prepare(`SELECT * FROM subscriptions WHERE status IN ('active','ending') AND next_date <= ? ${onlyId ? "AND id = ?" : ""}`)
    .bind(...(onlyId ? [horizon, onlyId] : [horizon]))
    .all<Subscription>();
  for (const s of results) {
    const first = !(await env.DB.prepare("SELECT 1 FROM orders WHERE subscription_id = ? LIMIT 1").bind(s.id).first());
    let next = s.next_date;
    let isFirst = first;
    const work: D1PreparedStatement[] = [];
    while (next <= horizon) {
      if (s.ends_on && next >= s.ends_on) break;
      work.push(
        env.DB
          .prepare(`INSERT OR IGNORE INTO orders (token, customer_id, subscription_id, status, pickup_date, pickup_window, address, unit, city, zip, detergent, notes,
            rate_cents, included_lb, plan_cents, referral_cents, email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(token(), s.customer_id, s.id, isFirst ? "new" : "confirmed", next, s.pickup_window, s.address, s.unit, s.city, s.zip, s.detergent, s.notes,
            s.rate_cents, s.included_lb, s.stripe_subscription_id ? 0 : s.price_cents, isFirst && !s.stripe_subscription_id ? s.referral_cents : 0, s.email),
      );
      isFirst = false;
      next = addDays(next, 7);
    }
    if (!work.length) continue;
    work.push(env.DB.prepare("UPDATE subscriptions SET next_date = ? WHERE id = ?").bind(next, s.id));
    await env.DB.batch(work);
  }
  await env.DB.prepare("UPDATE subscriptions SET status = 'cancelled', cancelled_at = datetime('now') WHERE status = 'ending' AND ends_on <= ?").bind(now).run();
}

/** Skips one weekly pickup and takes that week off the next bill. */
export async function skipPickup(env: Env, t: Ticket, who: string) {
  if (!t.subscription_id) throw new Problem("Only weekly pickups can be skipped.");
  const done = await env.DB.prepare("UPDATE orders SET status = 'skipped' WHERE id = ? AND status IN ('new','confirmed')").bind(t.id).run();
  if (!done.meta.changes) throw new Problem("This pickup can't be skipped any more.");
  await logEvent(env.DB, t.id, who, "Skipped this week").run();
  if (t.stripe_subscription_id && t.stripe_customer_id) {
    const sub = await env.DB.prepare("SELECT price_cents FROM subscriptions WHERE id = ?").bind(t.subscription_id).first<{ price_cents: number }>();
    if (t.plan_status !== "active") { // no next bill to take it off
      await env.DB.prepare("UPDATE customers SET credit_cents = credit_cents + ? WHERE id = ?").bind(sub!.price_cents, t.customer_id).run();
      return;
    }
    try {
      await stripe.creditNextBill(env, t.stripe_customer_id, sub!.price_cents, `Skipped pickup ${shortDate(t.pickup_date)}`, `skip-${t.token}`);
    } catch (e) {
      await env.DB.prepare("UPDATE orders SET status = ? WHERE id = ?").bind(t.status, t.id).run();
      throw e;
    }
  }
}

/**
 * A plan that is ending has no next bill. Extra pounds still waiting for one become payable on their ticket,
 * and credit the customer had with Stripe moves to their account here.
 */
async function settleEndedPlan(env: Env, sub: Subscription) {
  const { results } = await env.DB.prepare("SELECT id, stripe_invoice_item_id item FROM orders WHERE subscription_id = ? AND stripe_invoice_item_id IS NOT NULL").bind(sub.id).all<{ id: number; item: string }>();
  for (const o of results) {
    try {
      await stripe.removeFromNextBill(env, o.item);
    } catch {
      continue; // already billed
    }
    await env.DB.prepare("UPDATE orders SET stripe_invoice_item_id = NULL, pay_status = 'unpaid', pay_method = NULL, paid_at = NULL WHERE id = ?").bind(o.id).run();
  }
  const customer = (await customerById(env.DB, sub.customer_id))!;
  if (!customer.stripe_customer_id) return;
  const balance = await stripe.getBalance(env, customer.stripe_customer_id); // negative means we owe them
  if (balance >= 0) return;
  await stripe.creditNextBill(env, customer.stripe_customer_id, balance, "Moved to their Laundry Dispatch account", `end-${sub.token}`);
  await env.DB.prepare("UPDATE customers SET credit_cents = credit_cents + ? WHERE id = ?").bind(-balance, customer.id).run();
  await alertOwner(env, `${customer.name} has ${money(-balance)} in credit`, [
    `${customer.name}, ${showPhone(customer.phone)}, cancelled the ${sub.plan_name} plan with ${money(-balance)} left over from skipped weeks or referrals.`,
    "It comes off their next order by itself. If they ask for the money back instead, refund it from your Stripe dashboard.",
  ]);
}

export async function cancelPlan(env: Env, sub: Subscription, who: string): Promise<string | null> {
  if (sub.status === "cancelled" || sub.status === "ending") return sub.ends_on;
  if (sub.status === "checkout" && sub.stripe_session_id && stripe.stripeOn(env)) {
    const s = await stripe.getSession(env, sub.stripe_session_id);
    if (s.status === "complete") throw new Problem("This plan was just paid for. Refresh the page, then cancel it.");
    if (s.status === "open") await stripe.expireSession(env, s.id); // so a cancelled plan can't be paid
  }
  let endsOn: string | null = null;
  if (sub.stripe_subscription_id && sub.status === "active") {
    const s = await stripe.endSubscription(env, sub.stripe_subscription_id);
    endsOn = today(new Date(s.current_period_end * 1000));
  }
  const { results } = await env.DB
    .prepare("SELECT id FROM orders WHERE subscription_id = ? AND status IN ('new','confirmed') AND pickup_date >= ?")
    .bind(sub.id, endsOn ?? "0000-00-00")
    .all<{ id: number }>();
  await env.DB.batch([
    endsOn
      ? env.DB.prepare("UPDATE subscriptions SET status = 'ending', ends_on = ? WHERE id = ?").bind(endsOn, sub.id)
      : env.DB.prepare("UPDATE subscriptions SET status = 'cancelled', cancelled_at = datetime('now') WHERE id = ?").bind(sub.id),
    ...results.flatMap((o) => [
      env.DB.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").bind(o.id),
      logEvent(env.DB, o.id, who, "Plan cancelled"),
    ]),
  ]);
  if (endsOn) {
    try {
      await settleEndedPlan(env, sub);
    } catch (e) {
      console.error("could not settle an ended plan", sub.id, e); // the plan itself is cancelled
    }
  }
  return endsOn;
}

// ---------- moving a ticket along ----------

const STEPS: Record<string, { from: OrderStatus[]; stamp?: string; say: string }> = {
  confirmed: { from: ["new"], say: "Pickup confirmed" },
  picked_up: { from: ["new", "confirmed"], stamp: "picked_up_at", say: "Picked up" },
  ready: { from: ["picked_up"], stamp: "ready_at", say: "Washed and folded" },
  delivered: { from: ["ready"], stamp: "delivered_at", say: "Delivered" },
  cancelled: { from: ["new", "confirmed"], say: "Cancelled" },
};

export async function moveTo(env: Env, t: Ticket, status: keyof typeof STEPS, who: string) {
  const step = STEPS[status]!;
  if (t.status === status) return; // double tap
  if (!step.from.includes(t.status)) throw new Problem(`Ticket ${ticketNo(t.id)} has already moved on. Refresh to see where it is.`);
  if (status === "ready" && t.weight_lb === null) throw new Problem("Enter the weight first, so the customer gets a total.");
  if (status === "cancelled") await closeCheckout(env, t);
  await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET status = ?${step.stamp ? `, ${step.stamp} = datetime('now')` : ""} WHERE id = ? AND status = ?`).bind(status, t.id, t.status),
    logEvent(env.DB, t.id, who, step.say),
  ]);
}

const BACK: Partial<Record<OrderStatus, OrderStatus>> = { confirmed: "new", picked_up: "confirmed", ready: "picked_up", delivered: "ready", cancelled: "confirmed" };

export async function stepBack(env: Env, t: Ticket, who: string) {
  const to = BACK[t.status];
  if (!to) throw new Problem("There is nothing to undo on this ticket.");
  await env.DB.batch([
    env.DB.prepare("UPDATE orders SET status = ? WHERE id = ? AND status = ?").bind(to, t.id, t.status),
    logEvent(env.DB, t.id, who, "Moved back a step"),
  ]);
}

/** Records the real weight and works out the final total. Can be corrected until the ticket is paid. */
export async function weigh(env: Env, t: Ticket, lb: number, adjust: number, note: string, who: string) {
  if (!(lb > 0 && lb <= 500)) throw new Problem("Enter a weight between 0.1 and 500 pounds.");
  if (!["picked_up", "ready", "delivered"].includes(t.status)) throw new Problem("Mark it picked up before entering a weight.");
  const onStripePlan = Boolean(t.plan_status === "active" && t.stripe_subscription_id && t.stripe_customer_id);
  if (t.pay_status === "paid" && t.pay_method !== "plan" && t.total_cents) throw new Problem("This ticket is already paid, so the weight is locked.");
  if (!onStripePlan && t.stripe_invoice_item_id) throw new Problem("The extra pounds were already billed, so the weight is locked.");

  await closeCheckout(env, t);

  const customer = (await customerById(env.DB, t.customer_id))!;
  const available = customer.credit_cents + t.credit_cents; // give back what an earlier weigh-in used
  const fresh = { ...t, credit_cents: 0, adjust_cents: onStripePlan ? 0 : adjust, adjust_note: note };
  const before = bill(fresh, lb).total;
  const credit = onStripePlan ? 0 : Math.min(available, before);
  const total = before - credit;

  let invoiceItem: string | null = null;
  if (onStripePlan) {
    if (t.stripe_invoice_item_id) {
      try {
        await stripe.removeFromNextBill(env, t.stripe_invoice_item_id);
      } catch {
        throw new Problem("The extra pounds were already billed, so the weight is locked.");
      }
    }
    if (total > 0) {
      const item = await stripe.addToNextBill(env, t.stripe_customer_id!, t.stripe_subscription_id!, total, `Extra pounds, ticket ${ticketNo(t.id)} (${pounds(lb)})`);
      invoiceItem = item.id;
    }
  }
  const settled = onStripePlan || total === 0;
  await env.DB.batch([
    env.DB.prepare("UPDATE customers SET credit_cents = ? WHERE id = ?").bind(available - credit, t.customer_id),
    env.DB
      .prepare(`UPDATE orders SET weight_lb = ?, adjust_cents = ?, adjust_note = ?, credit_cents = ?, total_cents = ?, stripe_invoice_item_id = ?, stripe_session_id = NULL,
        pay_status = ?, pay_method = ?, paid_at = ${settled ? "datetime('now')" : "NULL"} WHERE id = ?`)
      .bind(lb, fresh.adjust_cents, note, credit, total, invoiceItem, settled ? "paid" : "unpaid", settled ? (onStripePlan ? "plan" : "credit") : null, t.id),
    logEvent(env.DB, t.id, who, `Weighed ${pounds(lb)}, total ${money(total)}`),
  ]);
}

// ---------- money ----------

async function giveCredit(env: Env, customerId: number, cents: number, once: string) {
  const onPlan = await env.DB
    .prepare("SELECT c.stripe_customer_id id FROM customers c JOIN subscriptions s ON s.customer_id = c.id WHERE c.id = ? AND s.status = 'active' AND s.stripe_subscription_id IS NOT NULL LIMIT 1")
    .bind(customerId)
    .first<{ id: string | null }>();
  if (onPlan?.id && stripe.stripeOn(env)) {
    try {
      await stripe.creditNextBill(env, onPlan.id, cents, "Referral credit", `referral-${once}`);
      return;
    } catch (e) {
      console.error("stripe credit failed, keeping it on the account", e);
    }
  }
  await env.DB.prepare("UPDATE customers SET credit_cents = credit_cents + ? WHERE id = ?").bind(cents, customerId).run();
}

export async function markPaid(env: Env, t: Ticket, method: string, who: string): Promise<boolean> {
  if (t.total_cents === null) throw new Problem("Weigh the laundry first, so there is a total to pay.");
  const done = await env.DB
    .prepare("UPDATE orders SET pay_status = 'paid', pay_method = ?, paid_at = datetime('now') WHERE id = ? AND pay_status = 'unpaid'")
    .bind(method, t.id)
    .run();
  if (!done.meta.changes) return false;
  await logEvent(env.DB, t.id, who, `Paid ${money(t.total_cents)} by ${method}`).run();
  if (t.referrer_id && !t.referral_paid) {
    const first = await env.DB.prepare("UPDATE orders SET referral_paid = 1 WHERE id = ? AND referral_paid = 0").bind(t.id).run();
    if (first.meta.changes) await giveCredit(env, t.referrer_id, t.referral_cents, `order-${t.id}`);
  }
  await tellTicket(env, t.id, "paid");
  return true;
}

/** Asks Stripe whether this ticket's checkout went through. */
export async function checkPayment(env: Env, t: Ticket): Promise<boolean> {
  if (t.pay_status === "paid" || !t.stripe_session_id || !stripe.stripeOn(env)) return false;
  const s = await stripe.getSession(env, t.stripe_session_id);
  return s.payment_status === "paid" ? markPaid(env, t, "card", "customer") : false;
}

/** Shuts an open Stripe page so nobody pays an old total, or pays twice. If they already paid, that is recorded and the change stops. */
async function closeCheckout(env: Env, t: Ticket) {
  if (t.pay_status === "paid" || !t.stripe_session_id || !stripe.stripeOn(env)) return;
  let s = await stripe.getSession(env, t.stripe_session_id);
  if (s.status === "open") {
    try {
      await stripe.expireSession(env, s.id);
      return;
    } catch {
      s = await stripe.getSession(env, s.id); // it was paid or ran out a moment ago
    }
  }
  if (s.payment_status === "paid") {
    await markPaid(env, t, "card", "customer");
    throw new Problem(`${t.name} has just paid this ticket by card, so nothing was changed.`);
  }
}

/** The dispatcher took the money another way. */
export async function paidByHand(env: Env, t: Ticket, method: string, who: string) {
  await closeCheckout(env, t);
  await markPaid(env, t, method, who);
}

/** The Stripe page for this ticket, reusing one that is still open so nobody can pay twice. */
export async function paymentPage(env: Env, t: Ticket): Promise<string> {
  if (!stripe.stripeOn(env)) throw new Problem("Card payments aren't available yet. We'll text you how to pay.");
  if (t.pay_status === "paid" || !t.total_cents) throw new Problem("There is nothing to pay on this ticket.");
  if (t.stripe_session_id) {
    const s = await stripe.getSession(env, t.stripe_session_id);
    if (s.payment_status === "paid") {
      await markPaid(env, t, "card", "customer");
      return `/t/${t.token}`;
    }
    if (s.status === "open" && s.url && s.amount_total === t.total_cents) return s.url;
  }
  const s = await stripe.createPayment(env, {
    token: t.token, number: ticketNo(t.id), cents: t.total_cents, email: t.email, customer: t.stripe_customer_id,
    description: `${pounds(t.weight_lb ?? 0)} washed and folded, pickup and delivery`,
  });
  await env.DB.prepare("UPDATE orders SET stripe_session_id = ? WHERE id = ?").bind(s.id, t.id).run();
  return s.url!;
}

export async function planCheckoutPage(env: Env, sub: Subscription, customer: Customer): Promise<string> {
  if (sub.stripe_session_id) {
    const s = await stripe.getSession(env, sub.stripe_session_id);
    if (s.status === "open" && s.url) return s.url;
    if (s.status === "complete") return `/plan/${sub.token}`;
  }
  if (sub.status !== "checkout" || !stripe.stripeOn(env)) throw new Problem("This plan isn't ready for payment yet. We'll text you.");
  const s = await stripe.createPlanCheckout(env, {
    token: sub.token, name: sub.plan_name, cents: sub.price_cents, included_lb: sub.included_lb,
    email: sub.email || customer.email, customer: customer.stripe_customer_id, discount: sub.referral_cents,
  });
  await env.DB.prepare("UPDATE subscriptions SET stripe_session_id = ? WHERE id = ?").bind(s.id, sub.id).run();
  return s.url!;
}

/** Turns a plan on when its first payment has gone through. Returns true the one time it starts. */
export async function checkPlanPayment(env: Env, sub: Subscription): Promise<boolean> {
  if (sub.status !== "checkout" || !sub.stripe_session_id || !stripe.stripeOn(env)) return false;
  const s = await stripe.getSession(env, sub.stripe_session_id);
  if (s.status !== "complete" || !s.customer || !s.subscription) return false;
  const started = await startPlan(env, sub, { customer: s.customer, subscription: s.subscription });
  if (started) {
    const c = (await customerById(env.DB, sub.customer_id))!;
    const first = await env.DB.prepare("SELECT MIN(pickup_date) d FROM orders WHERE subscription_id = ?").bind(sub.id).first<{ d: string }>();
    await alertOwner(env, `Plan paid: ${c.name}, ${sub.plan_name}`, [
      `${c.name}, ${showPhone(c.phone)}, paid for the ${sub.plan_name} plan (${money(sub.price_cents)} a week).`,
      `First pickup ${shortDate(first?.d ?? sub.next_date)}, ${windowName(sub.pickup_window).toLowerCase()}, ${fullAddress(sub)}.`,
    ]);
  }
  return started;
}

/** Every ten minutes: finish payments where the customer closed the page, and keep weekly pickups coming. */
/** The day before a pickup, between 9 and 7, reminds customers who haven't just been told about it. */
async function remind(env: Env) {
  const hour = hourNow();
  if (hour < 9 || hour >= 19) return;
  const { results } = await env.DB
    .prepare(`SELECT o.id FROM orders o WHERE o.status = 'confirmed' AND o.pickup_date = ? AND o.email != '' AND o.email NOT IN (SELECT email FROM email_off)
      AND NOT EXISTS (SELECT 1 FROM emails e WHERE e.about = 'ticket-' || o.id
        AND (e.kind = 'reminder-' || o.pickup_date OR ((e.kind LIKE 'confirmed-%' OR e.kind LIKE 'moved-%') AND e.sent_at > datetime('now','-20 hours')))) LIMIT 20`)
    .bind(addDays(today(), 1))
    .all<{ id: number }>();
  for (const o of results) await tellTicket(env, o.id, "reminder");
}

export async function housekeeping(env: Env, hourly: boolean) {
  await fillPlans(env);
  await remind(env);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
    env.DB.prepare("DELETE FROM staff_links WHERE expires_at < datetime('now')"),
  ]);
  if (!stripe.stripeOn(env)) return;
  const quietly = async (what: string, job: () => Promise<unknown>) => {
    try { await job(); } catch (e) { console.error(what, e); }
  };
  const waiting = await env.DB
    .prepare("SELECT * FROM subscriptions WHERE status = 'checkout' AND stripe_session_id IS NOT NULL AND created_at > datetime('now','-30 days') LIMIT 20")
    .all<Subscription>();
  for (const s of waiting.results) await quietly("plan check", () => checkPlanPayment(env, s));
  for (const t of await tickets(env.DB, "WHERE o.pay_status = 'unpaid' AND o.stripe_session_id IS NOT NULL AND o.status NOT IN ('cancelled','skipped') LIMIT 20")) {
    await quietly("payment check", () => checkPayment(env, t));
  }
  if (!hourly) return;
  const live = await env.DB.prepare("SELECT * FROM subscriptions WHERE status IN ('active','ending') AND stripe_subscription_id IS NOT NULL LIMIT 40").all<Subscription>();
  for (const s of live.results) {
    await quietly("plan status", async () => {
      const now = await stripe.getSubscription(env, s.stripe_subscription_id!);
      const problem = ["past_due", "unpaid", "incomplete", "incomplete_expired"].includes(now.status) ? 1 : 0;
      if (problem !== s.payment_problem) await env.DB.prepare("UPDATE subscriptions SET payment_problem = ? WHERE id = ?").bind(problem, s.id).run();
      if (now.status === "canceled" && s.status === "active") {
        await env.DB.prepare("UPDATE subscriptions SET status = 'ending', ends_on = ? WHERE id = ?").bind(today(), s.id).run();
        await env.DB.prepare("UPDATE orders SET status = 'cancelled' WHERE subscription_id = ? AND status IN ('new','confirmed') AND pickup_date > ?").bind(s.id, today()).run();
        await settleEndedPlan(env, s);
      }
    });
  }
}
