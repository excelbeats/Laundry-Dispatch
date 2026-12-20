import { load, money } from "../../public/js/pricing.js";
import { windowName } from "./area.ts";
import { dayName, longDate, shortDate } from "./dates.ts";
import type { Driver, Subscription, Ticket } from "./store.ts";

// What each customer email says. No sending happens here, so the wording can be tested.

export type TicketNews = "booked" | "confirmed" | "moved" | "reminder" | "ready" | "total" | "delivered" | "paid" | "declined" | "refunded" | "cancelled" | "skipped";
export type PlanNews = "requested" | "approved" | "started" | "cancelled";

export interface Letter {
  /** Sent once per kind, so a repeated tap or a step taken back never emails twice. */
  kind: string;
  subject: string;
  lines: string[];
  facts?: [string, string][];
  button: { label: string; url: string };
}

/** A first name that is safe to greet. Booking names are typed by strangers, so anything odd is left out. */
export function hello(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}'’-]{2,20}$/u.test(first) ? `Hi ${first},` : "Hi,";
}

const time = (window: string) => (window === "any" ? "" : `, ${windowName(window).toLowerCase()}`);

export function ticketLetter(news: TicketNews, t: Ticket, site: string, cards: boolean): Letter {
  const no = t.id + 1000;
  const day = longDate(t.pickup_date);
  const when = `${day}${time(t.pickup_window)}`;
  const url = `${site}/t/${t.token}`;
  const open = { label: "Open your ticket", url };
  const hi = hello(t.name);
  const total = t.total_cents ?? 0;
  const due = t.pay_status === "unpaid" && total > 0;
  const cardPlan = Boolean(t.subscription_id && t.stripe_subscription_id);
  const onFile = due && t.card_state === "saved"; // it charges by itself
  const pay = due && cards && !onFile ? { label: `Pay ${money(total)}`, url } : open;
  const bill: [string, string][] = [["Ticket", `No. ${no}`], ["Weight", load(t.weight_lb ?? 0, t.comforters)], ...(cardPlan && !due ? [] : [["Total", money(total)] as [string, string]])];
  const howToPay = onFile ? `We'll charge your ${t.card_label}.` : due ? (cards ? "You can pay by card from your ticket." : "We'll text you how to pay.")
    : cardPlan ? (total > 0 ? `${t.comforters ? "You had extras" : "You went over your plan's pounds"} this week, so ${money(total)} goes on your next bill.` : "It's all covered by your plan.")
    : total > 0 ? "It's already paid." : "There's nothing to pay.";

  switch (news) {
    case "booked":
      return {
        kind: "booked", subject: `We have your pickup request for ${shortDate(t.pickup_date)}`,
        lines: [hi, t.card_state === "saved"
          ? `Thanks for booking. We'll confirm your pickup soon. Nothing is charged today. After we weigh your laundry we charge your ${t.card_label} and email you the receipt.`
          : "Thanks for booking. We'll confirm your pickup soon. Nothing is charged today."],
        facts: [["Ticket", `No. ${no}`], ["Pickup", when], ...(t.card_label ? [["Card", t.card_label] as [string, string]] : [])], button: open,
      };
    case "confirmed":
      return {
        kind: `confirmed-${t.pickup_date}`, subject: `Your pickup is confirmed for ${shortDate(t.pickup_date)}`,
        lines: [hi, `You're set. We're coming ${day}, so please have your bag ready by the door.`],
        facts: [["Ticket", `No. ${no}`], ["Pickup", when]], button: open,
      };
    case "moved":
      return {
        kind: `moved-${t.pickup_date}-${t.pickup_window}`, subject: `Your pickup moved to ${shortDate(t.pickup_date)}`,
        lines: [hi, "Your laundry pickup has a new time. If it doesn't work for you, reply to this email."],
        facts: [["Ticket", `No. ${no}`], ["New pickup", when]], button: open,
      };
    case "reminder":
      return {
        kind: `reminder-${t.pickup_date}`, subject: "Laundry pickup tomorrow",
        lines: [hi, `We're coming tomorrow, ${day}. Please have your bag ready by the door.`,
          t.subscription_id ? "Need to skip this week? Do it today from your ticket." : "Change of plans? Cancel from your ticket any time before we collect it."],
        facts: [["Ticket", `No. ${no}`], ["Pickup", when]], button: open,
      };
    case "ready":
      return {
        kind: "ready", subject: due ? `Your laundry is ready. Total ${money(total)}` : "Your laundry is washed and folded",
        lines: [hi, `Your laundry is washed, folded and ready to come home. ${howToPay}`], facts: bill, button: pay,
      };
    case "total":
      return {
        kind: `total-${t.weight_lb}-${total}`, subject: `Corrected total for ticket ${no}`,
        lines: [hi, `We corrected your ticket. This replaces the total we sent before. ${howToPay}`], facts: bill, button: pay,
      };
    case "delivered":
      return {
        kind: "delivered", subject: "Your laundry is back home",
        lines: [hi, `Your clean laundry has been delivered. ${due ? howToPay : "Thank you!"}`, "If anything isn't right, reply to this email."],
        ...(due ? { facts: bill } : {}), button: pay,
      };
    case "paid":
      return {
        kind: "paid", subject: `Receipt: ${money(total)} for ticket ${no}`,
        lines: [hi, t.card_state === "saved" && t.pay_method === "card" ? `We weighed your laundry and charged your ${t.card_label}. Thank you!` : "We got your payment. Thank you!"],
        facts: [["Ticket", `No. ${no}`], ["Weight", load(t.weight_lb ?? 0, t.comforters)], ["Paid", `${money(total)}${t.pay_method && t.pay_method !== "other" ? ` by ${t.pay_method}` : ""}`]], button: open,
      };
    case "declined":
      return {
        kind: `declined-${t.charge_tries}`, subject: `Your card didn't go through for ${money(total)}`,
        lines: [hi, `We weighed your laundry and tried your ${t.card_label}, but the bank declined it. Please pay with another card.`], facts: bill, button: pay,
      };
    case "refunded":
      return {
        kind: `refunded-${total}`, subject: `Corrected total and refund for ticket ${no}`,
        lines: [hi, "We corrected your ticket and sent the difference back to your card. Banks usually take 5 to 10 days to show it."],
        facts: [...bill, ["Refunded so far", money(t.refunded_cents)]], button: open,
      };
    case "cancelled":
      return {
        kind: "cancelled", subject: `Your ${shortDate(t.pickup_date)} pickup is cancelled`,
        lines: [hi, `Your pickup for ${day} is cancelled${t.subscription_id ? "" : " and nothing was charged"}.`, "If you didn't expect this, reply to this email."], button: open,
      };
    case "skipped":
      return {
        kind: "skipped", subject: `You're skipping ${shortDate(t.pickup_date)}`,
        lines: [hi, `We won't come ${day}. ${cardPlan ? "That week comes off your next bill." : "You won't be charged for that week."}`], button: open,
      };
  }
}

