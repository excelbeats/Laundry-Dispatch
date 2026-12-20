import assert from "node:assert/strict";
import { test } from "node:test";
import { bestPlan, load, oneOff, planWeek, washLines } from "../public/js/pricing.js";
import { rightAddress } from "../src/lib/address.ts";
import { cityForZip } from "../src/lib/area.ts";
import { addDays, daySpan, isDate, today, weekday } from "../src/lib/dates.ts";
import { checkPassword, cleanPhone, hashPassword, token } from "../src/lib/ids.ts";
import { DEFAULTS, openDays, pickupHours, timesOn } from "../src/lib/settings.ts";
import { bill } from "../src/lib/store.ts";

const base = {
  subscription_id: null, rate_cents: 225, min_cents: 4000, fee_cents: 700, fee_waived: 0, included_lb: 0,
  plan_cents: 0, comforters: 0, comforter_cents: 1500, referral_cents: 0, credit_cents: 0, adjust_cents: 0, adjust_note: "",
};
const sum = (l: { cents: number }[]) => l.reduce((n, x) => n + x.cents, 0);

test("the business plan's average order: 30 lb is $67.50 plus $7", () => {
  const q = oneOff(30, DEFAULTS);
  assert.deepEqual([q.wash, q.fee, q.total], [6750, 700, 7450]);
});

test("small orders pay the $40 minimum plus the fee", () => {
  assert.equal(oneOff(10, DEFAULTS).total, 4700);
  assert.equal(oneOff(17.7, DEFAULTS).atMinimum, true);
  assert.equal(oneOff(17.8, DEFAULTS).atMinimum, false);
});

test("a plan charges only for pounds over the limit", () => {
  const plus = DEFAULTS.plans[1]!;
  assert.equal(planWeek(30, plus, 225).total, 6900);
  assert.deepEqual(planWeek(36.4, plus, 225), { extraLb: 6.4, extra: 1440, total: 8340 });
});

test("each plan beats a one-off at its own weight, and is the one we suggest there", () => {
  for (const p of DEFAULTS.plans) {
    assert.ok(p.price_cents < oneOff(p.included_lb, DEFAULTS).total, p.name);
    assert.equal(bestPlan(p.included_lb, DEFAULTS.plans, 225).id, p.id);
  }
});

test("ticket lines always add up to the total", () => {
  for (const extra of [{}, { comforters: 2 }, { comforters: 1, referral_cents: 1000, fee_waived: 1 }, { fee_waived: 1 }, { referral_cents: 1000 }, { adjust_cents: -500 }, { adjust_cents: 1250 }, { credit_cents: 2000, fee_waived: 1 }]) {
    for (const lb of [5, 17.8, 30, 62.3]) {
      const b = bill({ ...base, ...extra }, lb);
      assert.equal(sum(b.lines), b.total);
    }
  }
});

test("comforters are $15 each on top of the pounds, and count toward the minimum", () => {
  assert.equal(oneOff(30, DEFAULTS, { comforters: 2 }).total, 6750 + 3000 + 700);
  assert.equal(oneOff(10, DEFAULTS, { comforters: 1 }).total, 4700); // $22.50 + $15 is still under $40
  assert.equal(oneOff(0, DEFAULTS, { comforters: 3 }).wash, 4500);
  assert.deepEqual(washLines(30, DEFAULTS, 1).map((l) => l.label), ["Wash and fold, 30 lb", "1 comforter"]);
  assert.deepEqual(washLines(0, DEFAULTS, 1), [{ label: "Minimum order, with 1 comforter", cents: 4000 }]);
  assert.deepEqual(washLines(0, DEFAULTS, 3), [{ label: "3 comforters", cents: 4500 }]);
  assert.deepEqual([load(30, 0), load(30, 1), load(0, 2)], ["30 lb", "30 lb and 1 comforter", "2 comforters"]);
});

test("on a plan, comforters are extra even inside the pounds", () => {
  const plan = { ...base, subscription_id: 1, min_cents: 0, fee_cents: 0, included_lb: 30, comforters: 1 };
  assert.equal(bill(plan, 28).total, 1500);
  assert.equal(bill(plan, 32).total, 450 + 1500);
  assert.equal(bill({ ...plan, plan_cents: 6900 }, 28).total, 8400);
});

test("discounts never take a ticket below zero", () => {
  const b = bill({ ...base, referral_cents: 1000, adjust_cents: -99999, credit_cents: 5000 }, 10);
  assert.equal(b.total, 0);
  assert.equal(sum(b.lines), 0);
});

