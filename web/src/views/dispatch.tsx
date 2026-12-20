import type { Child } from "hono/jsx";
import { comforters, load, money, pounds, price } from "../../public/js/pricing.js";
import { CITIES, CITY_IDS, WINDOWS, detergentName, windowName } from "../lib/area.ts";
import type { Staff } from "../env.ts";
import { DAY_NAMES, addDays, relativeDay, shortDate, today } from "../lib/dates.ts";
import { showPhone } from "../lib/ids.ts";
import type { Settings } from "../lib/settings.ts";
import { bill, cityName, fullAddress, ticketNo, tooHeavy, type Priced, type Customer, type Driver, type Subscription, type Ticket as T } from "../lib/store.ts";
import { customerText, driverText, planText, smsLink } from "../lib/texts.ts";
import { ToolPage } from "./layout.tsx";
import { Lines, Notice } from "./ticket-parts.tsx";

const mapLink = (a: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}`;

// ---------- sign in ----------

const Door = ({ title, children }: { title: string; children?: Child }) => (
  <ToolPage title={`${title} | Laundry Dispatch`}>
    <main class="door">
      <img src="/logo.svg" width="225" height="60" alt="Laundry Dispatch" />
      <h1>{title}</h1>
      {children}
    </main>
  </ToolPage>
);

export const Login = ({ email = "", error, sent }: { email?: string; error?: string; sent?: boolean }) => (
  <Door title="Dispatch sign in">
    {error && <Notice kind="bad">{error}</Notice>}
    {sent && <Notice kind="good">If that email can open the board, a link to set your password is on its way. It works for one hour.</Notice>}
    <form method="post" action="/dispatch/login" class="stack">
      <label class="field">Email<input name="email" type="email" autocomplete="username" value={email} required /></label>
      <label class="field">Password<input name="password" type="password" autocomplete="current-password" required /></label>
      <button class="btn btn-wide">Sign in</button>
    </form>
    <details class="door-more">
      <summary>First time here, or forgot your password?</summary>
      <form method="post" action="/dispatch/reset" class="stack">
        <label class="field">Email<input name="email" type="email" autocomplete="username" value={email} required /></label>
        <button class="btn btn-line btn-wide">Email me a link</button>
      </form>
    </details>
  </Door>
);

export const SetPassword = ({ staff, action, error }: { staff: Staff; action: string; error?: string }) => (
  <Door title="Choose a password">
    <p>For {staff.email}. At least 10 characters.</p>
    {error && <Notice kind="bad">{error}</Notice>}
    <form method="post" action={action} class="stack">
      <input type="hidden" name="email" autocomplete="username" value={staff.email} />
      <label class="field">New password<input name="password" type="password" autocomplete="new-password" minlength={10} maxlength={200} required /></label>
      <button class="btn btn-wide">Save and open the board</button>
    </form>
  </Door>
);

// ---------- shell ----------

type Tab = "board" | "plans" | "drivers" | "history" | "settings";
const TABS: [Tab, string, string][] = [
  ["board", "/dispatch", "Board"], ["plans", "/dispatch/plans", "Plans"], ["drivers", "/dispatch/drivers", "Drivers"],
  ["history", "/dispatch/history", "History"], ["settings", "/dispatch/settings", "Settings"],
];

export interface Flash { ok?: string; bad?: string }

const Shell = (p: { tab: Tab; staff: Staff; flash: Flash; badge?: number; children?: Child; pulse?: string }) => (
  <ToolPage title={`${p.badge ? `(${p.badge}) ` : ""}${TABS.find((t) => t[0] === p.tab)![2]} | Dispatch`} script="/js/board.js">
    <header class="bar" data-pulse={p.pulse}>
      <a href="/dispatch" class="bar-logo"><img src="/logo-white.svg" width="150" height="40" alt="Laundry Dispatch" /></a>
      <nav aria-label="Dispatch">
        {TABS.map(([id, href, label]) => <a href={href} aria-current={p.tab === id ? "page" : undefined}>{label}</a>)}
      </nav>
      <form method="post" action="/dispatch/logout"><button class="bar-out">Sign out</button></form>
    </header>
    <main class="bench">
      <a class="fresh" id="fresh" href="/dispatch" hidden>Something new came in. Tap to refresh.</a>
      {p.flash.ok && <Notice kind="good">{p.flash.ok}</Notice>}
      {p.flash.bad && <Notice kind="bad">{p.flash.bad}</Notice>}
      {p.children}
    </main>
  </ToolPage>
);

// ---------- a ticket on the board ----------

const Act = (p: { t: T; to: string; children?: Child; class?: string; ask?: string }) => (
  <form method="post" action={`/dispatch/orders/${p.t.id}/${p.to}`} data-ask={p.ask}><button class={p.class ?? "btn btn-s"}>{p.children}</button></form>
);

const DriverPick = ({ t, leg, drivers }: { t: T; leg: "pickup" | "delivery"; drivers: Driver[] }) => {
  const now = leg === "pickup" ? t.pickup_driver_id : t.delivery_driver_id;
  if (!drivers.length) return null;
  return (
    <form method="post" action={`/dispatch/orders/${t.id}/driver`} class="pick" data-auto>
      <input type="hidden" name="leg" value={leg} />
      <label>
        <span class="sr">Driver</span>
        <select name="driver">
          <option value="">No driver yet</option>
          {drivers.map((d) => <option value={String(d.id)} selected={d.id === now}>{d.name}</option>)}
        </select>
      </label>
      <noscript><button>Save</button></noscript>
    </form>
  );
};

const Card = ({ t, drivers, site, cards }: { t: T; drivers: Driver[]; site: string; cards: boolean }) => {
  const text = customerText(t, site, cards);
  const weighed = t.weight_lb !== null && t.total_cents !== null;
  const unpaid = weighed && t.pay_status === "unpaid" && t.total_cents! > 0;
  const b = weighed ? bill(t, t.weight_lb!, t.plan_name ?? undefined) : null;
  const onStripePlan = Boolean(t.stripe_subscription_id);
  const needsCard = t.card_state === "needed";
  const cardPaid = t.pay_status === "paid" && t.pay_method === "card" && Boolean(t.stripe_payment_id);
  const check = Boolean(t.card_id) || cardPaid; // show the total before any money moves
  return (
    <article class="ticket card" id={`t${t.id}`}>
      <div class="ticket-head">
        <span class="ticket-title">{t.name}</span>
        <span class="serial">No. {ticketNo(t.id)}</span>
      </div>
      <p class="card-addr"><a href={mapLink(fullAddress(t))} target="_blank" rel="noopener">{t.address}{t.unit && ` ${t.unit}`}, {cityName(t.city)}</a></p>
      <p class="card-meta">
        <span>{relativeDay(t.pickup_date)}, {windowName(t.pickup_window).toLowerCase()}</span>
        <span>{t.plan_name ? `${t.plan_name} plan, up to ${pounds(t.included_lb)}` : `One-off${t.est_lb ? `, about ${pounds(t.est_lb)}` : ""}`}</span>
        <span>{detergentName(t.detergent)}</span>
        {!weighed && t.comforters ? <span>{comforters(t.comforters)}</span> : null}
        {t.bags ? <span>{t.bags} bag{t.bags === 1 ? "" : "s"}</span> : null}
        {t.fee_waived ? <span>First fee waived</span> : null}
        {t.referral_cents ? <span>Referral</span> : null}
        {needsCard ? <span class="owes-t">No card yet</span> : t.card_label ? <span>{t.card_label}</span> : null}
      </p>
      {t.notes && <p class="card-notes">{t.notes}</p>}

      {(t.status === "confirmed" || t.status === "new") && <DriverPick t={t} leg="pickup" drivers={drivers} />}
      {t.status === "ready" && <DriverPick t={t} leg="delivery" drivers={drivers} />}

      {b && (
        <p class={`card-total ${unpaid ? "owes" : ""}`}>
          <span>{load(t.weight_lb!, t.comforters)}</span>
          <strong>{t.pay_method === "plan" ? (t.total_cents ? `${money(t.total_cents)} on next bill` : "In plan") : money(t.total_cents!)}</strong>
          <span>{unpaid ? (t.charging ? "Charging their card" : t.card_state === "failed" ? "Card declined" : "Not paid") : t.pay_method === "plan" ? "" : t.total_cents ? `Paid, ${t.pay_method}` : "Nothing due"}{t.refunded_cents ? `, ${money(t.refunded_cents)} refunded` : ""}</span>
        </p>
      )}

      {(t.status === "picked_up" || (t.status === "ready" && (t.pay_status === "unpaid" || cardPaid))) && !t.charging && (
        <details class="weigh-box" open={t.status === "picked_up" && !weighed}>
          <summary>{cardPaid ? "Correct the weight and refund" : weighed ? "Change the weight" : "Enter the weight"}</summary>
          <form method={check ? "get" : "post"} action={`/dispatch/orders/${t.id}/${check ? "check" : "weigh"}`} class="weigh-form">
            <label>Pounds <small>Not comforters</small><input name="lb" inputmode="decimal" autocomplete="off" value={t.weight_lb === null ? "" : String(t.weight_lb)} required /></label>
            <label>Comforters <small>{price(t.comforter_cents)} each</small><input name="comforters" inputmode="numeric" autocomplete="off" value={String(t.comforters)} required /></label>
            {!onStripePlan && (
              <>
                <label>Add or take off $ <small>Optional, like -5</small><input name="adjust" inputmode="text" autocomplete="off" value={t.adjust_cents ? String(t.adjust_cents / 100) : ""} /></label>
                <label>Reason <small>The customer sees this</small><input name="note" maxlength={60} autocomplete="off" value={t.adjust_note} /></label>
              </>
            )}
            <button class="btn btn-s">{check ? "Check the total" : "Save total"}</button>
          </form>
        </details>
      )}

      <div class="card-next">
        {t.status === "new" && !needsCard && <Act t={t} to="confirmed">Confirm pickup</Act>}
        {needsCard && <a class="btn btn-s" href={smsLink(t.phone, text.body)}>{text.label}</a>}
        {unpaid && t.card_state === "failed" && !t.charging && <Act t={t} to="charge" class="btn btn-s btn-line" ask={`Charge ${money(t.total_cents!)} to ${t.card_label} again?`}>Try the card again</Act>}
        {t.status === "confirmed" && <Act t={t} to="picked_up">Picked up</Act>}
        {t.status === "picked_up" && weighed && <Act t={t} to="ready">Washed and folded</Act>}
        {t.status === "ready" && <Act t={t} to="delivered">Delivered</Act>}
        {t.status !== "new" && t.status !== "cancelled" && t.status !== "skipped" && <a class="btn btn-s btn-line" href={smsLink(t.phone, text.body)}>{text.label}</a>}
        <a class="call" href={`tel:+1${t.phone}`}>{showPhone(t.phone)}</a>
      </div>
      {unpaid && !t.charging && t.card_state !== "saved" && (
        <form method="post" action={`/dispatch/orders/${t.id}/paid`} class="paid-row">
          <span>Got paid by</span>
          {["cash", "Zelle", "other"].map((m) => <button name="method" value={m} class="mini">{m[0]!.toUpperCase() + m.slice(1)}</button>)}
        </form>
      )}

      <details class="card-more">
        <summary>More</summary>
        {b && <Lines lines={b.lines} total={b.total} />}
        {(t.status === "new" || t.status === "confirmed") && (
          <form method="post" action={`/dispatch/orders/${t.id}/move`} class="move">
            <label>Day<input type="date" name="date" value={t.pickup_date} min={today()} required /></label>
            <label>Time<select name="window">{Object.entries(WINDOWS).map(([id, n]) => <option value={id} selected={id === t.pickup_window}>{n}</option>)}</select></label>
            <button class="mini">Move</button>
          </form>
        )}
        <div class="more-row">
          <a class="mini" href={`/t/${t.token}`} target="_blank">Customer's page</a>
          {t.status !== "new" && t.status !== "skipped" && <Act t={t} to="back" class="mini">Undo last step</Act>}
          {(t.status === "new" || t.status === "confirmed") && t.subscription_id && <Act t={t} to="skip" class="mini" ask={`Skip ${t.name}'s pickup on ${shortDate(t.pickup_date)}?${onStripePlan ? " The week comes off their next bill." : ""}`}>Skip this week</Act>}
          {needsCard && <Act t={t} to="nocard" class="mini">Accept without a card</Act>}
          {(t.status === "new" || t.status === "confirmed") && !t.subscription_id && <Act t={t} to="cancelled" class="mini mini-bad" ask={`Cancel ticket ${ticketNo(t.id)} for ${t.name}?`}>Cancel pickup</Act>}
        </div>
      </details>
    </article>
  );
};

