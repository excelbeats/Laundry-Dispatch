import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import type { App, Env, Staff } from "./env.ts";
import { rightAddress } from "./lib/address.ts";
import { CITY_IDS, DETERGENTS, WINDOWS, cityForZip, windowName, windowRank, type CityId, type WindowId } from "./lib/area.ts";
import { currentStaff, passwordLink, signIn, signOut, staffForLink } from "./lib/auth.ts";
import { tellingDrivers, tellPlan, tellTicket, welcomeDriver } from "./lib/notify.ts";
import { addDays, dayName, isDate, longDate, shortDate, today } from "./lib/dates.ts";
import { alertOwner, sendMail } from "./lib/email.ts";
import type { TicketNews } from "./lib/letters.ts";
import { checkPassword, cleanPhone, hashPassword, sha256, showPhone, token } from "./lib/ids.ts";
import { bookedCounts, getSettings, openDays, saveSettings, timesOn, type Settings } from "./lib/settings.ts";
import { load, money } from "../public/js/pricing.js";
import * as store from "./lib/store.ts";
import { Problem, ticketNo, type Driver, type Order, type Subscription } from "./lib/store.ts";
import { stripeOn } from "./lib/stripe.ts";
import { Book, type FormValues } from "./views/book.tsx";
import * as ui from "./views/dispatch.tsx";
import { Home } from "./views/home.tsx";
import { doc, type SiteInfo } from "./views/layout.tsx";
import { Privacy, Terms } from "./views/legal.tsx";
import { EmailOff, Missing, PlanPage, TicketPage } from "./views/ticket.tsx";

type C = Context<App>;
const app = new Hono<App>();

app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:"], objectSrc: ["'none'"], baseUri: ["'none'"],
      frameAncestors: ["'none'"], formAction: ["'self'", "https://checkout.stripe.com"],
    },
    referrerPolicy: "same-origin",
    xFrameOptions: "DENY",
  }),
);
const guard = csrf();
// Mail apps unsubscribe people from outside this site, so that one form is let through.
app.use((c, next) => (c.req.path.startsWith("/email-off/") ? next() : guard(c, next)));
app.use(async (c, next) => {
  const move = rightAddress(c.env.SITE_URL, c.req.url);
  if (move) return c.redirect(move, 301);
  await next();
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
});

const siteInfo = async (c: C): Promise<SiteInfo> => ({ url: c.env.SITE_URL, email: c.env.CONTACT_EMAIL, settings: await getSettings(c.env.DB) });
const text = (f: FormData | Record<string, unknown>, k: string, max = 200) => {
  const v = f instanceof FormData ? f.get(k) : f[k];
  return typeof v === "string" ? v.trim().slice(0, max) : "";
};
const form = (c: C) => c.req.formData();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ip = (c: C) => c.req.header("cf-connecting-ip") ?? "local";

/** What they picked. "Any time" is narrowed to the times we have on our work days. */
const bestTime = (s: Settings, date: string, win: string) =>
  win in WINDOWS && win !== "any" ? win : timesOn(s, date).at(-1)!;

async function allDays(c: C, s: Settings): Promise<Record<CityId, string[]>> {
  const booked = await bookedCounts(c.env.DB);
  return Object.fromEntries(CITY_IDS.map((id) => [id, openDays(s, id, booked)])) as Record<CityId, string[]>;
}

// ---------- public pages ----------

app.get("/", async (c) => {
  const site = await siteInfo(c);
  const [days, freeSpots] = await Promise.all([allDays(c, site.settings), store.freeFeeSpots(c.env.DB, site.settings)]);
  const nextDay = Object.values(days).flat().sort()[0] ?? null;
  return c.html(doc(<Home site={site} nextDay={nextDay} freeSpots={freeSpots} cards={stripeOn(c.env)} />));
});

app.get("/terms", async (c) => c.html(doc(<Terms site={await siteInfo(c)} cards={stripeOn(c.env)} />)));
app.get("/privacy", async (c) => c.html(doc(<Privacy site={await siteInfo(c)} cards={stripeOn(c.env)} />)));

app.get("/robots.txt", (c) => c.text(`User-agent: *\nDisallow: /dispatch\nDisallow: /run/\n\nSitemap: ${c.env.SITE_URL}/sitemap.xml\n`));
app.get("/sitemap.xml", (c) => {
  const urls = ["/", "/book", "/terms", "/privacy"].map((p) => `<url><loc>${c.env.SITE_URL}${p}</loc></url>`).join("");
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, 200, { "Content-Type": "application/xml" });
});

// ---------- booking ----------

/** The last booking made on this device, so its saved card can be used again. */
const DEVICE = "last_booking";

async function bookPage(c: C, values: FormValues, errors: Record<string, string> = {}, status: 200 | 400 | 429 = 200) {
  const site = await siteInfo(c);
  const [days, freeSpots, saved] = await Promise.all([allDays(c, site.settings), store.freeFeeSpots(c.env.DB, site.settings), store.cardOnDevice(c.env, getCookie(c, DEVICE))]);
  return c.html(doc(<Book site={site} values={values} errors={errors} days={days} freeSpots={freeSpots} cards={stripeOn(c.env)} savedCard={saved?.label ?? ""} />), status);
}

app.get("/book", (c) => {
  const q = c.req.query();
  return bookPage(c, { plan: q.plan ?? "", est_lb: /^\d{1,3}$/.test(q.lb ?? "") ? q.lb! : "", zip: /^\d{5}$/.test(q.zip ?? "") ? q.zip! : "", referral: (q.code ?? "").slice(0, 12) });
});

