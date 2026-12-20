// The one place prices are worked out. The server and the browser both import
// this file, so the estimate a customer sees is the total they get billed.

/**
 * @typedef {{ rate_cents: number, min_cents: number, fee_cents: number }} Rates
 * @typedef {{ id: string, name: string, price_cents: number, included_lb: number }} Plan
 * @typedef {{ label: string, cents: number }} Line
 */

/** @param {number} cents */
export function money(cents) {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

/** Whole dollars when there are no cents: $49, but $2.25. @param {number} cents */
export function price(cents) {
  return cents % 100 === 0 ? `$${cents / 100}` : money(cents);
}

/** @param {number} lb */
export function pounds(lb) {
  return `${Number(lb.toFixed(1))} lb`;
}

/**
 * Wash and fold by the pound, never less than the minimum, plus the trip fee.
 * @param {number} lb
 * @param {Rates} rates
 * @param {{ feeWaived?: boolean }} [opts]
 */
export function oneOff(lb, rates, opts = {}) {
  const byWeight = Math.round(lb * rates.rate_cents);
  const atMinimum = byWeight < rates.min_cents;
  const wash = atMinimum ? rates.min_cents : byWeight;
  const fee = opts.feeWaived ? 0 : rates.fee_cents;
  return { wash, fee, atMinimum, total: wash + fee };
}

/**
 * One week on a plan. Pounds over the plan are charged at the normal rate.
 * @param {number} lb
 * @param {{ price_cents: number, included_lb: number }} plan
 * @param {number} rate_cents
 */
export function planWeek(lb, plan, rate_cents) {
  const extraLb = Math.max(0, Math.round((lb - plan.included_lb) * 10) / 10);
  const extra = Math.round(extraLb * rate_cents);
  return { extraLb, extra, total: plan.price_cents + extra };
}

/**
 * The cheapest plan for a given weight.
 * @param {number} lb
 * @param {Plan[]} plans
 * @param {number} rate_cents
 */
export function bestPlan(lb, plans, rate_cents) {
  return plans.reduce((best, p) =>
    planWeek(lb, p, rate_cents).total < planWeek(lb, best, rate_cents).total ? p : best,
  );
}