// ---------- the board ----------

/** Give a whole day to one driver, then text them the route. */
const SendOut = (p: { leg: "pickup" | "delivery"; list: T[]; drivers: Driver[]; date?: string; site: string; stops: Record<number, number> }) => {
  const key = p.leg === "pickup" ? "pickup_driver_id" : "delivery_driver_id";
  const open = p.list.filter((t) => !t[key]);
  const on = p.drivers.filter((d) => p.list.some((t) => t[key] === d.id));
  if (!p.drivers.length) return <p class="send-out"><a href="/dispatch/drivers">Add a driver</a> to send someone out.</p>;
  return (
    <div class="send-out">
      {open.length > 0 && (
        <form method="post" action="/dispatch/send">
          <input type="hidden" name="leg" value={p.leg} />
          {p.date && <input type="hidden" name="date" value={p.date} />}
          <label><span class="sr">Driver</span><select name="driver" required>{p.drivers.map((d) => <option value={String(d.id)}>{d.name}</option>)}</select></label>
          <button class="mini mini-go">Give {open.length === 1 ? "this stop" : `all ${open.length} stops`}</button>
        </form>
      )}
      {on.map((d) => <a class="mini mini-go" href={smsLink(d.phone, driverText(d, p.site, p.stops[d.id] ?? 1))}>Text {d.name} the route</a>)}
    </div>
  );
};

