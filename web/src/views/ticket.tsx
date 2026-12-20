import { load, money, pounds, price } from "../../public/js/pricing.js";
import { detergentName, windowName } from "../lib/area.ts";
import { dayName, longDate, shortDate, today } from "../lib/dates.ts";
import { bill, fullAddress, ticketNo, type Customer, type Order, type Subscription, type Ticket as T } from "../lib/store.ts";
import { Contact, Page, type SiteInfo } from "./layout.tsx";
import { Lines, Notice, Ticket } from "./ticket-parts.tsx";

const HEADLINE: Record<Order["status"], string> = {
  new: "We have your request",
  confirmed: "Your pickup is confirmed",
  picked_up: "We're washing your laundry",
  ready: "Washed, folded and ready to come home",
  delivered: "Delivered",
  cancelled: "This pickup was cancelled",
  skipped: "You skipped this week",
};

const Progress = ({ status }: { status: Order["status"] }) => {
  const done = { new: 0, confirmed: 0, picked_up: 1, ready: 2, delivered: 3, cancelled: -1, skipped: -1 }[status];
  if (done < 0) return null;
  return (
    <ol class="progress">
      {["Picked up", "Washed and folded", "Delivered"].map((label, i) => (
        <li class={i < done ? "done" : ""} aria-current={i === done ? "step" : undefined}>{label}</li>
      ))}
    </ol>
  );
};

const Referral = ({ site, customer }: { site: SiteInfo; customer: Customer }) =>
  site.settings.referral_cents > 0 ? (
    <p class="refer">
      Give {price(site.settings.referral_cents)}, get {price(site.settings.referral_cents)}. Your code is <strong>{customer.referral_code}</strong>. Friends enter it when they book
      {customer.credit_cents > 0 ? `. You have ${money(customer.credit_cents)} in credit for your next order.` : "."}
    </p>
  ) : null;