app.post("/book", async (c) => {
  const f = await form(c);
  if (text(f, "company")) return c.redirect("/"); // only bots fill the hidden field
  const keys = ["plan", "est_lb", "comforters", "address", "unit", "zip", "date", "window", "detergent", "notes", "name", "phone", "email", "referral", "agree", "card"];
  const v = Object.fromEntries(keys.map((k) => [k, text(f, k, k === "notes" ? 500 : 120)])) as FormValues;
  if (!(await c.env.LIMIT_BOOK.limit({ key: ip(c) })).success) return bookPage(c, v, { form: "That's a lot of bookings in a minute. Wait a moment and try again." }, 429);

  const s = await getSettings(c.env.DB);
  const plan = s.plans.find((p) => p.id === v.plan);
  const errors: Record<string, string> = {};
  const city = cityForZip(v.zip ?? "");
  const phone = cleanPhone(v.phone ?? "");
  if ((v.name ?? "").length < 2) errors.name = "Enter your name.";
  if (!phone) errors.phone = "Enter a 10-digit mobile number.";
  if (!/\d/.test(v.address ?? "") || (v.address ?? "").length < 5) errors.address = "Enter your street address, with the house number.";
  if (!city) errors.zip = /^\d{5}$/.test(v.zip ?? "") ? "We only serve Whittier and La Habra right now." : "Enter your 5-digit ZIP code.";
  if (v.email && !EMAIL.test(v.email)) errors.email = "Check your email address.";
  if (!v.email && stripeOn(c.env)) errors.email = plan ? "Enter your email, so we can send your weekly receipts." : "Enter your email, so we can send your receipt.";
  if (!plan && stripeOn(c.env) && v.agree !== "yes") errors.agree = "Tick this box so we can charge your card after we weigh your laundry.";
  const bulky = plan ? 0 : Number(v.comforters || 0);
  if (!Number.isInteger(bulky) || bulky < 0 || bulky > 10) errors.comforters = "Enter a number from 0 to 10. For more than 10, get in touch.";
  if (city) {
    const open = openDays(s, city, await bookedCounts(c.env.DB)).filter((d) => !plan || d <= addDays(today(), 6));
    if (!v.date) errors.date = "Pick a day.";
    else if (!open.includes(v.date)) errors.date = "That day just filled up. Pick another one.";
    else if (v.window! in WINDOWS && v.window !== "any" && !timesOn(s, v.date).includes(v.window as WindowId)) errors.window = `Pick one of the times we have on ${dayName(v.date)}s.`;
  }
  if (Object.keys(errors).length) return bookPage(c, v, errors, 400);

  const lb = Number(v.est_lb);
  const booking: store.Booking = {
    name: v.name!, phone: phone!, email: v.email!.toLowerCase(), address: v.address!, unit: v.unit!, city: city!, zip: v.zip!, date: v.date!,
    window: bestTime(s, v.date!, v.window!), detergent: v.detergent! in DETERGENTS ? v.detergent! : "scented", notes: v.notes!,
    est_lb: (lb > 0 || (bulky && v.est_lb === "0")) && lb <= 500 ? lb : null, comforters: bulky, referral: v.referral!,
  };
  try {
    if (plan) {
      const { sub, customer } = await store.bookPlan(c.env, s, plan, booking);
      c.executionCtx.waitUntil(alertOwner(c.env, `New plan request: ${customer.name}, ${plan.name}`, [
        `${customer.name}, ${showPhone(customer.phone)}, wants the ${plan.name} plan.`,
        `First pickup ${longDate(sub.next_date)}, ${windowName(sub.pickup_window).toLowerCase()}, ${store.fullAddress(sub)}.`,
        ...(sub.notes ? [`Notes: ${sub.notes}`] : []),
      ], { path: "/dispatch/plans" }));
      c.executionCtx.waitUntil(tellPlan(c.env, sub.id, "requested"));
      return c.redirect(`/plan/${sub.token}`, 303);
    }
    const device = v.card === "new" ? undefined : getCookie(c, DEVICE);
    const t = await store.bookOneOff(c.env, s, booking, await store.cardOnDevice(c.env, device, booking.phone));
    if (stripeOn(c.env)) {
      setCookie(c, DEVICE, t.token, { httpOnly: true, sameSite: "Lax", secure: c.env.SITE_URL.startsWith("https://"), path: "/book", maxAge: 60 * 60 * 24 * 365 });
    }
    if (t.card_state === "needed") {
      return c.redirect(await store.cardPage(c.env, t).catch((e) => (console.error("card page", e), `/t/${t.token}`)), 303); // the ticket has a button to try again
    }
    c.executionCtx.waitUntil(store.announce(c.env, t));
    return c.redirect(`/t/${t.token}`, 303);
  } catch (e) {
    if (e instanceof Problem) return bookPage(c, v, { referral: e.message }, 400);
    throw e;
  }
});

// ---------- the customer's ticket ----------

async function ticketPage(c: C, message?: string) {
  const site = await siteInfo(c);
  let t = await store.ticketByToken(c.env.DB, c.req.param("token")!);
  if (!t) return c.html(doc(<Missing site={site} />), 404);
  try {
    if ((await store.checkCard(c.env, t)) || (await store.checkPayment(c.env, t))) t = (await store.ticketByToken(c.env.DB, t.token))!;
  } catch (e) {
    console.error("payment check", e);
  }
  const customer = (await store.customerById(c.env.DB, t.customer_id))!;
  return c.html(doc(<TicketPage site={site} t={t} customer={customer} cards={stripeOn(c.env)} message={message} />), message ? 400 : 200);
}

app.get("/t/:token", (c) => ticketPage(c));
app.post("/t/:token/:act{card|pay|cancel|skip}", async (c) => {
  const t = await store.ticketByToken(c.env.DB, c.req.param("token"));
  if (!t) return ticketPage(c);
  try {
    const act = c.req.param("act");
    if (act === "card" || act === "pay") {
      if (!(await c.env.LIMIT_BOOK.limit({ key: ip(c) })).success) throw new Problem("That's a lot of tries. Wait a minute, then try again.");
      return c.redirect(act === "card" ? await store.cardPage(c.env, t) : await store.paymentPage(c.env, t), 303);
    }
    if (act === "cancel") {
      if (t.subscription_id) throw new Problem("Weekly pickups are skipped or cancelled from your plan page.");
      await tellingDrivers(c.env, [t], () => store.moveTo(c.env, t, "cancelled", "customer"));
    } else {
      if (t.pickup_date <= today()) throw new Problem("It's too late to skip today's pickup online. Get in touch and we'll sort it out.");
      await tellingDrivers(c.env, [t], () => store.skipPickup(c.env, t, "customer"));
    }
    if (t.card_state === "needed") return c.redirect(`/t/${t.token}`, 303); // never finished, so nobody was told about it
    c.executionCtx.waitUntil(alertOwner(c.env, `${act === "cancel" ? "Cancelled" : "Skipped"}: ${t.name}, ${shortDate(t.pickup_date)}`, [
      `${t.name}, ${showPhone(t.phone)}, ${act === "cancel" ? "cancelled" : "skipped"} ticket ${ticketNo(t.id)} for ${longDate(t.pickup_date)}.`,
    ]));
    c.executionCtx.waitUntil(tellTicket(c.env, t.id, act === "cancel" ? "cancelled" : "skipped"));
    return c.redirect(`/t/${t.token}`, 303);
  } catch (e) {
    return ticketPage(c, friendly(e));
  }
});