const Column = (p: { id: string; title: string; n: number; empty: string; children?: Child }) => (
  <section class="col" id={p.id} aria-labelledby={`${p.id}-h`}>
    <h2 id={`${p.id}-h`}>{p.title} <span class="count">{p.n}</span></h2>
    {p.n === 0 ? <p class="empty">{p.empty}</p> : p.children}
  </section>
);

export const Board = (p: { staff: Staff; flash: Flash; list: T[]; requests: number; drivers: Driver[]; site: string; cards: boolean; stops: Record<number, number>; pulse: string; hasOrders: boolean }) => {
  const by = (s: T["status"]) => p.list.filter((t) => t.status === s);
  const fresh = by("new").sort((a, b) => Number(a.card_state === "needed") - Number(b.card_state === "needed"));
  const pickups = by("confirmed");
  const washing = by("picked_up");
  const ready = by("ready");
  const owed = by("delivered"); // delivered but not paid
  const days = [...new Set(pickups.map((t) => t.pickup_date))];
  const now = today();
  const card = (t: T) => <Card t={t} drivers={p.drivers} site={p.site} cards={p.cards} />;
  return (
    <Shell tab="board" staff={p.staff} flash={p.flash} badge={fresh.filter((t) => t.card_state !== "needed").length + p.requests} pulse={p.pulse}>
      {p.requests > 0 && <p class="notice notice-info"><a href="/dispatch/plans">{p.requests} weekly plan request{p.requests === 1 ? "" : "s"} waiting for you</a></p>}
      {owed.length > 0 && (
        <details class="owed">
          <summary>{owed.length} delivered and not paid, {money(owed.reduce((n, t) => n + (t.total_cents ?? 0), 0))}</summary>
          <div class="owed-list">{owed.map(card)}</div>
        </details>
      )}
      <nav class="jump" aria-label="Jump to">
        <a href="#new">New <b>{fresh.length}</b></a><a href="#pickups">Pickups <b>{pickups.length}</b></a>
        <a href="#washing">Washing <b>{washing.length}</b></a><a href="#ready">Deliver <b>{ready.length}</b></a>
      </nav>
      <div class="cols">
        <Column id="new" title="New requests" n={fresh.length} empty={p.hasOrders ? "All caught up." : "Your first booking will land here, and you'll get an email when it does."}>{fresh.map(card)}</Column>
        <Column id="pickups" title="Pickups" n={pickups.length} empty="No confirmed pickups.">
          {days.map((d) => {
            const list = pickups.filter((t) => t.pickup_date === d);
            return (
              <div class="day">
                <h3 class={d < now ? "late" : ""}>{d < now ? `Missed, ${shortDate(d)}` : relativeDay(d)}</h3>
                <SendOut leg="pickup" list={list} drivers={p.drivers} date={d} site={p.site} stops={p.stops} />
                {list.map(card)}
              </div>
            );
          })}
        </Column>
        <Column id="washing" title="At the laundromat" n={washing.length} empty="Nothing in the wash.">{washing.map(card)}</Column>
        <Column id="ready" title="Ready to deliver" n={ready.length} empty="Nothing waiting to go back.">
          <SendOut leg="delivery" list={ready} drivers={p.drivers} site={p.site} stops={p.stops} />
          {ready.map(card)}
        </Column>
      </div>
    </Shell>
  );
};