export const TicketPage = (p: { site: SiteInfo; t: T; customer: Customer; cards: boolean; message?: string; booked?: boolean }) => {
  const { t, site } = p;
  const open = t.status === "new" || t.status === "confirmed";
  const final = t.total_cents !== null && t.weight_lb !== null;
  const b = bill(t, t.weight_lb ?? t.est_lb ?? t.included_lb, t.plan_name ?? undefined);
  const canSkip = open && t.subscription_id && t.pickup_date > today();
  const due = final && t.pay_status === "unpaid" && t.total_cents! > 0 && t.status !== "cancelled";
  const needsCard = t.card_state === "needed" && t.status === "new";
  const onFile = t.card_state === "saved";
  return (
    <Page site={site} bare title={`Ticket ${ticketNo(t.id)} | Laundry Dispatch`}>
      <div class="wrap narrow">
        {p.message && <Notice kind="bad">{p.message}</Notice>}
        <h1>{needsCard ? "One step left: add your card" : HEADLINE[t.status]}</h1>
        <p class="lead-d">
          {needsCard && "Your pickup isn't booked until you do. Nothing is charged today. We charge your card after we weigh your laundry."}
          {t.status === "new" && !needsCard && <>We'll {t.email ? "email or text you" : t.phone.length === 10 ? `text the number ending in ${t.phone.slice(-4)}` : "text you"} to confirm {longDate(t.pickup_date)}. Keep this page: it follows your laundry from pickup to delivery.</>}
          {t.status === "confirmed" && <>We're coming {longDate(t.pickup_date)}. Have your bag ready by the door.</>}
          {t.status === "picked_up" && (final ? (t.pay_status === "paid" && t.pay_method === "card" ? "It's weighed and paid." : "It's weighed, and your total is below.") : "Your total will show here as soon as we weigh it.")}
          {t.status === "ready" && "We'll text you when it's on the way."}
          {t.status === "delivered" && "Thanks for letting us do your laundry."}
          {t.status === "cancelled" && (t.card_state === "needed" ? "No card was added, so this pickup wasn't booked. You can book again any time." : "Nothing was charged. You can book again any time.")}
          {t.status === "skipped" && "See you next week."}
        </p>
        <Ticket title={t.subscription_id ? `${t.plan_name} plan` : "One-off wash"} number={String(ticketNo(t.id))} class="ticket-big">
          <Progress status={t.status} />
          <dl class="facts">
            <div><dt>Pickup</dt><dd>{longDate(t.pickup_date)}{t.pickup_window !== "any" && `, ${windowName(t.pickup_window).toLowerCase()}`}</dd></div>
            <div><dt>Address</dt><dd>{fullAddress(t)}</dd></div>
            <div><dt>Detergent</dt><dd>{detergentName(t.detergent)}</dd></div>
            {t.weight_lb !== null && <div><dt>Weight</dt><dd>{load(t.weight_lb, t.comforters)}</dd></div>}
            {t.card_label && <div><dt>Card</dt><dd>{t.card_label}</dd></div>}
            {t.notes && <div><dt>Notes</dt><dd>{t.notes}</dd></div>}
          </dl>
          {(b.lines.length > 0 || final) && t.status !== "cancelled" && t.status !== "skipped" && (
            <>
              <div class="perf" />
              <Lines lines={b.lines} total={b.total} totalLabel={final ? "Total" : "Estimated total"} />
            </>
          )}
          {t.subscription_id && !b.lines.length && !final && <p class="ticket-note">Covered by your plan, up to {pounds(t.included_lb)}.</p>}
          {final && t.pay_status === "paid" && <p class="ticket-paid">{t.total_cents === 0 ? "Covered, nothing to pay" : t.pay_method === "plan" ? "Added to your next weekly bill" : "Paid, thank you"}</p>}
          {t.refunded_cents > 0 && <p class="ticket-note">{money(t.refunded_cents)} was refunded to your card.</p>}
          {needsCard && p.cards && <form method="post" action={`/t/${t.token}/card`}><button class="btn btn-wide btn-big">Add your card</button></form>}
          {onFile && !final && t.status !== "cancelled" && <p class="ticket-note">We charge your {t.card_label} after we weigh it, then email your receipt.</p>}
          {due && t.card_state === "failed" && <p class="ticket-note">Your {t.card_label} was declined. Please pay with another card.</p>}
          {due && (onFile ? (
            <p class="ticket-note">We're charging your {t.card_label}. This page updates when it's done.</p>
          ) : p.cards ? (
            <form method="post" action={`/t/${t.token}/pay`}><button class="btn btn-wide btn-big">Pay {money(t.total_cents!)} by card</button></form>
          ) : (
            <p class="ticket-note">We'll text you how to pay.</p>
          ))}
        </Ticket>
        {open && (
          <div class="ticket-actions">
            {canSkip ? (
              <form method="post" action={`/t/${t.token}/skip`} data-ask={`Skip the pickup on ${shortDate(t.pickup_date)}?`}><button class="link">Skip this week</button></form>
            ) : !t.subscription_id ? (
              <form method="post" action={`/t/${t.token}/cancel`} data-ask="Cancel this pickup?"><button class="link">Cancel this pickup</button></form>
            ) : null}
          </div>
        )}
        {t.plan_token && <p><a href={`/plan/${t.plan_token}`}>Manage your weekly plan</a></p>}
        <Referral site={site} customer={p.customer} />
        <p class="help">Need to change something? <Contact site={site} />.</p>
      </div>
      <script type="module" src="/js/ask.js"></script>
    </Page>
  );
};

export const PlanPage = (p: { site: SiteInfo; sub: Subscription; customer: Customer; orders: Order[]; cards: boolean; message?: string }) => {
  const { sub: s, site } = p;
  const headline = {
    requested: "We have your plan request",
    checkout: "You're approved. One step left",
    active: `Your ${s.plan_name} plan is on`,
    ending: "Your plan is ending",
    cancelled: "This plan is cancelled",
  }[s.status];
  const first = p.orders[0]?.pickup_date ?? s.next_date;
  const billed = Boolean(s.stripe_subscription_id);
  return (
    <Page site={site} bare title="Your weekly plan | Laundry Dispatch">
      <div class="wrap narrow">
        {p.message && <Notice kind="bad">{p.message}</Notice>}
        {s.payment_problem === 1 && <Notice kind="bad">Your last weekly payment didn't go through. <Contact site={site} /> so we can fix it before your next pickup.</Notice>}
        <h1>{headline}</h1>
        <p class="lead-d">
          {s.status === "requested" && <>We're checking that {longDate(s.next_date)} works for our route. We'll {p.cards ? `${s.email ? "email" : "text"} you when it's ready to start` : "text you to set up payment"}. Nothing has been charged.</>}
          {s.status === "checkout" && "Add your card to start. You can skip a week or cancel from this page any time."}
          {s.status === "active" && `We pick up every ${dayName(first)}.`}
          {s.status === "ending" && `Your plan stays on through ${longDate(s.ends_on!)}. You won't be charged again.`}
          {s.status === "cancelled" && "You won't be charged again. You can still book a one-off wash any time."}
        </p>
        <Ticket title={`${s.plan_name} plan`} class="ticket-big">
          <dl class="facts">
            <div><dt>Price</dt><dd>{money(s.price_cents)} a week</dd></div>
            <div><dt>Includes</dt><dd>One pickup a week, up to {pounds(s.included_lb)}, delivery included</dd></div>
            <div><dt>Extra pounds</dt><dd>{money(s.rate_cents)} a pound</dd></div>
            <div><dt>Address</dt><dd>{fullAddress(s)}</dd></div>
            {(s.status === "requested" || s.status === "checkout") && <div><dt>First pickup</dt><dd>{longDate(s.next_date)}</dd></div>}
            {s.referral_cents > 0 && (s.status === "requested" || s.status === "checkout") && <div><dt>Referral</dt><dd>{money(s.referral_cents)} off your first week</dd></div>}
          </dl>
          {s.status === "checkout" && p.cards && (
            <form method="post" action={`/plan/${s.token}/pay`} class="agree">
              <label><input type="checkbox" name="agree" value="yes" required /> <span>I agree to be charged {s.referral_cents > 0 ? `${money(Math.max(0, s.price_cents - s.referral_cents))} today, then ${money(s.price_cents)} every week` : `${money(s.price_cents)} today and every week after that`} until I cancel. Extra pounds are added to the next bill. I can cancel any time on this page.</span></label>
              <button class="btn btn-wide btn-big">Add card and start</button>
            </form>
          )}
        </Ticket>
        {p.orders.length > 0 && (
          <>
            <h2 class="h3">Pickups</h2>
            <ul class="pickups">
              {p.orders.map((o) => (
                <li>
                  <a href={`/t/${o.token}`}>{shortDate(o.pickup_date)}</a>
                  <span>{{ new: "Waiting for us to confirm", confirmed: "Scheduled", picked_up: "Being washed", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled", skipped: "Skipped" }[o.status]}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {(s.status === "active" || s.status === "requested" || s.status === "checkout") && (
          <div class="ticket-actions">
            <form method="post" action={`/plan/${s.token}/cancel`} data-ask={billed ? "Cancel your plan? You keep the week you've already paid for, and you won't be charged again." : "Cancel your plan and its upcoming pickups?"}>
              <button class="link">Cancel my plan</button>
            </form>
          </div>
        )}
        <Referral site={site} customer={p.customer} />
        <p class="help">Want a different day or plan? <Contact site={site} />.</p>
      </div>
      <script type="module" src="/js/ask.js"></script>
    </Page>
  );
};

export const Missing = ({ site, title = "We can't find that page", text }: { site: SiteInfo; title?: string; text?: string }) => (
  <Page site={site} bare title={`${title} | Laundry Dispatch`}>
    <div class="wrap narrow">
      <h1>{title}</h1>
      <p class="lead-d">{text ?? "The link may be old or missing a few letters. Open it again from your text message, or start over."}</p>
      <p><a class="btn" href="/">Go to the home page</a></p>
      <p class="help"><Contact site={site} /> if you need a hand.</p>
    </div>
  </Page>
);

/** Shows enough of the address to recognize, without giving it to whoever has the link. */
const masked = (email: string) => email.replace(/^(.{1,2})[^@]*/, "$1•••");

export const EmailOff = (p: { site: SiteInfo; email: string; off: boolean }) => (
  <Page site={p.site} bare title="Email updates | Laundry Dispatch">
    <div class="wrap narrow">
      <h1>{p.off ? "Emails are off" : "Stop email updates?"}</h1>
      <p class="lead-d">
        {p.off
          ? `We won't send laundry updates to ${masked(p.email)}. Your ticket and plan pages still show everything, and we can text you.`
          : `We send ${masked(p.email)} confirmations, totals and receipts for your laundry, and nothing else.`}
      </p>
      <form method="post">
        <button class={p.off ? "btn btn-line" : "btn"} name="emails" value={p.off ? "on" : "off"}>{p.off ? "Turn them back on" : "Stop these emails"}</button>
      </form>
    </div>
  </Page>
);
