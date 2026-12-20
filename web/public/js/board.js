import "./ask.js";

// Changing a driver saves right away.
document.querySelectorAll("form[data-auto]").forEach((f) => f.addEventListener("change", () => f.submit()));

// Keep your place after an action on a long board.
const spot = sessionStorage.getItem("spot");
if (spot) {
  const [path, y] = spot.split("|");
  if (path === location.pathname) scrollTo(0, Number(y));
  sessionStorage.removeItem("spot");
}
document.addEventListener("submit", (e) => {
  if (!e.defaultPrevented) sessionStorage.setItem("spot", `${location.pathname}|${scrollY}`);
});

// Say so when something new arrives.
const seen = document.querySelector("[data-pulse]")?.dataset.pulse;
if (seen) {
  const look = async () => {
    if (document.hidden) return;
    try {
      const now = await (await fetch("/dispatch/pulse")).text();
      if (now && now !== seen) document.getElementById("fresh").hidden = false;
    } catch {
      // offline for a moment; try again next time
    }
  };
  setInterval(look, 30_000);
  document.addEventListener("visibilitychange", look);
} else if (location.pathname.startsWith("/run/")) {
  // A driver coming back to the page sees the latest stops.
  let left = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) left = Date.now();
    else if (left && Date.now() - left > 60_000) location.reload();
  });
}