// ---------- plans ----------

export const Plans = (p: { staff: Staff; flash: Flash; list: (Subscription & { name: string; phone: string })[]; site: string; cards: boolean }) => {
  const group = (title: string, statuses: Subscription["status"][], empty?: string) => {
    const list = p.list.filter((s) => statuses.includes(s.status));
    if (!list.length && !empty) return null;
    return (
      <section class="block">
        <h2>{title} <span class="count">{list.length}</span></h2>
        {!list.length && <p class="empty">{empty}</p>}
        <div class="grid-cards">
          {list.map((s) => (
            <article class="ticket card">
              <div class="ticket-head"><span class="ticket-title">{s.name}</span><span class="plan-tag">{s.plan_name}</span></div>
              <p class="card-addr"><a href={mapLink(fullAddress(s))} target="_blank" rel="noopener">{s.address}{s.unit && ` ${s.unit}`}, {cityName(s.city)}</a></p>
              <p class="card-meta">
                <span>{money(s.price_cents)} a week, up to {pounds(s.included_lb)}</span>
                <span>{s.status === "active" ? `Every ${DAY_NAMES[new Date(`${s.next_date}T00:00:00Z`).getUTCDay()]}` : s.status === "ending" ? `Ends ${shortDate(s.ends_on!)}` : `First pickup ${shortDate(s.next_date)}`}, {windowName(s.pickup_window).toLowerCase()}</span>
                <span>{s.stripe_subscription_id ? "Card billed weekly" : s.status === "active" ? "You collect payment" : ""}</span>
              </p>
              {s.payment_problem === 1 && <Notice kind="bad">Their last weekly payment failed. Text them before the next pickup.</Notice>}
              {s.notes && <p class="card-notes">{s.notes}</p>}
              <div class="card-next">
                {s.status === "requested" && p.cards && <form method="post" action={`/dispatch/plans/${s.id}/approve`}><button class="btn btn-s">Approve</button></form>}
                {s.status === "checkout" && <a class="btn btn-s" href={smsLink(s.phone, planText(s, { name: s.name } as Customer, p.site))}>Text payment link</a>}
                {(s.status === "requested" || s.status === "checkout") && (
                  <form method="post" action={`/dispatch/plans/${s.id}/start`} data-ask="Start this plan without card billing? You'll collect the weekly payment yourself."><button class={p.cards ? "mini" : "btn btn-s"}>{p.cards ? "Start, I'll collect payment" : "Start plan"}</button></form>
                )}
                <a class="call" href={`tel:+1${s.phone}`}>{showPhone(s.phone)}</a>
              </div>
              <details class="card-more">
                <summary>More</summary>
                <div class="more-row">
                  <a class="mini" href={`/plan/${s.token}`} target="_blank">Customer's page</a>
                  {["requested", "checkout", "active"].includes(s.status) && (
                    <form method="post" action={`/dispatch/plans/${s.id}/cancel`} data-ask={`Cancel ${s.name}'s plan?`}><button class="mini mini-bad">{s.status === "requested" ? "Decline" : "Cancel plan"}</button></form>
                  )}
                </div>
              </details>
            </article>
          ))}
        </div>
      </section>
    );
  };
  const weekly = p.list.filter((s) => s.status === "active");
  return (
    <Shell tab="plans" staff={p.staff} flash={p.flash}>
      <p class="sum">{weekly.length} weekly customer{weekly.length === 1 ? "" : "s"}, {money(weekly.reduce((n, s) => n + s.price_cents, 0))} a week</p>
      {group("Waiting for you", ["requested"], "No new plan requests.")}
      {group("Approved, not paid yet", ["checkout"])}
      {group("Active", ["active", "ending"], "No weekly customers yet.")}
    </Shell>
  );
};

