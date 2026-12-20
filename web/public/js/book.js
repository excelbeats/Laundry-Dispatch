import { money, oneOff, planWeek, price, washLines } from "./pricing.js";

const $ = (id) => document.getElementById(id);
const { rates, plans, cards, waive, cities } = JSON.parse($("data").textContent);
const form = $("book");
const daysBox = $("days");
const picked = (name) => form.elements[name]?.value ?? "";
const plan = () => plans.find((p) => p.id === picked("plan"));
const bulky = () => Math.min(10, Math.max(0, Math.round(Number(form.comforters.value) || 0)));
const least = () => (!plan() && bulky() ? 0 : 1); // comforters can come on their own
const lbs = () => Math.min(500, Math.max(least(), Number(form.est_lb.value) || 0));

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

// On some days we only come after 5pm, so that is the only time offered.
const pickedDay = () => Object.values(cities).flatMap((c) => c.days).find((x) => x.d === picked("date"));
let wanted = picked("window") || "any"; // their own choice, kept while they look at other days
function showTimes() {
  const day = pickedDay();
  $("window-field").hidden = !day;
  if (!day) return;
  for (const input of form.querySelectorAll('input[name="window"]')) {
    input.closest("label").hidden = day.late && input.value !== "evening";
    input.checked = input.value === (day.late ? "evening" : wanted);
  }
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
  const day = pickedDay();
  const time = picked("window") === "any" ? "" : `, ${form.querySelector('input[name="window"]:checked').nextElementSibling.textContent.toLowerCase()}`;
  $("s-day").textContent = day ? day.long + time : "Pick a day";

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
    const q = oneOff(lb, rates, { feeWaived: waive, comforters: bulky() });
    $("s-lines").replaceChildren(
      ...washLines(lb, rates, bulky()).map((l) => row(l.label, l.cents)),
      row("Pickup and delivery", rates.fee_cents),
      ...(waive ? [row("First pickup fee waived", -rates.fee_cents)] : []),
      row("Estimated total", q.total, "lines-total"),
    );
    $("s-note").textContent = `The final total uses the real weight at ${price(rates.rate_cents)} a pound.${waive ? " The waived fee is for new customers." : ""}`;
  }
  $("lb-field").hidden = false;
  $("comforter-field").hidden = Boolean(p);
  $("comforter-plan").hidden = !p;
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
  if (e.target.name === "window" && !pickedDay()?.late) wanted = e.target.value;
  if (e.target.name === "zip" || e.target.name === "plan") showDays();
  showTimes();
  e.target.removeAttribute?.("aria-invalid");
  showTicket();
});
form.querySelectorAll("[data-step]").forEach((b) =>
  b.addEventListener("click", () => {
    const step = Number(b.dataset.step);
    if (b.parentElement.contains(form.comforters)) form.comforters.value = Math.min(10, Math.max(0, bulky() + step));
    else form.est_lb.value = Math.min(200, Math.max(least() ? 5 : 0, Math.round(Number(form.est_lb.value) || 0) + step));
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
  showTimes();
  showTicket();
});
document.querySelector('[aria-invalid="true"]')?.focus();