export function planLetter(news: PlanNews, s: Subscription, name: string, site: string, firstPickup?: string): Letter {
  const button = { label: "Open your plan", url: `${site}/plan/${s.token}` };
  const hi = hello(name);
  const week = `${money(s.price_cents)} a week`;
  const first = firstPickup ?? s.next_date;
  const facts: [string, string][] = [["Plan", s.plan_name], ["Price", week], ["Includes", `One pickup a week, up to ${s.included_lb} lb`], ["Extra pounds", `${money(s.rate_cents)} a pound`]];
  switch (news) {
    case "requested":
      return {
        kind: "requested", subject: `We have your ${s.plan_name} plan request`,
        lines: [hi, `Thanks for choosing a weekly plan. We're checking that ${longDate(first)} works for our route and we'll be in touch soon. Nothing has been charged.`],
        facts, button,
      };
    case "approved":
      return {
        kind: "approved", subject: `Your ${s.plan_name} plan is approved`,
        lines: [hi, `Your plan is approved. Add your card to start, and we'll pick up ${longDate(first)}.`], facts, button: { ...button, label: "Add your card" },
      };
    case "started":
      return {
        kind: "started", subject: `Your ${s.plan_name} plan is on`,
        lines: [hi, `Your weekly plan has started. We pick up every ${dayName(first)}, starting ${longDate(first)}.`,
          s.stripe_subscription_id ? `Your card is charged ${week} until you cancel. Extra pounds go on the next bill.` : `It's ${week} until you cancel, and we'll sort out payment with you directly.`,
          "You can skip a week up to the day before, or cancel any time, from your plan page. Keep this email so you have the link."],
        facts, button,
      };
    case "cancelled":
      return {
        kind: "cancelled", subject: `Your ${s.plan_name} plan is cancelled`,
        lines: [hi, s.ends_on ? `Your plan is cancelled. It runs through the week you've paid for and ends ${longDate(s.ends_on)}. You won't be charged again.` : "Your plan is cancelled and you won't be charged.",
          "If you didn't ask for this, reply to this email."], button,
      };
  }
}