async function planPage(c: C, message?: string) {
  const site = await siteInfo(c);
  let sub = await store.planByToken(c.env.DB, c.req.param("token")!);
  if (!sub) return c.html(doc(<Missing site={site} />), 404);
  try {
    if (await store.checkPlanPayment(c.env, sub)) sub = (await store.planByToken(c.env.DB, sub.token))!;
  } catch (e) {
    console.error("plan payment check", e);
  }
  const customer = (await store.customerById(c.env.DB, sub.customer_id))!;
  const { results } = await c.env.DB.prepare("SELECT * FROM orders WHERE subscription_id = ? ORDER BY pickup_date DESC LIMIT 12").bind(sub.id).all<Order>();
  return c.html(doc(<PlanPage site={site} sub={sub} customer={customer} orders={results} cards={stripeOn(c.env)} message={message} />), message ? 400 : 200);
}

/** A plan's pickups that a driver is already counting on. */
const planStops = (db: D1Database, id: number) => store.tickets(db, "WHERE o.subscription_id = ? AND o.status = 'confirmed' AND o.pickup_driver_id IS NOT NULL", id);

app.get("/plan/:token", (c) => planPage(c));
app.post("/plan/:token/:act{pay|cancel}", async (c) => {
  const sub = await store.planByToken(c.env.DB, c.req.param("token"));
  if (!sub) return planPage(c);
  try {
    if (c.req.param("act") === "pay") {
      if (text(await form(c), "agree") !== "yes") throw new Problem("Tick the box to agree to the weekly charge first.");
      return c.redirect(await store.planCheckoutPage(c.env, sub, (await store.customerById(c.env.DB, sub.customer_id))!), 303);
    }
    const before = sub.status;
    await tellingDrivers(c.env, await planStops(c.env.DB, sub.id), () => store.cancelPlan(c.env, sub, "customer"));
    if (before !== "cancelled" && before !== "ending") {
      const cust = (await store.customerById(c.env.DB, sub.customer_id))!;
      c.executionCtx.waitUntil(alertOwner(c.env, `Plan cancelled: ${cust.name}`, [`${cust.name}, ${showPhone(cust.phone)}, cancelled the ${sub.plan_name} plan.`], { path: "/dispatch/plans" }));
      c.executionCtx.waitUntil(tellPlan(c.env, sub.id, "cancelled"));
    }
    return c.redirect(`/plan/${sub.token}`, 303);
  } catch (e) {
    return planPage(c, friendly(e));
  }
});

function friendly(e: unknown): string {
  if (e instanceof Problem) return e.message;
  console.error(e);
  return "That didn't go through. Try again in a minute, and get in touch if it keeps happening.";
}

// ---------- stopping emails ----------

const emailFor = (c: C) =>
  c.env.DB.prepare("SELECT email FROM orders WHERE token = ?1 UNION SELECT email FROM subscriptions WHERE token = ?1").bind(c.req.param("token")!).first<{ email: string }>();

app.get("/email-off/:token", async (c) => {
  const site = await siteInfo(c);
  const who = await emailFor(c);
  if (!who?.email) return c.html(doc(<Missing site={site} />), 404);
  const off = await c.env.DB.prepare("SELECT 1 FROM email_off WHERE email = ?").bind(who.email).first();
  return c.html(doc(<EmailOff site={site} email={who.email} off={Boolean(off)} />));
});
app.post("/email-off/:token", async (c) => {
  const who = await emailFor(c);
  if (who?.email) {
    const on = text(await form(c), "emails") === "on";
    await c.env.DB.prepare(on ? "DELETE FROM email_off WHERE email = ?" : "INSERT OR IGNORE INTO email_off (email) VALUES (?)").bind(who.email).run();
  }
  return c.redirect(c.req.path, 303);
});

// ---------- dispatch: signing in ----------

app.get("/dispatch/login", async (c) => ((await currentStaff(c)) ? c.redirect("/dispatch") : c.html(doc(<ui.Login sent={c.req.query("sent") === "1"} />))));

app.post("/dispatch/login", async (c) => {
  const f = await form(c);
  const email = text(f, "email").toLowerCase();
  if (!(await c.env.LIMIT_LOGIN.limit({ key: ip(c) })).success) return c.html(doc(<ui.Login email={email} error="Too many tries. Wait a minute and try again." />), 429);
  const staff = await c.env.DB.prepare("SELECT * FROM staff WHERE email = ?").bind(email).first<Staff>();
  const password = f.get("password");
  // Check a hash either way, so timing doesn't reveal which emails exist.
  const ok = await checkPassword(typeof password === "string" ? password : "", staff?.password_hash ?? `${"00".repeat(16)}:${"00".repeat(32)}`);
  if (!staff?.password_hash || !ok) return c.html(doc(<ui.Login email={email} error="That email and password don't match. If you're new here, use the link below to set a password." />), 401);
  await signIn(c, staff.id);
  return c.redirect("/dispatch", 303);
});

app.post("/dispatch/reset", async (c) => {
  const email = text(await form(c), "email").toLowerCase();
  if (!(await c.env.LIMIT_LOGIN.limit({ key: ip(c) })).success) return c.html(doc(<ui.Login email={email} error="Too many tries. Wait a minute and try again." />), 429);
  const staff = await c.env.DB.prepare("SELECT * FROM staff WHERE email = ?").bind(email).first<Staff>();
  if (staff) {
    const url = await passwordLink(c.env, staff.id, 1);
    c.executionCtx.waitUntil(sendMail(c.env, {
      to: staff.email, subject: "Set your dispatch password",
      lines: ["Use this link to choose a password for the Laundry Dispatch board. It works once, for one hour.", "If you didn't ask for this, ignore it."],
      button: { label: "Choose a password", url },
    }));
  }
  return c.redirect("/dispatch/login?sent=1", 303);
});

