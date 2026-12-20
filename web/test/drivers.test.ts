import assert from "node:assert/strict";
import { test } from "node:test";
import { driverLetter, stopChanges } from "../src/lib/letters.ts";
import type { Ticket } from "../src/lib/store.ts";

const t = { id: 1, name: "Maria Lopez", status: "confirmed", pickup_driver_id: 7, delivery_driver_id: null, pickup_date: "2026-12-22", pickup_window: "morning", address: "13230 Penn St", unit: "" } as unknown as Ticket;
const news = (b: object, a: object) => stopChanges({ ...t, ...b } as Ticket, { ...t, ...a } as Ticket).map((x) => `${x.driver} ${x.news} ${x.leg}`);

test("a driver hears about stops that are added, moved or dropped", () => {
  assert.deepEqual(news({ pickup_driver_id: null }, {}), ["7 added pickup"]);
  assert.deepEqual(news({ status: "new" }, {}), ["7 added pickup"]);
  assert.deepEqual(news({}, { pickup_date: "2026-12-23" }), ["7 moved pickup"]);
  for (const status of ["cancelled", "skipped", "new"]) assert.deepEqual(news({}, { status }), ["7 dropped pickup"]);
  assert.deepEqual(news({ status: "ready" }, { status: "ready", delivery_driver_id: 7 }), ["7 added delivery"]);
});

test("handing a stop over tells both drivers", () => {
  assert.deepEqual(news({}, { pickup_driver_id: 8 }), ["7 dropped pickup", "8 added pickup"]);
});

test("doing the stop, or a change that isn't theirs, stays quiet", () => {
  assert.deepEqual(news({}, { status: "picked_up" }), []);
  assert.deepEqual(news({ status: "ready", delivery_driver_id: 7 }, { status: "delivered", delivery_driver_id: 7 }), []);
  assert.deepEqual(news({}, {}), []);
  assert.deepEqual(news({ status: "new", pickup_driver_id: null }, { status: "new" }), []); // not confirmed yet
  assert.deepEqual(news({ pickup_driver_id: null }, { pickup_driver_id: null, status: "cancelled" }), []);
});

test("a full route is one email", () => {
  const l = driverLetter({ name: "Sam", token: "tok" }, "added", "pickup", [t, { ...t, id: 2, name: "Dana" } as Ticket], "https://x.com");
  assert.equal(l.subject, "2 pickups added to your route");
  assert.equal(l.facts!.length, 2);
  assert.equal(l.button.url, "https://x.com/run/tok");
  assert.match(driverLetter({ name: "Sam", token: "tok" }, "dropped", "pickup", [t], "https://x.com").subject, /^Don't go/);
});