// ---------- drivers ----------

export const Drivers = (p: { staff: Staff; flash: Flash; drivers: Driver[]; stops: Record<number, number>; site: string }) => (
  <Shell tab="drivers" staff={p.staff} flash={p.flash}>
    <section class="block">
      <h2>Drivers</h2>
      <p class="sub">Drivers don't need an account. Their route link always shows their latest stops. Add an email and they hear about new, moved and cancelled stops by themselves. A driver who can approve bookings sees new ones on their route page, with an Approve button.</p>
      <div class="grid-cards">
        {p.drivers.map((d) => (
          <article class="ticket card">
            <div class="ticket-head"><span class="ticket-title">{d.name}</span></div>
            <p class="card-meta"><span>{showPhone(d.phone)}</span><span>{d.email || "No email, so text them"}</span><span>{p.stops[d.id] ?? 0} open stop{p.stops[d.id] === 1 ? "" : "s"}</span>{d.can_approve ? <span>Can approve bookings</span> : null}</p>
            <div class="card-next">
              <a class="btn btn-s" href={smsLink(d.phone, driverText(d, p.site, p.stops[d.id] ?? 0))}>Text the route</a>
              <a class="btn btn-s btn-line" href={`/run/${d.token}`} target="_blank">See their route</a>
            </div>
            <details class="card-more">
              <summary>Change details</summary>
              <form method="post" action={`/dispatch/drivers/${d.id}/save`} class="driver-edit">
                <label class="field">Name<input name="name" maxlength={60} value={d.name} required /></label>
                <label class="field">Mobile number<input name="phone" type="tel" maxlength={20} value={showPhone(d.phone)} required /></label>
                <label class="field">Email for stop alerts<input name="email" type="email" maxlength={120} value={d.email} /></label>
                <label class="tick"><input type="checkbox" name="can_approve" value="yes" checked={Boolean(d.can_approve)} /> Can approve new bookings</label>
                <button class="btn btn-s">Save</button>
              </form>
              <div class="more-row">
                <form method="post" action={`/dispatch/drivers/${d.id}/newlink`} data-ask={`Give ${d.name} a new link? The old one stops working.`}><button class="mini">New link</button></form>
                <form method="post" action={`/dispatch/drivers/${d.id}/remove`} data-ask={`Remove ${d.name}? Their link stops working and their open stops go back to you.`}><button class="mini mini-bad">Remove</button></form>
              </div>
            </details>
          </article>
        ))}
      </div>
      {!p.drivers.length && <p class="empty">Add yourself too if you'll be driving.</p>}
    </section>
    <section class="block">
      <h2>Add a driver</h2>
      <form method="post" action="/dispatch/drivers" class="inline-form">
        <label class="field">Name<input name="name" maxlength={60} required /></label>
        <label class="field">Mobile number<input name="phone" type="tel" maxlength={20} required /></label>
        <label class="field">Email for stop alerts <small>Optional</small><input name="email" type="email" maxlength={120} /></label>
        <label class="tick"><input type="checkbox" name="can_approve" value="yes" /> Can approve new bookings</label>
        <button class="btn">Add driver</button>
      </form>
    </section>
  </Shell>
);

// ---------- history ----------

export const History = (p: { staff: Staff; flash: Flash; list: T[]; q: string; month: { orders: number; cents: number } }) => (
  <Shell tab="history" staff={p.staff} flash={p.flash}>
    <p class="sum">Last 30 days: {p.month.orders} delivered, {money(p.month.cents)} in orders and plans</p>
    <form class="search"><label class="sr" for="q">Search</label><input id="q" name="q" type="search" placeholder="Name, phone or ticket number" value={p.q} /><button class="btn btn-s">Search</button></form>
    {!p.list.length ? <p class="empty">{p.q ? "No tickets match that." : "Finished tickets show up here."}</p> : (
      <div class="table-wrap">
        <table>
          <thead><tr><th>Ticket</th><th>Customer</th><th>Pickup</th><th>Weight</th><th>Total</th><th>Status</th></tr></thead>
          <tbody>
            {p.list.map((t) => (
              <tr>
                <td><a class="serial" href={`/t/${t.token}`}>{ticketNo(t.id)}</a></td>
                <td>{t.name}<br /><small>{showPhone(t.phone)}</small></td>
                <td>{shortDate(t.pickup_date)}</td>
                <td>{t.weight_lb === null ? "" : load(t.weight_lb, t.comforters)}</td>
                <td>{t.total_cents === null ? "" : t.pay_method === "plan" && !t.total_cents ? "In plan" : money(t.total_cents)}</td>
                <td>{{ new: "New", confirmed: "Confirmed", picked_up: "Washing", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled", skipped: "Skipped" }[t.status]}{t.total_cents && t.pay_status === "unpaid" && t.status !== "cancelled" ? <><br /><small class="owes-t">Not paid</small></> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Shell>
);

// ---------- settings ----------

const dollars = (c: number) => (c % 100 ? (c / 100).toFixed(2) : String(c / 100));

export const SettingsPage = (p: { staff: Staff; flash: Flash; s: Settings; people: Staff[]; cards: boolean; ownerEmail: string; invite?: { name: string; url: string } }) => {
  const { s } = p;
  const Money = (f: { name: string; label: string; cents: number; hint?: string }) => (
    <label class="field">{f.label}{f.hint && <small>{f.hint}</small>}<span class="dollar"><input name={f.name} inputmode="decimal" value={dollars(f.cents)} required /></span></label>
  );
  return (
    <Shell tab="settings" staff={p.staff} flash={p.flash}>
      {p.invite && <p class="notice notice-good">Send this link to {p.invite.name} so they can choose a password. It works once, for 3 days:<br /><a href={p.invite.url}>{p.invite.url}</a></p>}
      <p class={`notice notice-${p.cards ? "good" : "info"}`}>{p.cards ? "Card payments are on." : "Card payments are off until your Stripe key is added. Bookings work, and you can mark tickets paid by cash or Zelle."}</p>
      <form method="post" action="/dispatch/settings" class="settings">
        <section class="block">
          <h2>Bookings</h2>
          <label class="tick"><input type="checkbox" name="taking_bookings" value="yes" checked={s.taking_bookings} /> Take new bookings on the website</label>
          <label class="field short">Most pickups in one day<input name="pickups_per_day" inputmode="numeric" value={String(s.pickups_per_day)} required /></label>
          {CITY_IDS.map((c) => (
            <fieldset class="route">
              <legend>{CITIES[c].name} pickup days</legend>
              <div class="pills">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => <label class="pill"><input type="checkbox" name={`days_${c}`} value={String(d)} checked={s.route_days[c].includes(d)} /><span>{DAY_NAMES[d]!.slice(0, 3)}</span></label>)}
              </div>
            </fieldset>
          ))}
          <fieldset class="route">
            <legend>Days you only pick up 6am to 8am or after 5pm</legend>
            <div class="pills">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => <label class="pill"><input type="checkbox" name="work_days" value={String(d)} checked={s.work_days.includes(d)} /><span>{DAY_NAMES[d]!.slice(0, 3)}</span></label>)}
            </div>
            <p class="field-hint">On your other days, customers can choose morning, afternoon, after 5pm or any time.</p>
          </fieldset>
          <label class="field">Days off <small>One date per line, like {addDays(today(), 6)}. Customers can't pick these.</small><textarea name="closed_dates" rows={3}>{s.closed_dates.join("\n")}</textarea></label>
        </section>
        <section class="block">
          <h2>Prices</h2>
          <p class="sub">Changes apply to new bookings. Existing tickets and plans keep the price they signed up at.</p>
          <div class="grid">
            <Money name="rate" label="One-off wash, per pound" cents={s.rate_cents} />
            <Money name="min" label="Minimum order" cents={s.min_cents} />
            <Money name="fee" label="Pickup and delivery fee" cents={s.fee_cents} />
            <Money name="comforter" label="Comforters, each" cents={s.comforter_cents} />
            <Money name="referral" label="Referral credit, each side" cents={s.referral_cents} />
            <label class="field">New customers with first fee waived<input name="free_spots" inputmode="numeric" value={String(s.free_first_fee_spots)} required /></label>
          </div>
          {s.plans.map((pl, i) => (
            <fieldset class="plan-edit">
              <legend>Weekly plan {i + 1}</legend>
              <label class="field">Name<input name={`plan_name_${pl.id}`} value={pl.name} maxlength={20} required /></label>
              <Money name={`plan_price_${pl.id}`} label="Price a week" cents={pl.price_cents} />
              <label class="field">Pounds included<input name={`plan_lb_${pl.id}`} inputmode="numeric" value={String(pl.included_lb)} required /></label>
            </fieldset>
          ))}
        </section>
        <section class="block">
          <h2>Alerts</h2>
          <label class="field">Who gets an email about new bookings, cancellations and card problems? <small>One address per line. Drivers hear about their own stops separately, from the Drivers page.</small><textarea name="alert_emails" rows={3} autocapitalize="off" spellcheck={false}>{(s.alert_emails.length ? s.alert_emails : [p.ownerEmail]).join("\n")}</textarea></label>
        </section>
        <section class="block">
          <h2>Contact</h2>
          <label class="field short">Business phone <small>Shown on the website. Leave blank to show email only.</small><input name="phone" type="tel" value={s.phone ? showPhone(s.phone) : ""} /></label>
        </section>
        <button class="btn btn-big">Save settings</button>
      </form>
      <section class="block">
        <h2>Who can open this board</h2>
        <ul class="people">
          {p.people.map((x) => (
            <li><span><strong>{x.name}</strong> {x.email}{!x.password_hash && " (hasn't set a password)"}</span>
              {x.id !== p.staff.id && <form method="post" action={`/dispatch/people/${x.id}/remove`} data-ask={`Remove ${x.name} from the board?`}><button class="mini mini-bad">Remove</button></form>}
            </li>
          ))}
        </ul>
        <form method="post" action="/dispatch/people" class="inline-form">
          <label class="field">Name<input name="name" maxlength={60} required /></label>
          <label class="field">Email<input name="email" type="email" maxlength={120} required /></label>
          <button class="btn btn-line">Add a dispatcher</button>
        </form>
      </section>
    </Shell>
  );
};

// ---------- the driver's route sheet ----------

export const RunSheet = (p: { driver: Driver; stops: (T & { leg: "pickup" | "delivery" })[]; toWeigh: T[]; fresh: T[]; later: T[]; flash: Flash; dispatchPhone: string }) => {
  const addresses = p.stops.map(fullAddress);
  const route = addresses.length > 1
    ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(addresses.at(-1)!)}&waypoints=${encodeURIComponent(addresses.slice(0, -1).slice(0, 9).join("|"))}`
    : null;
  return (
    <ToolPage title="Your route | Laundry Dispatch" script="/js/board.js">
      <header class="bar bar-run"><span class="bar-logo"><img src="/logo-white.svg" width="150" height="40" alt="Laundry Dispatch" /></span><span>{p.driver.name}</span></header>
      <main class="bench run">
        {p.flash.bad && <Notice kind="bad">{p.flash.bad}</Notice>}
        {p.flash.ok && <Notice kind="good">{p.flash.ok}</Notice>}
        <h1>{p.stops.length ? `${p.stops.length} stop${p.stops.length === 1 ? "" : "s"} today` : p.toWeigh.length ? `${p.toWeigh.length} to weigh` : p.fresh.length ? `${p.fresh.length} to approve` : "No stops right now"}</h1>
        {p.fresh.length > 0 && (p.stops.length > 0 || p.toWeigh.length > 0) && <Notice kind="info"><a href="#approve">{p.fresh.length} new booking{p.fresh.length === 1 ? "" : "s"} to approve</a></Notice>}
        {!p.stops.length && !p.toWeigh.length && !p.fresh.length && <p class="sub">You're clear. This page updates when dispatch gives you a stop.</p>}
        {p.toWeigh.length > 0 && (
          <section class="to-weigh" aria-label="To weigh">
            {p.stops.length > 0 && <h2>{p.toWeigh.length} to weigh</h2>}
            {p.toWeigh.map((t) => (
              <article class="ticket stop" id={`w${t.id}`}>
                <div class="ticket-head"><span class="leg leg-weigh">Weigh</span><span class="serial">No. {ticketNo(t.id)}</span></div>
                <p class="stop-name">{t.name}</p>
                {t.bags ? <p class="card-meta"><span>{t.bags} bag{t.bags === 1 ? "" : "s"}, weighed together</span></p> : null}
                <form method="get" action={`/run/${p.driver.token}/${t.id}/check`} class="stop-done stop-weigh">
                  <label>Pounds<input name="lb" inputmode="decimal" autocomplete="off" required /></label>
                  <label>Comforters<input name="comforters" inputmode="numeric" autocomplete="off" value={String(t.comforters)} required /></label>
                  <p class="stop-tip">Count comforters, don't weigh them.</p>
                  <button class="btn btn-big">Check the total</button>
                </form>
              </article>
            ))}
          </section>
        )}
        {route && <a class="btn btn-wide" href={route} target="_blank" rel="noopener">Open the whole route in Maps</a>}
        {p.stops.map((t) => (
          <article class="ticket stop" id={`t${t.id}`}>
            <div class="ticket-head"><span class={`leg leg-${t.leg}`}>{t.leg === "pickup" ? "Pick up" : "Deliver"}</span><span class="serial">No. {ticketNo(t.id)}</span></div>
            <p class="stop-name">{t.name}</p>
            <p class="stop-addr">{t.address}{t.unit && ` ${t.unit}`}<br />{cityName(t.city)} {t.zip}</p>
            <p class="card-meta">
              {t.leg === "pickup" && <span>{t.pickup_date < today() ? `Was due ${shortDate(t.pickup_date)}, ` : ""}{windowName(t.pickup_window)}</span>}
              {t.comforters ? <span>{comforters(t.comforters)}</span> : null}
              {t.bags ? <span>{t.bags} bag{t.bags === 1 ? "" : "s"}</span> : null}
            </p>
            {t.notes && <p class="card-notes">{t.notes}</p>}
            <div class="stop-links">
              <a class="btn btn-line" href={mapLink(fullAddress(t))} target="_blank" rel="noopener">Directions</a>
              <a class="btn btn-line" href={`tel:+1${t.phone}`}>Call</a>
              <a class="btn btn-line" href={`sms:+1${t.phone}`}>Text</a>
            </div>
            {t.leg === "pickup" && <p class="stop-tag">Write <strong>{ticketNo(t.id)}</strong> on a tag for every bag.</p>}
            <form method="post" action={`/run/${p.driver.token}/${t.id}/${t.leg === "pickup" ? "picked_up" : "delivered"}`} class="stop-done">
              {t.leg === "pickup" && <label>Bags<input name="bags" inputmode="numeric" value="1" required /></label>}
              <button class="btn btn-big">{t.leg === "pickup" ? "Picked up" : "Delivered"}</button>
            </form>
          </article>
        ))}
        {p.fresh.length > 0 && (
          <section class="to-approve" id="approve" aria-label="New bookings">
            {(p.stops.length > 0 || p.toWeigh.length > 0) && <h2>{p.fresh.length} to approve</h2>}
            {p.fresh.map((t) => (
              <article class="ticket stop" id={`n${t.id}`}>
                <div class="ticket-head"><span class="leg leg-pickup">New booking</span><span class="serial">No. {ticketNo(t.id)}</span></div>
                <p class="stop-name">{relativeDay(t.pickup_date)}, {windowName(t.pickup_window).toLowerCase()}</p>
                <p class="stop-addr">{t.name}<br />{t.address}{t.unit && ` ${t.unit}`}<br />{cityName(t.city)} {t.zip}</p>
                <p class="card-meta">
                  <span>{t.plan_name ? `${t.plan_name} plan, up to ${pounds(t.included_lb)}` : `One-off${t.est_lb ? `, about ${pounds(t.est_lb)}` : ""}`}</span>
                  {t.comforters ? <span>{comforters(t.comforters)}</span> : null}
                  {t.pickup_driver_id && t.pickup_driver_id !== p.driver.id ? <span>{t.pickup_driver} is picking it up</span> : null}
                </p>
                {t.notes && <p class="card-notes">{t.notes}</p>}
                <div class="stop-links">
                  <a class="btn btn-line" href={mapLink(fullAddress(t))} target="_blank" rel="noopener">Map</a>
                  <a class="btn btn-line" href={`tel:+1${t.phone}`}>Call</a>
                  <a class="btn btn-line" href={`sms:+1${t.phone}`}>Text</a>
                </div>
                <form method="post" action={`/run/${p.driver.token}/${t.id}/approve`} class="stop-done">
                  <button class="btn btn-big">{t.pickup_driver_id && t.pickup_driver_id !== p.driver.id ? "Approve" : "Approve and take it"}</button>
                </form>
              </article>
            ))}
          </section>
        )}
        {p.later.length > 0 && (
          <details class="later" open={!p.stops.length}>
            <summary>Coming up, {p.later.length} more</summary>
            <ul>{p.later.map((t) => <li><strong>{relativeDay(t.pickup_date)}, {windowName(t.pickup_window).toLowerCase()}</strong><br />{t.name}, {t.address}{t.unit && ` ${t.unit}`}, {cityName(t.city)}. <a href={`sms:+1${t.phone}`}>Text them</a></li>)}</ul>
          </details>
        )}
        {p.dispatchPhone && <p class="sub">Problem at a stop? <a href={`tel:+1${p.dispatchPhone}`}>Call dispatch</a></p>}
      </main>
    </ToolPage>
  );
};

/** One look at the total before it's charged, for the dispatcher and the driver. */
export const CheckWeight = ({ t, w, back, action }: { t: T; w: Priced; back: string; action: string }) => {
  const expected = t.subscription_id ? t.included_lb : t.est_lb;
  const charges = t.card_state === "saved" || t.card_state === "failed";
  const go = w.refund ? `Save and refund ${money(w.refund)}`
    : t.pay_status === "paid" && !w.onStripePlan ? "Save the weight"
    : !w.total ? "Save, nothing to pay"
    : w.onStripePlan ? `Save and add ${money(w.total)} to their next bill`
    : charges ? `Charge ${money(w.total)}` : `Save total, ${money(w.total)}`;
  return (
    <ToolPage title="Check the total | Laundry Dispatch" script="/js/board.js">
      <header class="bar bar-run"><span class="bar-logo"><img src="/logo-white.svg" width="150" height="40" alt="Laundry Dispatch" /></span></header>
      <main class="bench run">
        <h1>{load(w.lb, w.comforters)} for {t.name}</h1>
        {tooHeavy(t, w.lb, w.comforters) && <Notice kind="bad">That's far more than they expected{expected ? ` (${pounds(expected)})` : ""}. Check the number before you go on.</Notice>}
        <article class="ticket stop">
          <div class="ticket-head"><span class="ticket-title">{t.plan_name ? `${t.plan_name} plan` : "One-off wash"}</span><span class="serial">No. {ticketNo(t.id)}</span></div>
          <Lines lines={w.lines} total={w.total} />
          {w.refund > 0 && <p class="card-meta"><span>They paid {money(t.total_cents!)}. The difference goes back to their card.</span></p>}
          {charges && !w.refund && w.total > 0 && t.pay_status === "unpaid" && <p class="card-meta"><span>Goes on their {t.card_label}. They get the receipt by email.</span></p>}
          <form method="post" action={action} class="stop-done">
            <input type="hidden" name="lb" value={String(w.lb)} />
            <input type="hidden" name="comforters" value={String(w.comforters)} />
            <input type="hidden" name="adjust" value={String(w.adjust / 100)} />
            <input type="hidden" name="note" value={w.note} />
            <input type="hidden" name="cents" value={String(w.total)} />
            <button class="btn btn-big">{go}</button>
          </form>
          <p class="check-back"><a href={back}>Go back and change it</a></p>
        </article>
      </main>
    </ToolPage>
  );
};