app.get("/dispatch/password/:token", async (c) => {
  const staff = await staffForLink(c.env, c.req.param("token"));
  if (!staff) return c.html(doc(<ui.Login error="That link has expired or was already used. Ask for a new one below." />), 410);
  return c.html(doc(<ui.SetPassword staff={staff} action={c.req.path} />));
});

app.post("/dispatch/password/:token", async (c) => {
  const t = c.req.param("token");
  const staff = await staffForLink(c.env, t);
  if (!staff) return c.html(doc(<ui.Login error="That link has expired or was already used. Ask for a new one below." />), 410);
  const password = (await form(c)).get("password");
  if (typeof password !== "string" || password.length < 10) return c.html(doc(<ui.SetPassword staff={staff} action={c.req.path} error="Use at least 10 characters." />), 400);
  const used = await c.env.DB.prepare("DELETE FROM staff_links WHERE token_hash = ?").bind(await sha256(t)).run();
  if (!used.meta.changes) return c.redirect("/dispatch/login", 303);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE staff SET password_hash = ? WHERE id = ?").bind(await hashPassword(password), staff.id),
    c.env.DB.prepare("DELETE FROM sessions WHERE staff_id = ?").bind(staff.id),
    c.env.DB.prepare("DELETE FROM staff_links WHERE staff_id = ?").bind(staff.id),
  ]);
  await signIn(c, staff.id);
  return c.redirect("/dispatch", 303);
});

app.post("/dispatch/logout", async (c) => {
  await signOut(c);
  return c.redirect("/dispatch/login", 303);
});

// ---------- dispatch: everything below needs a sign-in ----------

const desk = new Hono<App>();
desk.use(async (c, next) => {
  const staff = await currentStaff(c);
  if (!staff) return c.req.path.endsWith("/pulse") ? c.text("") : c.redirect("/dispatch/login", 303);
  c.set("staff", staff);
  await next();
});

const flash = (c: C): ui.Flash => ({ ok: c.req.query("ok"), bad: c.req.query("bad") });
/** Does the work, then goes back to the page with a short message. */
async function act(c: C, back: string, job: () => Promise<string | void>) {
  const go = (k: string, m: string) => c.redirect(`${back}?${k}=${encodeURIComponent(m)}`, 303);
  try {
    const said = await job();
    return said ? go("ok", said) : c.redirect(back, 303);
  } catch (e) {
    return go("bad", friendly(e));
  }
}
const activeDrivers = async (db: D1Database) => (await db.prepare("SELECT * FROM drivers WHERE active = 1 ORDER BY name").all<Driver>()).results;

/** Every open stop a driver has been given, today or later. */
async function stopCounts(db: D1Database): Promise<Record<number, number>> {
  const { results } = await db
    .prepare(`SELECT d, COUNT(*) n FROM (
      SELECT pickup_driver_id d FROM orders WHERE status = 'confirmed' AND pickup_driver_id IS NOT NULL
      UNION ALL SELECT delivery_driver_id FROM orders WHERE status = 'ready' AND delivery_driver_id IS NOT NULL) GROUP BY d`)
    .all<{ d: number; n: number }>();
  return Object.fromEntries(results.map((r) => [r.d, r.n]));
}
const pulse = async (db: D1Database) =>
  (await db.prepare("SELECT (SELECT COALESCE(MAX(id), 0) FROM orders) || '.' || (SELECT COALESCE(MAX(id), 0) FROM subscriptions) || '.' || (SELECT COUNT(*) FROM events) p").first<{ p: string }>())!.p;

desk.get("/pulse", async (c) => c.text(await pulse(c.env.DB)));

desk.get("/", async (c) => {
  const db = c.env.DB;
  await store.fillPlans(c.env);
  const [list, drivers, stops, p, req] = await Promise.all([
    store.tickets(db, `WHERE o.status IN ('new','confirmed','picked_up','ready') OR (o.status = 'delivered' AND o.pay_status = 'unpaid' AND o.total_cents > 0)
      ORDER BY o.pickup_date, CASE o.pickup_window WHEN 'early' THEN 0 WHEN 'morning' THEN 1 WHEN 'either' THEN 1 WHEN 'afternoon' THEN 2 WHEN 'any' THEN 3 ELSE 4 END, o.zip, o.id`),
    activeDrivers(db), stopCounts(db), pulse(db),
    db.prepare("SELECT COUNT(*) n FROM subscriptions WHERE status = 'requested'").first<{ n: number }>(),
  ]);
  return c.html(doc(
    <ui.Board staff={c.get("staff")} flash={flash(c)} list={list} requests={req!.n} drivers={drivers} site={c.env.SITE_URL} cards={stripeOn(c.env)} stops={stops} pulse={p} hasOrders={!p.startsWith("0.")} />,
  ));
});

desk.post("/send", (c) => act(c, "/dispatch", async () => {
  const f = await form(c);
  const leg = text(f, "leg") === "delivery" ? "delivery" : "pickup";
  const driver = await c.env.DB.prepare("SELECT * FROM drivers WHERE id = ? AND active = 1").bind(Number(text(f, "driver"))).first<Driver>();
  if (!driver) throw new Problem("Pick a driver.");
  const date = text(f, "date");
  const open = leg === "pickup"
    ? await store.tickets(c.env.DB, "WHERE o.status = 'confirmed' AND o.pickup_driver_id IS NULL AND o.pickup_date = ? ORDER BY o.zip, o.id LIMIT 90", date)
    : await store.tickets(c.env.DB, "WHERE o.status = 'ready' AND o.delivery_driver_id IS NULL ORDER BY o.zip, o.id LIMIT 90");
  const { told } = await tellingDrivers(c.env, open, async () => {
    for (const t of open) {
      await c.env.DB.prepare(leg === "pickup"
        ? "UPDATE orders SET pickup_driver_id = ? WHERE id = ? AND status = 'confirmed' AND pickup_driver_id IS NULL"
        : "UPDATE orders SET delivery_driver_id = ? WHERE id = ? AND status = 'ready' AND delivery_driver_id IS NULL").bind(driver.id, t.id).run();
    }
  });
  return `${driver.name} has ${open.length} more stop${open.length === 1 ? "" : "s"}. ${told.length ? "We emailed them the route." : "Text them the route when you're ready."}`;
}));

