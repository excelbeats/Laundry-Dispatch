import { bestPlan, money, oneOff, planWeek, price } from "../../public/js/pricing.js";
import { CITIES, cityForZip } from "../lib/area.ts";
import { longDate } from "../lib/dates.ts";
import { pickupHours, timesOn } from "../lib/settings.ts";
import { AREA_MAP } from "./area-map.ts";
import { Contact, JsonData, Page, type SiteInfo } from "./layout.tsx";
import { Ticket } from "./ticket-parts.tsx";

const START_LB = 30;

const Scale = () => {
  const ticks = Array.from({ length: 70 }, (_, i) => i);
  return (
    <svg class="scale" viewBox="0 0 440 610" aria-hidden="true">
      <path d="M186 4h68M220 4v30" class="steel" />
      <g class="hang">
        <path d="M220 200v78" class="steel" />
        <path d="M220 276c0 10 14 10 14 22a14 14 0 0 1-28 2" class="steel" fill="none" />
        <g class="bag">
          <path d="M184 296c8 14 22 22 22 34h28c0-12 14-20 22-34-9 7-17 4-22-2-5 6-23 6-28 0-5 6-13 9-22 2z" fill="#dceaff" stroke="#041f45" stroke-width="5" stroke-linejoin="round" />
          <path d="M205 332c-62 26-98 84-98 152 0 46 12 84 34 100 40 18 118 18 158 0 22-16 34-54 34-100 0-68-36-126-98-152z" fill="#fff" stroke="#041f45" stroke-width="5" stroke-linejoin="round" />
          <path d="M212 340c-26 24-50 54-62 96M228 340c26 24 50 54 62 96M220 340v40M129 560c10 6 22 10 36 12M311 560c-10 6-22 10-36 12" fill="none" stroke="#b9d3f7" stroke-width="5" stroke-linecap="round" />
          <path d="M203 331h34" stroke="#0f6fe2" stroke-width="11" stroke-linecap="round" />
          <image href="/mark.svg" x="152" y="418" width="142" height="111" />
        </g>
      </g>
      <circle cx="220" cy="44" r="11" class="steel-ring" />
      <g class="dial">
        <circle cx="220" cy="148" r="96" fill="#fff" stroke="#041f45" stroke-width="9" />
        {ticks.map((i) => (
          <path
            d={i % 5 === 0 ? "M220 63v13" : "M220 63v6"}
            transform={`rotate(${(i / 70) * 360} 220 148)`}
            stroke="#041f45"
            stroke-width={i % 10 === 0 ? 3.5 : 1.5}
          />
        ))}
        {[0, 10, 20, 30, 40, 50, 60].map((n) => {
          const a = (n / 70) * 2 * Math.PI;
          return (
            <text x={(220 + 59 * Math.sin(a)).toFixed(1)} y={(148 - 59 * Math.cos(a) + 6).toFixed(1)} class="dial-num">{n}</text>
          );
        })}
        <text x="220" y="184" class="dial-lb">lb</text>
        <g class="needle">
          <path d="M214 166 220 74l6 92z" fill="#e2341d" />
          <circle cx="220" cy="148" r="10" fill="#041f45" />
        </g>
      </g>
    </svg>
  );
};

const AreaMap = () => (
  <svg class="map" viewBox={`0 0 ${AREA_MAP.w} ${AREA_MAP.h}`} role="img" aria-label="Map of the ZIP codes we serve in Whittier and La Habra">
    {AREA_MAP.zips.map((z) => (
      <path d={z.d} class={`zip zip-${cityForZip(z.zip)}`} data-zip={z.zip} />
    ))}
    {AREA_MAP.zips.map((z) => (
      <text x={z.x} y={z.y} class="zip-num" data-zip={z.zip}>{z.zip}</text>
    ))}
    <text x="408" y="150" class="zip-city">Whittier</text>
    <text x="535" y="284" class="zip-city">La Habra</text>
  </svg>
);

