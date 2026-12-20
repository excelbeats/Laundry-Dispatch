import type { Env } from "../env.ts";

type Params = { [key: string]: string | number | boolean | undefined | null | Params | (Params | string)[] };

/** Cards, with Apple Pay and Google Pay. Pay-later brands cost more per sale and bank debits take days to clear. */
const CARDS_ONLY = { payment_method_types: ["card"], wallet_options: { link: { display: "never" } } };

/** Stripe is on once a key is set. A test key never works on the live site, so nobody can "pay" with a fake card. */
export function stripeOn(env: Env): boolean {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) return false;
  const live = env.SITE_URL.startsWith("https://");
  return !(live && /_test_/.test(key));
}

function encode(params: Params, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === "string" ? out.append(`${key}[${i}]`, item) : encode(item, `${key}[${i}]`, out)));
    else if (typeof v === "object") encode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export class StripeError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
  /** Stripe gave a clear no. Anything else (timeouts, busy, their outage) might still have gone through. */
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 409 && this.status !== 429;
  }
}

async function call<T>(env: Env, method: "GET" | "POST" | "DELETE", path: string, params: Params = {}, idempotencyKey?: string): Promise<T> {
  const body = encode(params);
  const query = method === "GET" && [...body].length ? `?${body}` : "";
  const res = await fetch(`https://api.stripe.com/v1/${path}${query}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Stripe-Version": "2024-06-20",
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: method === "POST" ? body : undefined,
  });
  const data = (await res.json()) as T & { error?: { message?: string; code?: string } };
  if (!res.ok) throw new StripeError(data.error?.message ?? `Stripe returned ${res.status}`, data.error?.code ?? String(res.status), res.status);
  return data;
}

export interface CheckoutSession {
  id: string;
  url: string | null;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  amount_total: number;
  customer: string | null;
  subscription: string | null;
  payment_intent: string | null;
}
interface StripeSubscription {
  id: string;
  status: string;
  cancel_at_period_end: boolean;
  current_period_end: number;
}

export const expireSession = (env: Env, id: string) => call<CheckoutSession>(env, "POST", `checkout/sessions/${id}/expire`);
export const getSession = (env: Env, id: string) => call<CheckoutSession>(env, "GET", `checkout/sessions/${id}`);

export function createPayment(env: Env, o: { token: string; number: number; cents: number; description: string; email: string }) {
  return call<CheckoutSession>(env, "POST", "checkout/sessions", {
    mode: "payment",
    ...CARDS_ONLY,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: o.cents,
          product_data: { name: `Laundry, ticket ${o.number}`, description: o.description },
        },
      },
    ],
    ...(o.email ? { customer_email: o.email } : {}),
    client_reference_id: o.token,
    metadata: { order: o.token },
    success_url: `${env.SITE_URL}/t/${o.token}`,
    cancel_url: `${env.SITE_URL}/t/${o.token}`,
  });
}

/** Stripe's page for saving a card without charging it. */
export const createCardPage = (env: Env, o: { token: string; email: string }) =>
  call<CheckoutSession>(env, "POST", "checkout/sessions", {
    mode: "setup",
    ...CARDS_ONLY,
    customer_creation: "always",
    ...(o.email ? { customer_email: o.email } : {}),
    client_reference_id: o.token,
    metadata: { order: o.token },
    setup_intent_data: { metadata: { order: o.token } },
    custom_text: { submit: { message: "Nothing is charged now. We charge this card once, after we weigh your laundry, at the prices shown when you booked." } },
    success_url: `${env.SITE_URL}/t/${o.token}`,
    cancel_url: `${env.SITE_URL}/t/${o.token}`,
  });

export interface SavedCard { id: string; customer: string; label: string }

/** The card from a finished card page, or null while they haven't added one. */
export async function cardFrom(env: Env, session: string): Promise<SavedCard | null> {
  const s = await call<CheckoutSession & { setup_intent: { payment_method: { id: string; card?: { brand: string; last4: string } } | null } | null }>(
    env, "GET", `checkout/sessions/${session}`, { expand: ["setup_intent.payment_method"] });
  const m = s.setup_intent?.payment_method;
  if (s.status !== "complete" || !s.customer || !m) return null;
  const brand = m.card?.brand ?? "card";
  const name = { amex: "American Express", mastercard: "Mastercard", diners: "Diners Club", jcb: "JCB", unionpay: "UnionPay" }[brand] ?? brand[0]!.toUpperCase() + brand.slice(1);
  return { id: m.id, customer: s.customer, label: `${name} ending ${m.card?.last4 ?? ""}`.trim() };
}

/** Charges a saved card while the customer isn't there. The same `once` never charges twice. */
export interface Payment { id: string; status: string; metadata: Record<string, string> }
export const chargeCard = (env: Env, o: { customer: string; card: string; cents: number; token: string; attempt: number; description: string }, once: string) =>
  call<Payment>(env, "POST", "payment_intents", {
    amount: o.cents, currency: "usd", customer: o.customer, payment_method: o.card, payment_method_types: ["card"],
    off_session: true, confirm: true, error_on_requires_action: true, description: o.description, metadata: { order: o.token, attempt: o.attempt },
  }, once);

/** What became of an earlier attempt we never heard back about. */
export async function findCharge(env: Env, customer: string, token: string, attempt: number): Promise<Payment | null> {
  const { data } = await call<{ data: Payment[] }>(env, "GET", "payment_intents", { customer, limit: 50 });
  return data.find((p) => p.metadata.order === token && p.metadata.attempt === String(attempt)) ?? null;
}

export const refund = (env: Env, payment: string, cents: number, once: string) =>
  call<{ id: string }>(env, "POST", "refunds", { payment_intent: payment, amount: cents }, once);

export async function createPlanCheckout(
  env: Env,
  s: { token: string; name: string; cents: number; included_lb: number; email: string; customer: string | null; discount: number },
) {
  let discounts: Params[] | undefined;
  if (s.discount > 0) {
    const coupon = await call<{ id: string }>(env, "POST", "coupons", {
      amount_off: s.discount, currency: "usd", duration: "once", max_redemptions: 1, name: "Referral credit",
    });
    discounts = [{ coupon: coupon.id }];
  }
  return call<CheckoutSession>(env, "POST", "checkout/sessions", {
    mode: "subscription",
    ...CARDS_ONLY,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: s.cents,
          recurring: { interval: "week" },
          product_data: { name: `${s.name} weekly laundry plan`, description: `One pickup a week, up to ${s.included_lb} lb, delivery included` },
        },
      },
    ],
    discounts,
    ...(s.customer ? { customer: s.customer } : { customer_email: s.email }),
    client_reference_id: s.token,
    subscription_data: { metadata: { plan: s.token } },
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    success_url: `${env.SITE_URL}/plan/${s.token}`,
    cancel_url: `${env.SITE_URL}/plan/${s.token}`,
  });
}

/** Adds extra pounds to the customer's next weekly bill. */
export const addToNextBill = (env: Env, customer: string, subscription: string, cents: number, description: string) =>
  call<{ id: string }>(env, "POST", "invoiceitems", { customer, subscription, amount: cents, currency: "usd", description });

export async function removeFromNextBill(env: Env, id: string) {
  await call(env, "DELETE", `invoiceitems/${id}`);
}

/** Takes money off the customer's next weekly bill. */
export const creditNextBill = (env: Env, customer: string, cents: number, description: string, once: string) =>
  call(env, "POST", `customers/${customer}/balance_transactions`, { amount: -cents, currency: "usd", description }, once);

export const getBalance = async (env: Env, customer: string) => (await call<{ balance?: number }>(env, "GET", `customers/${customer}`)).balance ?? 0;

export const getSubscription = (env: Env, id: string) => call<StripeSubscription>(env, "GET", `subscriptions/${id}`);
export const endSubscription = (env: Env, id: string) =>
  call<StripeSubscription>(env, "POST", `subscriptions/${id}`, { cancel_at_period_end: true });
