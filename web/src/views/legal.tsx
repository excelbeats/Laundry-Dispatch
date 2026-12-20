import { price } from "../../public/js/pricing.js";
import { Contact, Page, type SiteInfo } from "./layout.tsx";

const UPDATED = "December 20, 2026";

export const Terms = ({ site, cards }: { site: SiteInfo; cards: boolean }) => {
  const s = site.settings;
  return (
    <Page site={site} path="/terms" title="Terms | Laundry Dispatch" description="How booking, pricing, weekly plans and cancellations work at Laundry Dispatch.">
      <div class="wrap narrow prose">
        <h1>Terms</h1>
        <p class="lead-d">Last updated {UPDATED}. These are the terms for using Laundry Dispatch in Whittier and La Habra, California.</p>
        <h2>Booking</h2>
        <p>A booking is a request until we confirm it by text or email. We may need to suggest another day. Someone doesn't have to be home for pickup if you tell us where the bag will be.</p>
        <h2>One-off prices</h2>
        <p>Wash and fold is {price(s.rate_cents)} a pound with a {price(s.min_cents)} minimum, plus {price(s.fee_cents)} per order for pickup and delivery. Comforters are {price(s.comforter_cents)} each instead of by the pound, and count toward the minimum. We count them when we weigh your laundry. Any total shown before we weigh your laundry is an estimate. The final total uses the weight on our scale. You keep the prices shown when you booked, even if ours change later.</p>
        {cards && (
          <>
            <h2>Paying for a one-off wash</h2>
            <p>You save a card when you book. By ticking the box on the booking form, you agree that we charge that card once for that order, after we weigh your laundry. The amount is the final total worked out with the prices above, less any discount or credit on your ticket. We email you a receipt with the weight and the amount. If you cancel before we collect your laundry, nothing is charged.</p>
            <p>If the card is declined, we send you a link to pay with another one. If we got the weight wrong, we correct your ticket and refund the difference to your card.</p>
          </>
        )}
        <h2>Weekly plans</h2>
        <p>A plan covers one pickup a week up to the pounds listed for that plan, with delivery included. Pounds over the plan are charged at {price(s.rate_cents)} a pound on your next bill. Comforters aren't part of your pounds. They are {price(s.comforter_cents)} each, also on your next bill. Unused pounds don't carry over.</p>
        <p>Plans renew every week and your card is charged every week until you cancel. You can cancel online from your plan page at any time. Your plan then runs to the end of the week you've paid for, and you aren't charged again. If you skip a week by the day before pickup, we take that week off your next bill. We'll tell you before any change to the price of your plan.</p>
        <h2>Cancelling a pickup</h2>
        <p>You can cancel a one-off pickup for free from your ticket page any time before we collect it.</p>
        <h2>What to send us</h2>
        <p>We do wash and fold only. Please leave out anything marked dry clean only, and anything that could harm other items or the machines. Empty the pockets. Tell us about allergies, sensitive skin, and any item that needs special care.</p>
        <h2>If something goes wrong</h2>
        <p>If anything is missing, damaged or not clean, tell us as soon as you notice and send a photo if you can. We'll look into it and work out a fix with you directly.</p>
        <h2>Referral credit</h2>
        <p>A referral code takes {price(s.referral_cents)} off a new customer's first order. The person who shared it gets {price(s.referral_cents)} in credit after that order is paid. Credit has no cash value.</p>
        <h2>Contact</h2>
        <p><Contact site={site} />.</p>
      </div>
    </Page>
  );
};

export const Privacy = ({ site, cards }: { site: SiteInfo; cards: boolean }) => (
  <Page site={site} path="/privacy" title="Privacy | Laundry Dispatch" description="What Laundry Dispatch collects, why, and who sees it.">
    <div class="wrap narrow prose">
      <h1>Privacy</h1>
      <p class="lead-d">Last updated {UPDATED}. We collect what we need to pick up, wash and return your laundry, and nothing else.</p>
      <h2>What we collect</h2>
      <p>When you book, we keep your name, mobile number, address, email if you give one, laundry preferences and notes, and the history of your orders. Notes can include things like gate codes or allergies, so only share what we need.</p>
      <h2>How we use it</h2>
      <p>We use it to schedule and complete your orders, text or email you about them, take payment, and fix problems. Every update email has a link to stop them. We don't send marketing texts or emails, and we don't sell or share your information for advertising.</p>
      <h2>Who sees it</h2>
      <p>The people who run Laundry Dispatch see your orders, and get an email when you book. The driver for your stop sees your name, number, address and pickup notes. Cloudflare hosts this site and its database and delivers our emails. {cards ? "Stripe stores your card and handles the payment. We never see your full card number, only the brand and last four digits." : "If you pay by card, Stripe handles the payment and we never see your full card number."} We may also share information if the law requires it.</p>
      <h2>Your ticket link</h2>
      <p>Your ticket page opens with a private link and no password. Anyone with that link can see that order, so share it only with people you trust.</p>
      <h2>Cookies and tracking</h2>
      <p>This site doesn't use advertising or analytics cookies.{cards && " One cookie remembers your last booking on this device, so you can use the same card next time."} Because we don't track you across other sites, we treat visitors the same whether or not their browser sends a Do Not Track signal.</p>
      <h2>Your choices</h2>
      <p>Ask us any time to see, correct or delete your information. We may need to keep payment records for taxes. This site isn't meant for children under 13.</p>
      <h2>Changes and contact</h2>
      <p>If this policy changes, we'll update the date at the top of this page. Questions? <Contact site={site} />.</p>
    </div>
  </Page>
);