export const Home = (p: { site: SiteInfo; nextDay: string | null; freeSpots: number; cards: boolean }) => {
  const s = p.site.settings;
  const q = oneOff(START_LB, s);
  const plan = bestPlan(START_LB, s.plans, s.rate_cents);
  const week = planWeek(START_LB, plan, s.rate_cents);
  const hours = pickupHours(s);
  const cheapest = Math.min(...s.plans.map((x) => x.price_cents));
  return (
    <Page
      site={p.site}
      path="/"
      title="Laundry pickup and delivery in Whittier and La Habra | Laundry Dispatch"
      description={`We pick up your laundry, wash and fold it, and bring it back. ${price(s.rate_cents)} a pound for a one-off wash, or weekly plans from ${price(cheapest)}. Serving Whittier and La Habra, CA.`}
      script="/js/home.js"
      jsonLd={{
        "@context": "https://schema.org",
        "@type": "DryCleaningOrLaundry",
        name: "Laundry Dispatch",
        url: p.site.url,
        logo: `${p.site.url}/apple-touch-icon.png`,
        image: `${p.site.url}/share.png`,
        email: p.site.email,
        ...(s.phone ? { telephone: `+1${s.phone}` } : {}),
        priceRange: "$$",
        description: "Laundry pickup, wash and fold, and delivery.",
        areaServed: Object.values(CITIES).map((c) => ({ "@type": "City", name: `${c.name}, California` })),
      }}
    >
      <section class="hero">
        <div class="wrap hero-in">
          <div class="hero-copy">
            <h1>Laundry pickup for Whittier and La&nbsp;Habra</h1>
            <p class="lead">We collect it from your door, wash it, fold it and bring it back. Order a single wash, or hand it off every week on a plan.</p>
            <div class="weigh">
              <label for="lb">How much laundry do you have?</label>
              <output for="lb" id="lb-out">{START_LB} lb <small>about 3 loads</small></output>
              <input type="range" id="lb" min="10" max="60" step="1" value={String(START_LB)} />
            </div>
            <p class="next-day">
              {p.nextDay ? <>Next open pickup: <strong>{longDate(p.nextDay)}{timesOn(s, p.nextDay).includes("any") ? "" : ", after 5pm"}</strong></> : <>We're fully booked for the next two weeks. <Contact site={p.site} /> to get on the list.</>}
            </p>
          </div>
          <div class="hero-scale" style={`--lb:${START_LB}`} id="scale">
            <Scale />
            <Ticket title="Your wash" stamp="Estimate" class="hero-ticket">
              <dl class="lines">
                <div><dt id="t-wash-label">Wash and fold, {START_LB} lb</dt><dd id="t-wash">{money(q.wash)}</dd></div>
                <div><dt>Pickup and delivery</dt><dd>{money(q.fee)}</dd></div>
                <div class="lines-total"><dt>One-off wash</dt><dd id="t-total">{money(q.total)}</dd></div>
              </dl>
              <a class="btn btn-wide" id="book-one" href={`/book?plan=one-off&lb=${START_LB}`}>Book this wash</a>
              <div class="perf" />
              <p class="ticket-alt">
                <span><strong id="t-plan">{plan.name}</strong> weekly plan</span>
                <strong id="t-week">{money(week.total)} a week</strong>
              </p>
              <a class="btn btn-wide btn-line" id="book-plan" href={`/book?plan=${plan.id}&lb=${START_LB}`}>Go weekly</a>
            </Ticket>
          </div>
        </div>
      </section>

      <section class="steps-sec">
        <div class="wrap">
          <h2 class="sr">How it works</h2>
          <ol class="stubs">
            <li>
              <h3>We pick up.</h3>
              <p>Choose a day and we confirm by text or email. Use any bag you have. It gets its own numbered tag at your door.</p>
            </li>
            <li>
              <h3>We wash.</h3>
              <p>We weigh it, wash it with the detergent you picked, dry it and fold it. It is never mixed with anyone else's.</p>
            </li>
            <li>
              <h3>We deliver.</h3>
              <p>You get a text when it's folded and on the way back. Your ticket page shows the exact weight and total.</p>
            </li>
          </ol>
        </div>
      </section>

      <section class="prices" id="prices">
        <div class="wrap">
          <div class="one">
            <div>
              <h2>One-off wash</h2>
              <p>Pay by the pound, whenever you need it. You pay after we weigh it, so the total is exact.</p>
              {p.freeSpots > 0 && s.free_first_fee_spots > 0 && (
                <p class="offer">
                  Your first {price(s.fee_cents)} pickup fee is on us. {p.freeSpots === s.free_first_fee_spots
                    ? `This is for our first ${s.free_first_fee_spots} customers.`
                    : `${p.freeSpots} of ${s.free_first_fee_spots} spots left.`}
                </p>
              )}
            </div>
            <div class="one-rate">
              <p class="big-price">{price(s.rate_cents)}<span>a pound</span></p>
              <ul>
                <li>{price(s.min_cents)} minimum order</li>
                <li>{price(s.fee_cents)} pickup and delivery</li>
                <li>{price(s.comforter_cents)} per comforter</li>
              </ul>
              <a class="btn" href="/book?plan=one-off">Book a one-off</a>
            </div>
          </div>

          <div class="plans-head">
            <h2>Weekly plans</h2>
            <p>One pickup a week, same day every week, with delivery included. Skip a week or cancel online.</p>
          </div>
          <ul class="plans">
            {s.plans.map((pl) => {
              const saves = oneOff(pl.included_lb, s).total - pl.price_cents;
              return (
                <li>
                  <div class="plan-name">
                    <h3>{pl.name}</h3>
                    <p>Up to {pl.included_lb} lb a week, about {Math.max(1, Math.round(pl.included_lb / 10))} loads</p>
                  </div>
                  <p class="plan-price">{price(pl.price_cents)}<span>a week</span></p>
                  <p class="plan-save">{saves > 0 ? <>{money(saves)} less than the same wash as a one-off</> : null}</p>
                  <a class="btn btn-line" href={`/book?plan=${pl.id}`}>Choose {pl.name}</a>
                </li>
              );
            })}
          </ul>
          <p class="plans-note">Over your pounds one week? The extra is {price(s.rate_cents)} a pound, added to your next bill. Comforters are {price(s.comforter_cents)} each.</p>
        </div>
      </section>

      <section class="area" id="area">
        <div class="wrap area-in">
          <div>
            <h2>Where we go</h2>
            <p>Whittier and La Habra only. Staying close keeps our routes short and your pickups on time.</p>
            <form class="zip-form" id="zip-form" action="/book">
              <label for="zip">Check your ZIP code</label>
              <div class="zip-row">
                <input id="zip" name="zip" inputmode="numeric" autocomplete="postal-code" maxlength={5} pattern="[0-9]{5}" placeholder="90601" required />
                <button class="btn">Check</button>
              </div>
              <p id="zip-says" role="status"></p>
            </form>
          </div>
          <AreaMap />
        </div>
      </section>

      <section class="know">
        <div class="wrap">
          <h2>Good to know</h2>
          <dl class="faq">
            {hours && (
              <div>
                <dt>When do you pick up?</dt>
                <dd>We come {hours}. Pick the day that suits you when you book.</dd>
              </div>
            )}
            <div>
              <dt>When do I pay?</dt>
              <dd>
                {p.cards
                  ? "You add a card when you book, and nothing is charged then. We charge it after we weigh your laundry and email you the receipt."
                  : "One-off washes are paid after we weigh them. We send you the total and how to pay."}{" "}
                {p.cards ? "Weekly plans are charged to your card once a week." : "For weekly plans, we set up payment with you by text."}
              </dd>
            </div>
            <div>
              <dt>Which detergent do you use?</dt>
              <dd>Scented or fragrance-free, your choice when you book. If you have allergies or sensitive skin, say so in the notes and we'll send you the ingredients first.</dd>
            </div>
            <div>
              <dt>Do you wash comforters?</dt>
              <dd>Yes, for {price(s.comforter_cents)} each instead of by the pound, because each one needs its own washer. Sheets and blankets go by the pound.</dd>
            </div>
            <div>
              <dt>Is there anything you don't wash?</dt>
              <dd>We do wash and fold only, so please keep out anything marked dry clean only. Check the pockets too.</dd>
            </div>
            <div>
              <dt>Can I cancel or skip?</dt>
              <dd>Cancel a pickup from your ticket page any time before we collect it. On a plan, you can skip a week up to the day before, or cancel the whole plan online.</dd>
            </div>
            {s.referral_cents > 0 && (
              <div>
                <dt>Do you have a referral deal?</dt>
                <dd>Give {price(s.referral_cents)}, get {price(s.referral_cents)}. Your code is on your ticket page. A friend gets {price(s.referral_cents)} off their first order, and you get {price(s.referral_cents)} once they've paid.</dd>
              </div>
            )}
            <div>
              <dt>How do I reach you?</dt>
              <dd><Contact site={p.site} />.</dd>
            </div>
          </dl>
        </div>
      </section>

      <JsonData id="rates" data={{ rate_cents: s.rate_cents, min_cents: s.min_cents, fee_cents: s.fee_cents, plans: s.plans, zips: Object.fromEntries(Object.values(CITIES).flatMap((c) => c.zips.map((z) => [z, c.name]))) }} />
    </Page>
  );
};
