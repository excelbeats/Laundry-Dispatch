import { money, oneOff, planWeek, price } from "./pricing.js";

const $ = (id) => document.getElementById(id);
const { rates, plans, cards, waive, cities } = JSON.parse($("data").textContent);
const form = $("book");
const daysBox = $("days");
const picked = (name) => form.elements[name]?.value ?? "";
const plan = () => plans.find((p) => p.id === picked("plan"));
const lbs = () => Math.min(500, Math.max(1, Number(form.est_lb.value) || 1));

const city = () => Object.values(cities).find((c) => c.zips.includes(form.zip.value.trim()));

// A plan is billed weekly from the day it starts, so its first pickup is within the first week.
function showDays() {
  const c = city();
  const zip = form.zip.value.trim();
  $("zip-hint").textContent = c ? `We pick up in ${c.name}.` : zip.length === 5 ? "We only serve Whittier and La Habra right now." : "";
  const limit = new Date();
  limit.setDate(limit.getDate() + 6);
  const cut = limit.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const days = c ? (plan() ? c.days.filter((x) => x.d <= cut) : c.days) : [];
  const keep = picked("date") || daysBox.dataset.picked;
  daysBox.replaceChildren(
    ...days.map((x) => {
      const label = document.createElement("label");
      label.className = "pill";
      const input = Object.assign(document.createElement("input"), { type: "radio", name: "date", value: x.d, checked: x.d === keep });
      const span = document.createElement("span");
      span.textContent = x.label;
      label.append(input, span);
      return label;
    }),
  );
  $("day-hint").textContent = !c
    ? "Enter your ZIP code to see open days."
    : !days.length
      ? "Every day is full right now. Try again in a day or two."
      : plan()
        ? "This is your first pickup. After that we come the same day every week."
        : "";
}

const row = (label, cents, cls = "") => {
  const div = document.createElement("div");
  div.className = cls;
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = label;
  dd.textContent = money(cents);
  div.append(dt, dd);
  return div;
};

function showTicket() {
  const p = plan();
  const lb = lbs();
  $("s-plan").textContent = p ? `${p.name}, every week` : "One-off wash";
  $("s-city").textContent = city()?.name ?? "Enter your ZIP";
  $("s-det").textContent = picked("detergent") === "fragrance-free" ? "Fragrance-free" : "Scented";
  const day = Object.values(cities).flatMap((c) => c.days).find((x) => x.d === picked("date"));
  $("s-day").textContent = day ? day.long : "Pick a day";

  if (p) {
    const w = planWeek(lb, p, rates.rate_cents);
    $("s-lines").replaceChildren(
      row(`${p.name} plan, up to ${p.included_lb} lb`, p.price_cents),
      ...(w.extra ? [row(`${w.extraLb} lb over your plan`, w.extra)] : []),
      row("Each week", w.total, "lines-total"),
    );
    $("s-note").textContent = w.extra
      ? "You only pay for extra pounds in weeks you go over."
      : "Same price every week, as long as you stay within your pounds.";
  } else {
    const q = oneOff(lb, rates, { feeWaived: waive });
    $("s-lines").replaceChildren(
      row(q.atMinimum ? "Wash and fold, minimum" : `Wash and fold, ${lb} lb`, q.wash),
      row("Pickup and delivery", rates.fee_cents),
      ...(waive ? [row("First pickup fee waived", -rates.fee_cents)] : []),
      row("Estimated total", q.total, "lines-total"),
    );
    $("s-note").textContent = `The final total uses the real weight at ${price(rates.rate_cents)} a pound.${waive ? " The waived fee is for new customers." : ""}`;
  }
  $("lb-field").hidden = false;
  const addsCard = cards && !p && picked("card") !== "saved";
  if (cards) $("card-box").hidden = Boolean(p);
  $("submit").textContent = p ? `Request the ${p.name} plan` : addsCard ? "Continue to add your card" : "Request pickup";
  $("email-opt").textContent = !cards ? "Optional, for updates and your receipt" : p ? "For updates and your weekly receipts" : "For updates and your receipt";
  $("submit-hint").textContent = p
    ? `Nothing is charged today. We check the route, then send you ${cards ? "a link to pay and start" : "a message to set up payment"}.`
    : cards
      ? `Nothing is charged today.${addsCard ? " You add your card on the next page, with Stripe." : ""}`
      : "Nothing is charged today. You pay after we weigh it.";
}

form.addEventListener("input", (e) => {
  if (e.target.name === "zip" || e.target.name === "plan") showDays();
  e.target.removeAttribute?.("aria-invalid");
  showTicket();
});
form.querySelectorAll("[data-step]").forEach((b) =>
  b.addEventListener("click", () => {
    form.est_lb.value = Math.min(200, Math.max(5, Math.round(lbs()) + Number(b.dataset.step)));
    showTicket();
  }),
);
form.addEventListener("submit", () => {
  $("submit").disabled = true;
  $("submit").textContent = "Sending…";
});
// Coming back with the browser's back button should leave the form usable.
addEventListener("pageshow", () => {
  $("submit").disabled = !Object.values(cities).some((c) => c.days.length);
  showDays();
  showTicket();
});
document.querySelector('[aria-invalid="true"]')?.focus();