/** Reads a weigh-in form: pounds, comforters, dollars to add or take off, and why. */
function typedWeight(t: store.Ticket, get: (k: string) => string): [number, number, number, string] {
  const lb = Number(get("lb"));
  if (!get("lb") || !Number.isFinite(lb)) throw new Problem("Enter the weight as a number, like 28.5.");
  const n = get("comforters") || String(t.comforters);
  if (!/^\d{1,2}$/.test(n)) throw new Problem("Enter how many comforters there are, or 0.");
  const adjust = get("adjust").replace(/[$\s]/g, "") || "0";
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(adjust)) throw new Problem("Write the adjustment as a dollar amount, like 5 or -5.");
  return [Math.round(lb * 10) / 10, Number(n), Math.round(Number(adjust) * 100), get("note")];
}
/** A card is only charged the exact amount that was on the button. */
function sameTotal(t: store.Ticket, w: store.Priced, shown: string) {
  if ((t.card_id || w.refund) && shown !== String(w.total)) throw new Problem("Check the total first, then charge it.");
}

desk.get("/orders/:id{[0-9]+}/check", async (c) => {
  try {
    const t = await store.ticketById(c.env.DB, Number(c.req.param("id")));
    if (!t) throw new Problem("That ticket doesn't exist.");
    const w = await store.priceWeight(c.env, t, ...typedWeight(t, (k) => (c.req.query(k) ?? "").trim().slice(0, 60)));
    return c.html(doc(<ui.CheckWeight t={t} w={w} back="/dispatch" action={`/dispatch/orders/${t.id}/weigh`} />));
  } catch (e) {
    return c.redirect(`/dispatch?bad=${encodeURIComponent(friendly(e))}`, 303);
  }
});

const names = (list: string[]) => list.join(" and ");
desk.post("/orders/:id{[0-9]+}/:act", (c) => act(c, "/dispatch", async () => {
  const t = await store.ticketById(c.env.DB, Number(c.req.param("id")));
  if (!t) throw new Problem("That ticket doesn't exist.");
  const { result, told } = await tellingDrivers(c.env, [t], () => orderAction(c, t));
  return [result, told.length ? `We emailed ${names(told)} about the route.` : ""].filter(Boolean).join(" ");
}));
async function orderAction(c: C, t: store.Ticket): Promise<string | void> {
  const who = c.get("staff").name;
  const f = await form(c);
  const name = `${t.name}, ticket ${ticketNo(t.id)}`;
  const told = async (news: TicketNews, otherwise: string) => ((await tellTicket(c.env, t.id, news)) ? " We emailed them." : otherwise);
  switch (c.req.param("act")) {
    case "confirmed": await store.moveTo(c.env, t, "confirmed", who); return `${name} is confirmed.${await told("confirmed", " Text them so they know.")}`;
    case "picked_up": await store.moveTo(c.env, t, "picked_up", who); return `${name} is picked up.`;
    case "ready": await store.moveTo(c.env, t, "ready", who); return `${name} is ready to deliver.${await told("ready", " Text them the total.")}`;
    case "delivered": await store.moveTo(c.env, t, "delivered", who); return `${name} is delivered.${await told("delivered", "")}`;
    case "cancelled": await store.moveTo(c.env, t, "cancelled", who); return `${name} is cancelled.${await told("cancelled", " Let them know.")}`;
    case "back": await store.stepBack(c.env, t, who); return `${name} moved back a step.`;
    case "skip": await store.skipPickup(c.env, t, who); return `${name} is skipped this week.${await told("skipped", " Let them know.")}`;
    case "weigh": {
      const w = await store.priceWeight(c.env, t, ...typedWeight(t, (k) => text(f, k, 60)));
      sameTotal(t, w, text(f, "cents"));
      return `${name}: ${await store.weighAndCharge(c.env, t, w, who)}`;
    }
    case "charge": {
      const result = await store.chargeSaved(c.env, t.id, who);
      if (result === "none") throw new Problem("There is nothing to charge on this ticket.");
      return `${name}: ${result === "paid" ? `card charged ${money(t.total_cents!)}.` : result === "declined" ? "the card was declined again." : "the charge is still going through."}`;
    }
    case "nocard": await store.withoutCard(c.env, t, who); return `${name} is accepted without a card. Confirm the pickup when you're ready.`;
    case "paid": {
      const method = text(f, "method", 20);
      if (!["cash", "Zelle", "other"].includes(method)) throw new Problem("Pick how they paid.");
      await store.paidByHand(c.env, t, method, who);
      return `${name} is paid.`;
    }
    case "driver": {
      const id = Number(text(f, "driver")) || null;
      const col = text(f, "leg") === "delivery" ? "delivery_driver_id" : "pickup_driver_id";
      if (id && !(await c.env.DB.prepare("SELECT 1 FROM drivers WHERE id = ? AND active = 1").bind(id).first())) throw new Problem("That driver was removed.");
      await c.env.DB.prepare(`UPDATE orders SET ${col} = ? WHERE id = ?`).bind(id, t.id).run();
      return;
    }
    case "move": {
      const date = text(f, "date");
      const asked = text(f, "window");
      if (!isDate(date) || date < today()) throw new Problem("Pick today or a later day.");
      if (!(asked in WINDOWS)) throw new Problem("Pick a time.");
      const win = bestTime(await getSettings(c.env.DB), date, asked);
      if (t.status !== "new" && t.status !== "confirmed") throw new Problem("This ticket is already picked up.");
      try {
        await c.env.DB.batch([
          c.env.DB.prepare("UPDATE orders SET pickup_date = ?, pickup_window = ? WHERE id = ?").bind(date, win, t.id),
          c.env.DB.prepare("INSERT INTO events (order_id, who, what) VALUES (?, ?, ?)").bind(t.id, who, `Moved to ${shortDate(date)}`),
        ]);
      } catch (e) {
        if (String(e).includes("UNIQUE")) throw new Problem("This customer's plan already has a pickup that day.");
        throw e;
      }
      if (t.status === "new") return `${name} moved to ${shortDate(date)}. They'll hear about it when you confirm.`;
      return `${name} moved to ${shortDate(date)}.${await told("moved", " Let them know.")}`;
    }
    default: throw new Problem("Unknown action.");
  }
}

