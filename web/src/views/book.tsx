import { price } from "../../public/js/pricing.js";
import { CITIES, DETERGENTS, WINDOWS } from "../lib/area.ts";
import { longDate, shortDate } from "../lib/dates.ts";
import { pickupHours, timesOn } from "../lib/settings.ts";
import { Contact, JsonData, Page, type SiteInfo } from "./layout.tsx";
import { Notice, Ticket } from "./ticket-parts.tsx";

export type FormValues = Record<string, string>;

export const Book = (p: {
  site: SiteInfo; values: FormValues; errors: Record<string, string>; days: Record<string, string[]>; freeSpots: number; cards: boolean; savedCard: string;
}) => {
  const s = p.site.settings;
  const v = (k: string) => p.values[k] ?? "";
  const err = (k: string) => (p.errors[k] ? <span class="field-err" id={`${k}-err`}>{p.errors[k]}</span> : null);
  const bad = (k: string) => (p.errors[k] ? { "aria-invalid": "true" as const, "aria-describedby": `${k}-err` } : {});
  const plan = v("plan") || "one-off";
  const hours = pickupHours(s);
  const anyDays = Object.values(p.days).some((d) => d.length);
  return (
    <Page site={p.site} path="/book" bare title="Book a laundry pickup | Laundry Dispatch" description="Book a one-off wash or start a weekly laundry plan in Whittier or La Habra." script="/js/book.js">
      <div class="wrap">
        <form method="post" action="/book" id="book" class="book" novalidate>
          <div class="book-main">
          <h1>Book a pickup</h1>
          {!anyDays && <Notice kind="bad">We aren't taking new pickups right now. <Contact site={p.site} /> and we'll let you know when a spot opens.</Notice>}
          {p.errors.form && <Notice kind="bad">{p.errors.form}</Notice>}
          {Object.keys(p.errors).some((k) => k !== "form") && <Notice kind="bad">Almost there. Fix the marked fields below.</Notice>}

          <fieldset>
            <legend>What do you need?</legend>
            <div class="choices">
              <label class="choice">
                <input type="radio" name="plan" value="one-off" checked={plan === "one-off"} />
                <span class="choice-main"><strong>One-off wash</strong> <small>{p.cards ? "Charged to your card after we weigh it." : "Pay after we weigh it."} {price(s.min_cents)} minimum, {price(s.fee_cents)} pickup and delivery.</small></span>
                <span class="choice-price">{price(s.rate_cents)}<small>a pound</small></span>
              </label>
              {s.plans.map((pl) => (
                <label class="choice">
                  <input type="radio" name="plan" value={pl.id} checked={plan === pl.id} />
                  <span class="choice-main"><strong>{pl.name}, every week</strong> <small>Up to {pl.included_lb} lb a week, delivery included.</small></span>
                  <span class="choice-price">{price(pl.price_cents)}<small>a week</small></span>
                </label>
              ))}
            </div>
            <div class="field" id="lb-field">
              <label for="est_lb">About how many pounds? <small>A normal load is about 10 lb. A guess is fine.</small></label>
              <div class="stepper">
                <button type="button" data-step="-5" aria-label="5 pounds less">&minus;</button>
                <input id="est_lb" name="est_lb" inputmode="numeric" value={v("est_lb") || "30"} />
                <button type="button" data-step="5" aria-label="5 pounds more">+</button>
              </div>
            </div>
            <div class="field" id="comforter-field">
              <label for="comforters">Any comforters? <small>{price(s.comforter_cents)} each instead of by the pound. Sheets and blankets go by the pound.</small></label>
              <div class="stepper">
                <button type="button" data-step="-1" aria-label="One comforter less">&minus;</button>
                <input id="comforters" name="comforters" inputmode="numeric" value={v("comforters") || "0"} {...bad("comforters")} />
                <button type="button" data-step="1" aria-label="One comforter more">+</button>
              </div>
              {err("comforters")}
            </div>
            <p class="field-hint" id="comforter-plan" hidden>Sending a comforter? They're {price(s.comforter_cents)} each, added to that week's bill.</p>
          </fieldset>

          <fieldset>
            <legend>Where do we pick up?</legend>
            <div class="grid">
              <div class="field span2">
                <label for="address">Street address</label>
                <input id="address" name="address" autocomplete="address-line1" maxlength={120} value={v("address")} required {...bad("address")} />
                {err("address")}
              </div>
              <div class="field">
                <label for="unit">Apartment or unit <small>Optional</small></label>
                <input id="unit" name="unit" autocomplete="address-line2" maxlength={40} value={v("unit")} />
              </div>
              <div class="field">
                <label for="zip">ZIP code</label>
                <input id="zip" name="zip" inputmode="numeric" autocomplete="postal-code" maxlength={5} value={v("zip")} required {...bad("zip")} />
                {err("zip")}
                <span class="field-hint" id="zip-hint" role="status"></span>
              </div>
            </div>
          </fieldset>

          <fieldset id="when">
            <legend>Which day works?</legend>
            {hours && <p class="hours">We pick up {hours}.</p>}
            <p class="field-hint" id="day-hint">Enter your ZIP code to see open days.</p>
            <div class="days" id="days" data-picked={v("date")}></div>
            {err("date")}
            <div class="field" id="window-field" hidden>
              <span class="label" id="win">Best time for you</span>
              <div class="pills" role="radiogroup" aria-labelledby="win">
                {Object.entries(WINDOWS).map(([id, name]) => (
                  <label class="pill"><input type="radio" name="window" value={id} checked={(v("window") || "any") === id} /><span>{id === "either" ? "Either one" : name}</span></label>
                ))}
              </div>
              {err("window")}
              <span class="field-hint">We'll text you to agree on an exact time.</span>
            </div>
          </fieldset>

          <fieldset>
            <legend>How should we wash it?</legend>
            <div class="field">
              <span class="label" id="det">Detergent</span>
              <div class="pills" role="radiogroup" aria-labelledby="det">
                {Object.entries(DETERGENTS).map(([id, name]) => (
                  <label class="pill"><input type="radio" name="detergent" value={id} checked={(v("detergent") || "scented") === id} /><span>{name}</span></label>
                ))}
              </div>
            </div>
            <div class="field">
              <label for="notes">Anything we should know? <small>Gate code, allergies, cold wash, where the bag will be</small></label>
              <textarea id="notes" name="notes" rows={3} maxlength={500}>{v("notes")}</textarea>
            </div>
          </fieldset>

          <fieldset>
            <legend>How do we reach you?</legend>
            <div class="grid">
              <div class="field">
                <label for="name">Name</label>
                <input id="name" name="name" autocomplete="name" maxlength={80} value={v("name")} required {...bad("name")} />
                {err("name")}
              </div>
              <div class="field">
                <label for="phone">Mobile number</label>
                <input id="phone" name="phone" type="tel" autocomplete="tel-national" maxlength={20} value={v("phone")} required {...bad("phone")} />
                {err("phone")}
              </div>
              <div class="field span2">
                <label for="email">Email <small id="email-opt">{p.cards ? "For updates and your receipt" : "Optional, for updates and your receipt"}</small></label>
                <input id="email" name="email" type="email" autocomplete="email" maxlength={120} value={v("email")} {...bad("email")} />
                {err("email")}
              </div>
              <div class="field span2">
                <label for="referral">Referral code <small>Optional</small></label>
                <input id="referral" name="referral" maxlength={12} autocapitalize="characters" autocomplete="off" value={v("referral")} {...bad("referral")} />
                {err("referral")}
              </div>
            </div>
            <div class="hp" aria-hidden="true"><label>Company <input name="company" tabindex={-1} autocomplete="off" /></label></div>
          </fieldset>

          </div>
        <aside class="book-side">
          <Ticket title="Your ticket" stamp="Estimate" id="side">
            <dl class="facts">
              <div><dt>Service</dt><dd id="s-plan">One-off wash</dd></div>
              <div><dt>Pickup</dt><dd id="s-day">Pick a day</dd></div>
              <div><dt>City</dt><dd id="s-city">Enter your ZIP</dd></div>
              <div><dt>Detergent</dt><dd id="s-det">Scented</dd></div>
            </dl>
            <div class="perf" />
            <dl class="lines" id="s-lines"></dl>
            <p class="ticket-note" id="s-note"></p>
          </Ticket>
        </aside>
          <div class="book-end">
          <p class="fine">
            By booking you agree to our <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>. We'll text this number about your laundry.
          </p>
          {p.cards && (
            <div id="card-box">
              {p.savedCard && (
                <div class="pills card-pick" role="radiogroup" aria-label="Card">
                  <label class="pill"><input type="radio" name="card" value="saved" checked={v("card") !== "new"} /><span>{p.savedCard}</span></label>
                  <label class="pill"><input type="radio" name="card" value="new" checked={v("card") === "new"} /><span>Use another card</span></label>
                </div>
              )}
              <div class="agree">
                <label>
                  <input type="checkbox" name="agree" value="yes" checked={v("agree") === "yes"} {...bad("agree")} />
                  <span>Save my card and charge it once, after you weigh my laundry, for the total at these prices.</span>
                </label>
              </div>
              {err("agree")}
            </div>
          )}
          <button class="btn btn-big" id="submit" disabled={!anyDays}>{p.cards ? "Continue" : "Request pickup"}</button>
          <p class="field-hint" id="submit-hint">Nothing is charged today.</p>
          </div>
        </form>
      </div>
      <JsonData
        id="data"
        data={{
          rates: { rate_cents: s.rate_cents, min_cents: s.min_cents, fee_cents: s.fee_cents, comforter_cents: s.comforter_cents }, plans: s.plans, cards: p.cards,
          waive: p.freeSpots > 0, planDays: 6, windows: WINDOWS,
          cities: Object.fromEntries(Object.entries(CITIES).map(([id, c]) => [id, { ...c, days: (p.days[id] ?? []).map((d) => ({ d, label: shortDate(d), long: longDate(d), times: timesOn(s, d) })) }])),
        }}
      />
    </Page>
  );
};

