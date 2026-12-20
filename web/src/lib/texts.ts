import { load, money } from "../../public/js/pricing.js";
import { windowName } from "./area.ts";
import { shortDate } from "./dates.ts";
import type { Customer, Driver, Subscription, Ticket } from "./store.ts";

// Ready-to-send messages. Tapping one opens the owner's own texting app with the
// words filled in, so texts come from a number customers can reply to and cost nothing.

export const smsLink = (phone: string, body: string) => `sms:+1${phone}?&body=${encodeURIComponent(body)}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function customerText(t: Ticket, site: string, cards: boolean): { label: string; body: string } {
  const hi = `Hi ${firstName(t.name)}, it's Laundry Dispatch.`;
  const link = `${site}/t/${t.token}`;
  const when = `${shortDate(t.pickup_date)}${t.pickup_window === "any" ? "" : ` (${windowName(t.pickup_window).toLowerCase()})`}`;
  const owes = t.total_cents !== null && t.pay_status === "unpaid" && t.total_cents > 0;
  if (t.card_state === "needed") return { label: "Text card link", body: `${hi} Your pickup request is almost done. Add your card here to finish, nothing is charged today: ${link}` };
  if (owes && t.card_state === "failed") return { label: "Text pay link", body: `${hi} Your laundry came to ${load(t.weight_lb!, t.comforters)}, total ${money(t.total_cents!)}, but your card was declined. You can pay with another card here: ${link}` };
  if (owes && t.card_state !== "saved") {
    const pay = cards ? ` You can pay here: ${link}` : ` Your ticket: ${link}`;
    const lead = t.status === "delivered" ? "Your laundry is back home." : t.status === "ready" ? "Your laundry is washed and folded." : "We weighed your laundry.";
    return { label: cards ? "Text total and pay link" : "Text total", body: `${hi} ${lead} It came to ${load(t.weight_lb!, t.comforters)}, total ${money(t.total_cents!)}.${pay}` };
  }
  switch (t.status) {
    case "new":
    case "confirmed":
      return { label: "Text confirmation", body: `${hi} You're set for pickup ${when}. Please have your bag ready. Your ticket: ${link}` };
    case "picked_up":
      return { label: "Text picked up", body: `${hi} We have your laundry. Follow it here: ${link}` };
    case "ready":
      return { label: "Text on the way", body: `${hi} Your laundry is washed, folded and on the way back to you. ${link}` };
    case "delivered":
      return { label: "Text delivered", body: `${hi} Your laundry is back home. Thank you!` };
    default:
      return { label: "Text customer", body: hi };
  }
}

export const planText = (s: Subscription, c: Customer, site: string) =>
  `Hi ${firstName(c.name)}, it's Laundry Dispatch. Your ${s.plan_name} plan is approved. Add your card here to start, and we'll pick up ${shortDate(s.next_date)}: ${site}/plan/${s.token}`;

export const driverText = (d: Driver, site: string, stops: number) =>
  `Hi ${firstName(d.name)}, you have ${stops} stop${stops === 1 ? "" : "s"}. Your route: ${site}/run/${d.token}`;