// ---------- drivers ----------

export type StopNews = "added" | "moved" | "dropped";
type Stop = { leg: "pickup" | "delivery"; driver: number };

/** Who is due to drive to this ticket right now, if anyone. */
const stopOf = (t: Ticket): Stop | null =>
  t.status === "confirmed" && t.pickup_driver_id ? { leg: "pickup", driver: t.pickup_driver_id }
    : t.status === "ready" && t.delivery_driver_id ? { leg: "delivery", driver: t.delivery_driver_id }
    : null;

/** What changed for a driver between two looks at the same ticket. Doing the stop isn't news. */
export function stopChanges(before: Ticket, after: Ticket): { driver: number; news: StopNews; leg: Stop["leg"] }[] {
  const b = stopOf(before);
  const a = stopOf(after);
  const same = a && b && a.driver === b.driver && a.leg === b.leg;
  if (same) return a.leg === "pickup" && (before.pickup_date !== after.pickup_date || before.pickup_window !== after.pickup_window) ? [{ ...a, news: "moved" }] : [];
  const done = b && (b.leg === "pickup" ? ["picked_up", "ready", "delivered"] : ["delivered"]).includes(after.status);
  return [...(b && !done ? [{ ...b, news: "dropped" as const }] : []), ...(a ? [{ ...a, news: "added" as const }] : [])];
}

/** One email for everything that changed in one go. */
export function driverLetter(d: Pick<Driver, "name" | "token">, news: StopNews, leg: Stop["leg"], stops: Ticket[], site: string): Omit<Letter, "kind"> {
  const t = stops[0]!;
  const n = stops.length;
  const place = (x: Ticket) => `${x.address}${x.unit ? ` ${x.unit}` : ""}`;
  const when = (x: Ticket) => (leg === "pickup" ? `${shortDate(x.pickup_date)}${time(x.pickup_window)}` : "Ready now");
  const many = `${n} ${leg === "pickup" ? "pickups" : "deliveries"}`;
  const subject = {
    added: n > 1 ? `${many} added to your route` : `New ${leg}: ${leg === "pickup" ? `${shortDate(t.pickup_date)}, ` : ""}${place(t)}`,
    moved: n > 1 ? `${many} moved` : `Pickup moved to ${shortDate(t.pickup_date)}: ${place(t)}`,
    dropped: n > 1 ? `${many} taken off your route` : `Don't go: ${leg} at ${place(t)}`,
  }[news];
  const line = {
    added: n > 1 ? `You have ${many} to do.` : `You have a new ${leg}.`,
    moved: n > 1 ? "These pickups have a new time." : "This pickup has a new time.",
    dropped: n > 1 ? "These stops were cancelled, skipped or given to someone else, so you don't need to go." : "This stop was cancelled, skipped or given to someone else, so you don't need to go.",
  }[news];
  return {
    subject, lines: [hello(d.name), line],
    facts: n > 1 ? stops.map((x) => [x.name, `${when(x)}, ${place(x)}`]) : [["Customer", t.name], ["When", when(t)], ["Where", place(t)]],
    button: { label: "Open your route", url: `${site}/run/${d.token}` },
  };
}

export const driverWelcome = (d: Pick<Driver, "name" | "token">, site: string): Omit<Letter, "kind"> => ({
  subject: "Your Laundry Dispatch route link",
  lines: [hello(d.name), "This link is your route. It always shows your latest stops, directions and where to enter the weight. Save it on your phone, and don't share it.", "We'll email you when a stop is added, moved or dropped."],
  button: { label: "Open your route", url: `${site}/run/${d.token}` },
});