desk.get("/plans", async (c) => {
  const { results } = await c.env.DB
    .prepare("SELECT s.*, c.name, c.phone FROM subscriptions s JOIN customers c ON c.id = s.customer_id WHERE s.status != 'cancelled' ORDER BY s.payment_problem DESC, s.next_date")
    .all<Subscription & { name: string; phone: string }>();
  return c.html(doc(<ui.Plans staff={c.get("staff")} flash={flash(c)} list={results} site={c.env.SITE_URL} cards={stripeOn(c.env)} />));
});
desk.post("/plans/:id{[0-9]+}/:act{approve|start|cancel}", (c) => act(c, "/dispatch/plans", async () => {
  const s = await c.env.DB.prepare("SELECT s.*, c.name FROM subscriptions s JOIN customers c ON c.id = s.customer_id WHERE s.id = ?").bind(Number(c.req.param("id"))).first<Subscription & { name: string }>();
  if (!s) throw new Problem("That plan doesn't exist.");
  switch (c.req.param("act")) {
    case "approve":
      await store.approvePlan(c.env, s);
      return `${s.name} is approved. ${(await tellPlan(c.env, s.id, "approved")) ? "We emailed them the payment link." : "Text them the payment link."}`;
    case "start":
      if (s.stripe_session_id) throw new Problem("This customer already opened the card payment page. Wait for them to pay, or cancel the plan and start over.");
      await store.startPlan(c.env, s);
      return `${s.name}'s plan is on. The first pickup is on the board.`;
    default: {
      const { result: ends, told: drivers } = await tellingDrivers(c.env, await planStops(c.env.DB, s.id), () => store.cancelPlan(c.env, s, c.get("staff").name));
      const told = (await tellPlan(c.env, s.id, "cancelled")) ? " We emailed them." : " Let them know.";
      return (ends ? `${s.name}'s plan ends ${shortDate(ends)}.` : `${s.name}'s plan is cancelled.`) + told + (drivers.length ? ` We emailed ${names(drivers)} about the route.` : "");
    }
  }
}));

desk.get("/drivers", async (c) => c.html(doc(<ui.Drivers staff={c.get("staff")} flash={flash(c)} drivers={await activeDrivers(c.env.DB)} stops={await stopCounts(c.env.DB)} site={c.env.SITE_URL} />)));
desk.post("/drivers", (c) => act(c, "/dispatch/drivers", async () => {
  const d = typedDriver(await form(c));
  const row = await c.env.DB.prepare("INSERT INTO drivers (name, phone, email, can_approve, token) VALUES (?, ?, ?, ?, ?) RETURNING id").bind(d.name, d.phone, d.email, d.can_approve, token()).first<{ id: number }>();
  return `${d.name} is added. ${(await welcomeDriver(c.env, row!.id)) ? "We emailed them their route link." : "Text them their route link."}`;
}));
function typedDriver(f: FormData) {
  const name = text(f, "name", 60);
  const phone = cleanPhone(text(f, "phone"));
  const email = text(f, "email", 120).toLowerCase();
  if (!name || !phone) throw new Problem("Enter the driver's name and a 10-digit mobile number.");
  if (email && !EMAIL.test(email)) throw new Problem("Check the driver's email address, or leave it blank.");
  return { name, phone, email, can_approve: text(f, "can_approve") === "yes" ? 1 : 0 };
}
desk.post("/drivers/:id{[0-9]+}/:act{save|newlink|remove}", (c) => act(c, "/dispatch/drivers", async () => {
  const id = Number(c.req.param("id"));
  if (c.req.param("act") === "save") {
    const d = typedDriver(await form(c));
    const old = await c.env.DB.prepare("SELECT * FROM drivers WHERE id = ? AND active = 1").bind(id).first<Driver>();
    if (!old) throw new Problem("That driver was removed.");
    await c.env.DB.prepare("UPDATE drivers SET name = ?, phone = ?, email = ?, can_approve = ? WHERE id = ?").bind(d.name, d.phone, d.email, d.can_approve, id).run();
    return `${d.name} is saved.${d.email && d.email !== old.email && (await welcomeDriver(c.env, id)) ? " We emailed them their route link." : ""}`;
  }
  if (c.req.param("act") === "newlink") {
    await c.env.DB.prepare("UPDATE drivers SET token = ? WHERE id = ?").bind(token(), id).run();
    return (await welcomeDriver(c.env, id)) ? "New link made. We emailed it to them." : "New link made. Text it to them.";
  }
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE drivers SET active = 0, token = ? WHERE id = ?").bind(token(), id),
    c.env.DB.prepare("UPDATE orders SET pickup_driver_id = NULL WHERE pickup_driver_id = ? AND status IN ('new','confirmed')").bind(id),
    c.env.DB.prepare("UPDATE orders SET delivery_driver_id = NULL WHERE delivery_driver_id = ? AND status IN ('picked_up','ready')").bind(id),
  ]);
  return "Driver removed.";
}));

desk.get("/history", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 60);
  const digits = q.replace(/\D/g, "");
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const list = q
    ? await store.tickets(c.env.DB, "WHERE c.name LIKE ? OR (? != '' AND c.phone LIKE ?) OR o.id = ? ORDER BY o.id DESC LIMIT 100", like, digits, `%${digits}%`, Number(digits) - 1000 || -1)
    : await store.tickets(c.env.DB, "WHERE o.status IN ('delivered','cancelled','skipped') ORDER BY o.pickup_date DESC, o.id DESC LIMIT 100");
  const month = await c.env.DB
    .prepare(`SELECT COUNT(*) orders, COALESCE(SUM(o.total_cents + CASE WHEN s.stripe_subscription_id IS NOT NULL THEN s.price_cents ELSE 0 END), 0) cents
      FROM orders o LEFT JOIN subscriptions s ON s.id = o.subscription_id WHERE o.status = 'delivered' AND o.delivered_at > datetime('now','-30 days')`)
    .first<{ orders: number; cents: number }>();
  return c.html(doc(<ui.History staff={c.get("staff")} flash={flash(c)} list={list} q={q} month={month!} />));
});

