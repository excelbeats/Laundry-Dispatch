import { bestPlan, money, oneOff, planWeek } from "./pricing.js";

const $ = (id) => document.getElementById(id);
const rates = JSON.parse($("rates").textContent);
const slider = $("lb");

function weigh() {
  const lb = Number(slider.value);
  const q = oneOff(lb, rates);
  const plan = bestPlan(lb, rates.plans, rates.rate_cents);
  const week = planWeek(lb, plan, rates.rate_cents);
  const loads = Math.max(1, Math.round(lb / 10));
  $("scale").style.setProperty("--lb", lb);
  slider.style.setProperty("--fill", `${((lb - slider.min) / (slider.max - slider.min)) * 100}%`);
  slider.setAttribute("aria-valuetext", `${lb} pounds`);
  $("lb-out").innerHTML = `${lb} lb <small>about ${loads} load${loads === 1 ? "" : "s"}</small>`;
  $("t-wash-label").textContent = q.atMinimum ? "Wash and fold, minimum" : `Wash and fold, ${lb} lb`;
  $("t-wash").textContent = money(q.wash);
  $("t-total").textContent = money(q.total);
  $("t-plan").textContent = plan.name;
  $("t-week").textContent = `${money(week.total)} a week`;
  $("book-one").href = `/book?plan=one-off&lb=${lb}`;
  $("book-plan").href = `/book?plan=${plan.id}&lb=${lb}`;
}
slider.addEventListener("input", weigh);
weigh();

const says = $("zip-says");
$("zip-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const zip = $("zip").value.trim();
  const city = rates.zips[zip];
  document.querySelectorAll("[data-zip]").forEach((el) => el.classList.toggle("zip-on", el.dataset.zip === zip));
  says.replaceChildren();
  if (!city) {
    says.textContent = `We don't pick up in ${zip} yet. Right now it's Whittier and La Habra only.`;
    return;
  }
  const link = Object.assign(document.createElement("a"), { href: `/book?zip=${zip}`, textContent: "Book a pickup" });
  says.append(`Yes, we pick up in ${zip}, ${city}. `, link);
});