test("plan tickets: card-billed plans owe only extras, hand-billed plans owe the week too", () => {
  const plan = { ...base, subscription_id: 1, min_cents: 0, fee_cents: 0, included_lb: 30 };
  assert.equal(bill(plan, 28).total, 0);
  assert.equal(bill(plan, 32).total, 450);
  assert.equal(bill({ ...plan, plan_cents: 6900 }, 32).total, 7350);
});

test("only Whittier and La Habra ZIP codes are served", () => {
  assert.equal(cityForZip("90602"), "whittier");
  assert.equal(cityForZip("90631"), "la-habra");
  for (const z of ["90638", "92821", "90210", "", "9060"]) assert.equal(cityForZip(z), null);
});

test("open days follow route days, days off and the daily limit", () => {
  const from = "2026-12-19"; // Saturday
  const s = { ...DEFAULTS, route_days: { whittier: [1, 3], "la-habra": [2] }, closed_dates: ["2026-12-23"] };
  assert.deepEqual(openDays(s, "whittier", {}, from), ["2026-12-21", "2026-12-28", "2026-12-30"]);
  assert.deepEqual(openDays(s, "whittier", { "2026-12-21": 5 }, from), ["2026-12-28", "2026-12-30"]);
  assert.deepEqual(openDays(s, "la-habra", {}, from), ["2026-12-22", "2026-12-29"]);
  assert.deepEqual(openDays({ ...s, taking_bookings: false }, "whittier", {}, from), []);
});

test("weekday pickups are 6am to 8am or after 5pm, and weekends are any time", () => {
  for (const d of ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2027-01-08"]) assert.deepEqual(timesOn(DEFAULTS, d), ["early", "evening", "either"], d);
  for (const d of ["2026-12-26", "2026-12-27"]) assert.deepEqual(timesOn(DEFAULTS, d), ["morning", "afternoon", "evening", "any"], d);
  assert.deepEqual(openDays(DEFAULTS, "whittier", {}, "2026-12-25").slice(0, 3), ["2026-12-26", "2026-12-27", "2026-12-28"]);
  assert.equal(pickupHours(DEFAULTS), "between 6am and 8am or after 5pm Monday to Friday, and any time Saturday and Sunday");
  assert.equal(pickupHours({ ...DEFAULTS, work_days: [] }), "any time every day");
  assert.equal(pickupHours({ ...DEFAULTS, route_days: { whittier: [1, 3], "la-habra": [5] } }), "between 6am and 8am or after 5pm Monday, Wednesday and Friday");
  assert.deepEqual([daySpan([0, 6]), daySpan([4]), daySpan([6, 0, 5]), daySpan([1, 2])], ["Saturday and Sunday", "Thursday", "Friday to Sunday", "Monday and Tuesday"]);
});

test("dates are Los Angeles days, through midnight, month ends and clock changes", () => {
  assert.equal(today(new Date("2026-12-20T07:59:00Z")), "2026-12-19");
  assert.equal(today(new Date("2026-12-20T08:00:00Z")), "2026-12-20");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-13", 7), "2027-03-20");
  assert.equal(weekday("2026-12-19"), 6);
  assert.ok(isDate("2026-02-28") && !isDate("2026-02-30") && !isDate("12/25/2026"));
});

test("phone numbers are cleaned or refused", () => {
  assert.equal(cleanPhone("+1 (562) 555-0134"), "5625550134");
  assert.equal(cleanPhone("562.555.0134"), "5625550134");
  for (const p of ["555-0134", "1234567890", "", "56255501345"]) assert.equal(cleanPhone(p), null);
});

test("passwords check out, and link tokens are long and unique", async () => {
  const h = await hashPassword("correct horse battery");
  assert.ok(await checkPassword("correct horse battery", h));
  assert.ok(!(await checkPassword("correct horse batterz", h)));
  const seen = new Set(Array.from({ length: 500 }, () => token()));
  assert.equal(seen.size, 500);
  assert.ok([...seen].every((t) => /^[A-Za-z0-9]{24}$/.test(t)));
});

test("every version of the address leads to https without www", () => {
  const go = (u: string, site = "https://laundrydispatch.com") => rightAddress(site, u);
  assert.equal(go("http://laundrydispatch.com/book?plan=plus"), "https://laundrydispatch.com/book?plan=plus");
  assert.equal(go("http://www.laundrydispatch.com/"), "https://laundrydispatch.com/");
  assert.equal(go("https://www.laundrydispatch.com/terms"), "https://laundrydispatch.com/terms");
  assert.equal(go("https://laundrydispatch.com/"), null);
  assert.equal(go("https://laundry-dispatch.easysitemakers.workers.dev/"), null);
  assert.equal(go("http://localhost:4369/", "http://localhost:4369"), null);
});
