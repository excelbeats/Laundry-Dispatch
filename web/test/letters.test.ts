import assert from "node:assert/strict";
import { test } from "node:test";
import { render } from "../src/lib/email.ts";
import { hello, planLetter, ticketLetter, type TicketNews } from "../src/lib/letters.ts";
import type { Subscription, Ticket } from "../src/lib/store.ts";

const site = "https://laundrydispatch.com";
const t = {
  id: 1, token: "tok", name: "Maria Lopez", pickup_date: "2026-12-22", pickup_window: "morning", subscription_id: null, stripe_subscription_id: null,
  weight_lb: 32, total_cents: 7200, pay_status: "unpaid", pay_method: null, card_state: "", card_label: "", charge_tries: 0, refunded_cents: 0,
} as unknown as Ticket;
const plan = {
  token: "ptok", plan_name: "Plus", price_cents: 6900, included_lb: 30, rate_cents: 225, next_date: "2026-12-28", ends_on: null, stripe_subscription_id: "sub_1",
} as unknown as Subscription;
const say = (l: { lines: string[] }) => l.lines.join(" ");

test("the ready email carries the total, and a pay button only when cards are on", () => {
  const on = ticketLetter("ready", t, site, true);
  assert.equal(on.subject, "Your laundry is ready. Total $72.00");
  assert.deepEqual(on.button, { label: "Pay $72.00", url: `${site}/t/tok` });
  const off = ticketLetter("ready", t, site, false);
  assert.equal(off.button.label, "Open your ticket");
  assert.match(say(off), /text you how to pay/);
});

test("nobody is asked to pay for a ticket that is paid or covered", () => {
  for (const news of ["ready", "delivered", "total"] as TicketNews[]) {
    for (const x of [{ pay_status: "paid" }, { total_cents: 0 }, { subscription_id: 1, stripe_subscription_id: "sub_1", pay_status: "paid", total_cents: 450 }]) {
      const l = ticketLetter(news, { ...t, ...x } as Ticket, site, true);
      assert.doesNotMatch(l.button.label + say(l), /Pay \$|can pay/);
    }
  }
  assert.match(say(ticketLetter("ready", { ...t, subscription_id: 1, stripe_subscription_id: "s", pay_status: "paid", total_cents: 450 } as Ticket, site, true)), /\$4\.50 goes on your next bill/);
});

test("a cancelled plan pickup never claims nothing was charged", () => {
  assert.match(say(ticketLetter("cancelled", t, site, true)), /nothing was charged/);
  assert.doesNotMatch(say(ticketLetter("cancelled", { ...t, subscription_id: 1 } as Ticket, site, true)), /nothing was charged/);
});

test("corrected totals and new days can be sent again, the same news cannot", () => {
  const kind = (x: object, n: TicketNews) => ticketLetter(n, { ...t, ...x } as Ticket, site, true).kind;
  assert.notEqual(kind({}, "total"), kind({ total_cents: 7500 }, "total"));
  assert.notEqual(kind({}, "moved"), kind({ pickup_date: "2026-12-23" }, "moved"));
  assert.equal(kind({}, "ready"), kind({ total_cents: 1 }, "ready"));
});

test("the plan email states the price, how often, and how to stop", () => {
  const l = planLetter("started", plan, "Dana Kim", site, "2026-12-28");
  assert.match(say(l), /every Monday, starting Monday, December 28/);
  assert.match(say(l), /charged \$69\.00 a week until you cancel/);
  assert.match(say(l), /cancel any time/);
  assert.equal(l.button.url, `${site}/plan/ptok`);
});

test("a name can't smuggle a message or a link into an email", () => {
  assert.equal(hello("Maria Lopez"), "Hi Maria,");
  assert.equal(hello("José"), "Hi José,");
  for (const n of ["www.evil.com now", "<b>x</b>", "http://x", "1234", "", "A".repeat(40)]) assert.equal(hello(n), "Hi,");
  const { html, text } = render({ to: "a@b.c", subject: "<x>", lines: ["<script>"], facts: [["<i>", "\"&"]], button: { label: "Go", url: "https://a/?b=1&c=2" } }, { stopUrl: "https://a/off" });
  assert.doesNotMatch(html, /<script>|<i>|<x>/);
  assert.match(text, /Stop these emails: https:\/\/a\/off/);
});

const visa = { card_state: "saved", card_label: "Visa ending 4242" };
test("with a card on file nobody is told to pay or that we'll text them", () => {
  for (const news of ["booked", "ready", "delivered"] as TicketNews[]) {
    const l = ticketLetter(news, { ...t, ...visa } as Ticket, site, true);
    assert.doesNotMatch(l.button.label + say(l), /Pay \$|can pay|text you how to pay/);
  }
  assert.match(say(ticketLetter("booked", { ...t, ...visa } as Ticket, site, true)), /charge your Visa ending 4242/);
  assert.match(say(ticketLetter("paid", { ...t, ...visa, pay_status: "paid", pay_method: "card" } as Ticket, site, true)), /charged your Visa ending 4242/);
});

test("a declined card gets a pay link, and a second decline is sent again", () => {
  const bad = { ...t, ...visa, card_state: "failed", charge_tries: 1 } as Ticket;
  const l = ticketLetter("declined", bad, site, true);
  assert.equal(l.button.label, "Pay $72.00");
  assert.notEqual(l.kind, ticketLetter("declined", { ...bad, charge_tries: 2 } as Ticket, site, true).kind);
});
