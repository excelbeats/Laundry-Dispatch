# Laundry Dispatch website

Pickup, wash, fold and delivery for Whittier and La Habra. Customers book on the site, the dispatcher runs the day
from `/dispatch`, and drivers open a private route link. No accounts for customers or drivers.

Runs on one Cloudflare Worker with a D1 database. Pages are rendered on the server with Hono; there is no front-end build.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local site on http://localhost:4369 with its own local database |
| `npm run db:local` | Creates or updates the local tables |
| `npm test` | Pricing, billing, route-day and address rules |
| `npm run db:live` | Applies new files in `migrations/` to the live database |
| `npm run deploy` | Type check, tests, then publish to laundrydispatch.com |

For card payments locally, put a Stripe **test** key in `.dev.vars` as `STRIPE_SECRET_KEY` with `SITE_URL=http://localhost:4369`.
The live key is set once with `npx wrangler secret put STRIPE_SECRET_KEY`. A test key is refused on the live site.

## Where things are

- `src/index.tsx`: every route, and the job that runs every 10 minutes
- `src/lib/store.ts`: orders, plans, billing and payments. `stripe.ts` holds the calls to Stripe
- `src/lib/settings.ts`: default prices, plans and route days. The dispatcher changes them in Settings, which wins over these
- `src/views/`: pages. `public/js/pricing.js` is shared by the site and the server, so quotes and bills always match

## How money moves

- **One-off washes:** booking saves a card with Stripe (nothing is charged). Entering the weight shows the total, and one tap
  charges the card and emails the receipt. Drivers can do this from their route link, up to double what the customer expected.
- **Declined:** the customer gets a link to pay with another card, the owner gets an alert, and the board offers "Try the card again".
- **Wrong weight:** correcting a paid ticket downward refunds the difference. A paid total never goes up.
- **Comforters:** a price each (Settings), counted at the weigh-in and never weighed. They count toward the minimum, and on a plan they go on the next bill.
- **Weekly plans:** Stripe bills the card every week, and extra pounds go on the next bill.
- A saved card is reused only on the device that saved it. Knowing someone's phone number never reaches their card.
- With no Stripe key set, none of this shows, and customers are told we'll text them how to pay.

## Alerts

- **The people in Settings > Alerts** get an email about every new booking, plan request, cancellation, declined card and odd weight.
  If the list is empty, alerts go to `ALERT_EMAIL`. Only people who can sign in get a link to the board in it.
- **Drivers who can approve bookings** (a tick box on the Drivers page) see new bookings on their route link, with an Approve button that also puts the pickup on their route. Plan requests are still approved on the board.
- **Drivers with an email** hear when a stop is added to their route, moved or dropped, whoever caused it. Giving a driver a whole day is one email.
  Drivers without an email are texted by hand from the Drivers page.

## Emails

Cloudflare Email Sending delivers them from `orders@laundrydispatch.com`, and replies go to `CONTACT_EMAIL`. The wording is in
`src/lib/letters.ts`. Each update is sent once, recorded in the `emails` table. People who stop them are in `email_off`.

## Good to know

- There is no Stripe webhook. The site asks Stripe when a customer comes back and again every 10 minutes.
- Prices are copied onto each ticket and plan when booked, so a price change never touches existing customers.
- The domain reaches this Worker through two routes in `wrangler.jsonc`, in front of the old Cloudflare Pages project.
  Don't delete the `laundry-dispatch` Pages project until the domain's DNS records point somewhere else.
- `../expo` and `../supabase` hold the earlier app. This site doesn't use them.
