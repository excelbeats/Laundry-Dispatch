import assert from "node:assert/strict";
import { test } from "node:test";
import { tooHeavy, type Ticket } from "../src/lib/store.ts";
import { StripeError } from "../src/lib/stripe.ts";

const heavy = (lb: number, x: object) => tooHeavy({ subscription_id: null, est_lb: null, included_lb: 0, comforters: 0, ...x } as unknown as Ticket, lb);

test("a likely typo is never charged by a driver", () => {
  assert.equal(heavy(320, { est_lb: 32 }), true);
  assert.equal(heavy(38, { est_lb: 30 }), false);
  assert.equal(heavy(35, { est_lb: 10 }), false); // small guesses are often wrong
  assert.equal(heavy(61, {}), true);
  assert.equal(heavy(45, { subscription_id: 1, included_lb: 20 }), true);
});

test("only a clear no from Stripe counts as declined", () => {
  assert.equal(new StripeError("declined", "card_declined", 402).refused, true);
  for (const status of [409, 429, 500, 503]) assert.equal(new StripeError("busy", "x", status).refused, false);
});

test("a driver can add a comforter or two, but not a pile nobody mentioned", () => {
  const n = (booked: number, found: number) => tooHeavy({ subscription_id: null, est_lb: 30, included_lb: 0, comforters: booked } as unknown as Ticket, 30, found);
  assert.equal(n(0, 2), false);
  assert.equal(n(0, 3), true);
  assert.equal(n(4, 5), false);
});