const people = async (db: D1Database) => (await db.prepare("SELECT * FROM staff ORDER BY name").all<Staff>()).results;
desk.get("/settings", async (c) => c.html(doc(<ui.SettingsPage ownerEmail={c.env.ALERT_EMAIL} staff={c.get("staff")} flash={flash(c)} s={await getSettings(c.env.DB)} people={await people(c.env.DB)} cards={stripeOn(c.env)} />)));

desk.post("/settings", (c) => act(c, "/dispatch/settings", async () => {
  const f = await form(c);
  const old = await getSettings(c.env.DB);
  const cents = (k: string, label: string) => {
    const v = text(f, k).replace(/[$,\s]/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) > 5000) throw new Problem(`Check the amount for ${label}.`);
    return Math.round(Number(v) * 100);
  };
  const whole = (k: string, label: string, max: number, min = 0) => {
    const v = text(f, k);
    if (!/^\d+$/.test(v) || Number(v) > max || Number(v) < min) throw new Problem(`${label} should be a number from ${min} to ${max}.`);
    return Number(v);
  };
  const closed = text(f, "closed_dates", 2000).split(/[\s,]+/).filter(Boolean);
  const wrong = closed.find((d) => !isDate(d));
  if (wrong) throw new Problem(`"${wrong}" isn't a date. Write days off like ${today()}.`);
  const rawPhone = text(f, "phone");
  const phone = rawPhone ? cleanPhone(rawPhone) : "";
  if (phone === null) throw new Problem("Enter a 10-digit business phone, or leave it blank.");
  const alerts = [...new Set(text(f, "alert_emails", 1000).toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  const badEmail = alerts.find((e) => !EMAIL.test(e));
  if (badEmail) throw new Problem(`"${badEmail}" isn't an email address.`);
  if (alerts.length > 10) throw new Problem("Alerts can go to 10 people at most.");
  const rate = cents("rate", "the price per pound");
  if (!rate) throw new Problem("The price per pound can't be zero.");
  await saveSettings(c.env.DB, {
    rate_cents: rate,
    min_cents: cents("min", "the minimum order"),
    fee_cents: cents("fee", "the pickup and delivery fee"),
    comforter_cents: cents("comforter", "comforters"),
    referral_cents: cents("referral", "the referral credit"),
    free_first_fee_spots: whole("free_spots", "New customers with first fee waived", 1000),
    plans: old.plans.map((p) => ({
      id: p.id,
      name: text(f, `plan_name_${p.id}`, 20) || p.name,
      price_cents: Math.max(100, cents(`plan_price_${p.id}`, `the ${p.name} plan`)),
      included_lb: whole(`plan_lb_${p.id}`, `Pounds in the ${p.name} plan`, 300, 1),
    })),
    route_days: Object.fromEntries(CITY_IDS.map((id) => [id, f.getAll(`days_${id}`).map(Number).filter((d) => d >= 0 && d <= 6)])) as Settings["route_days"],
    work_days: f.getAll("work_days").map(Number).filter((d) => d >= 0 && d <= 6),
    pickups_per_day: whole("pickups_per_day", "Most pickups in one day", 100, 1),
    closed_dates: [...new Set(closed)].sort(),
    taking_bookings: text(f, "taking_bookings") === "yes",
    phone,
    alert_emails: alerts,
  });
  return "Saved. The website is updated.";
}));

desk.post("/people", async (c) => {
  const f = await form(c);
  const name = text(f, "name", 60);
  const email = text(f, "email", 120).toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.redirect(`/dispatch/settings?bad=${encodeURIComponent("Enter a name and a working email.")}`, 303);
  const added = await c.env.DB.prepare("INSERT INTO staff (email, name) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET name = excluded.name RETURNING *").bind(email, name).first<Staff>();
  const url = await passwordLink(c.env, added!.id, 72);
  return c.html(doc(<ui.SettingsPage ownerEmail={c.env.ALERT_EMAIL} staff={c.get("staff")} flash={{}} s={await getSettings(c.env.DB)} people={await people(c.env.DB)} cards={stripeOn(c.env)} invite={{ name, url }} />));
});
desk.post("/people/:id{[0-9]+}/remove", (c) => act(c, "/dispatch/settings", async () => {
  const id = Number(c.req.param("id"));
  if (id === c.get("staff").id) throw new Problem("You can't remove yourself.");
  await c.env.DB.batch(["sessions", "staff_links"].map((t) => c.env.DB.prepare(`DELETE FROM ${t} WHERE staff_id = ?`).bind(id)).concat(c.env.DB.prepare("DELETE FROM staff WHERE id = ?").bind(id)));
  return "Removed.";
}));

app.route("/dispatch", desk);

// ---------- the driver's route sheet ----------

const driverFor = (c: C) => c.env.DB.prepare("SELECT * FROM drivers WHERE token = ? AND active = 1").bind(c.req.param("token")!).first<Driver>();

app.get("/run/:token", async (c) => {
  const driver = await driverFor(c);
  const site = await siteInfo(c);
  if (!driver) return c.html(doc(<Missing site={site} title="This route link has stopped working" text="Ask dispatch to text you a new one." />), 404);
  const now = today();
  const [pickups, deliveries, toWeigh, fresh] = await Promise.all([
    store.tickets(c.env.DB, "WHERE o.status = 'confirmed' AND o.pickup_driver_id = ? ORDER BY o.pickup_date, o.zip, o.id", driver.id),
    store.tickets(c.env.DB, "WHERE o.status = 'ready' AND o.delivery_driver_id = ? ORDER BY o.zip, o.id", driver.id),
    store.tickets(c.env.DB, "WHERE o.status = 'picked_up' AND o.pickup_driver_id = ? AND o.weight_lb IS NULL ORDER BY o.picked_up_at", driver.id),
    driver.can_approve ? store.tickets(c.env.DB, "WHERE o.status = 'new' AND o.card_state != 'needed' ORDER BY o.pickup_date, o.id") : [],
  ]);
  const rank = (t: { leg?: string; pickup_window: string }) => (t.leg === "delivery" ? 1 : windowRank(t.pickup_window));
  const stops = [
    ...deliveries.map((t) => ({ ...t, leg: "delivery" as const })),
    ...pickups.filter((t) => t.pickup_date <= now).map((t) => ({ ...t, leg: "pickup" as const })),
  ].sort((a, b) => rank(a) - rank(b) || a.zip.localeCompare(b.zip));
  const later = pickups.filter((t) => t.pickup_date > now).sort((a, b) => a.pickup_date.localeCompare(b.pickup_date) || rank(a) - rank(b));
  return c.html(doc(<ui.RunSheet driver={driver} stops={stops} toWeigh={toWeigh} fresh={fresh} later={later} flash={flash(c)} dispatchPhone={site.settings.phone} />));
});

/** The driver's own ticket to weigh. Anything far over what the customer expected goes to dispatch, in case it's a typo. */
async function driverWeight(c: C, driver: Driver, get: (k: string) => string) {
  const t = await store.ticketById(c.env.DB, Number(c.req.param("id")));
  if (!t || t.pickup_driver_id !== driver.id || t.status !== "picked_up") throw new Problem("That bag isn't yours to weigh. Check with dispatch.");
  if (t.weight_lb !== null) throw new Problem(`Ticket ${ticketNo(t.id)} is already weighed. Dispatch can correct it.`);
  const [lb, n] = typedWeight(t, (k) => (k === "lb" || k === "comforters" ? get(k) : ""));
  const w = await store.priceWeight(c.env, t, lb, n, 0, "");
  if (store.tooHeavy(t, lb, n)) {
    c.executionCtx.waitUntil(alertOwner(c.env, `Check a weight: ticket ${ticketNo(t.id)}`, [
      `${driver.name} entered ${load(lb, n)} for ${t.name}, far more than expected. Nothing was saved or charged.`,
      "If it's right, enter it on the board yourself.",
    ]));
    throw new Problem(`${load(lb, n)} is far more than ${t.name} expected, so nothing was charged. Check the scale and the count. If it's right, dispatch has to enter it. We've let them know.`);
  }
  return { t, w };
}

app.get("/run/:token/:id{[0-9]+}/check", async (c) => {
  const driver = await driverFor(c);
  if (!driver) return c.redirect(`/run/${c.req.param("token")}`, 303);
  try {
    const { t, w } = await driverWeight(c, driver, (k) => (c.req.query(k) ?? "").trim().slice(0, 10));
    return c.html(doc(<ui.CheckWeight t={t} w={w} back={`/run/${driver.token}`} action={`/run/${driver.token}/${t.id}/weigh`} />));
  } catch (e) {
    return c.redirect(`/run/${driver.token}?bad=${encodeURIComponent(friendly(e))}`, 303);
  }
});
app.post("/run/:token/:id{[0-9]+}/weigh", async (c) => {
  const driver = await driverFor(c);
  if (!driver) return c.redirect(`/run/${c.req.param("token")}`, 303);
  return act(c, `/run/${driver.token}`, async () => {
    const f = await form(c);
    const { t, w } = await driverWeight(c, driver, (k) => text(f, k, 10));
    sameTotal(t, w, text(f, "cents"));
    return `${t.name}: ${await store.weighAndCharge(c.env, t, w, `driver ${driver.name}`)}`;
  });
});

app.post("/run/:token/:id{[0-9]+}/approve", async (c) => {
  const driver = await driverFor(c);
  if (!driver) return c.redirect(`/run/${c.req.param("token")}`, 303);
  return act(c, `/run/${driver.token}`, async () => {
    const t = await store.ticketById(c.env.DB, Number(c.req.param("id")));
    if (!t) throw new Problem("That ticket doesn't exist.");
    const other = t.pickup_driver_id !== null && t.pickup_driver_id !== driver.id;
    const job = () => store.approveAsDriver(c.env, t, driver);
    await (other ? tellingDrivers(c.env, [t], job) : job());
    const mine = (await store.ticketById(c.env.DB, t.id))!.pickup_driver_id === driver.id;
    const told = t.status === "confirmed" || (await tellTicket(c.env, t.id, "confirmed"));
    return `${t.name} is approved${mine ? " and on your route" : ", and another driver has the pickup"}.${t.status === "confirmed" ? "" : told ? " We emailed them." : ` Text them at ${showPhone(t.phone)} so they know.`}`;
  });
});

app.post("/run/:token/:id{[0-9]+}/:act{picked_up|delivered}", async (c) => {
  const driver = await driverFor(c);
  if (!driver) return c.redirect(`/run/${c.req.param("token")}`, 303);
  return act(c, `/run/${driver.token}`, async () => {
    const t = await store.ticketById(c.env.DB, Number(c.req.param("id")));
    const status = c.req.param("act") as "picked_up" | "delivered";
    const mine = status === "picked_up" ? t?.pickup_driver_id : t?.delivery_driver_id;
    if (!t || mine !== driver.id) throw new Problem("That stop was given to someone else. Check with dispatch.");
    await store.moveTo(c.env, t, status, `driver ${driver.name}`);
    if (status === "delivered") c.executionCtx.waitUntil(tellTicket(c.env, t.id, "delivered"));
    if (status === "picked_up") {
      const bags = Math.min(50, Math.max(1, Math.round(Number(text(await form(c), "bags"))) || 1));
      await c.env.DB.prepare("UPDATE orders SET bags = ? WHERE id = ?").bind(bags, t.id).run();
    }
    return status === "picked_up" ? `Got it. ${t.name} is picked up.` : `Got it. ${t.name} is delivered.`;
  });
});

app.notFound(async (c) => c.html(doc(<Missing site={await siteInfo(c)} />), 404));
app.onError(async (e, c) => {
  if (e instanceof HTTPException) return e.getResponse();
  console.error(e);
  return c.html(doc(<Missing site={{ url: c.env.SITE_URL, email: c.env.CONTACT_EMAIL, settings: await getSettings(c.env.DB).catch(() => ({ phone: "" }) as Settings) }} title="Something went wrong on our side" text="Try again in a minute. If it keeps happening, get in touch and we'll take your booking directly." />), 500);
});

export default {
  fetch: app.fetch,
  async scheduled(event, env, ctx) {
    ctx.waitUntil(store.housekeeping(env, new Date(event.scheduledTime).getUTCMinutes() < 10));
  },
} satisfies ExportedHandler<Env>;
