// Confirms anything that can't be undone with one tap, and stops double submits.
document.addEventListener("submit", (e) => {
  const form = e.target;
  if (form.dataset.ask && !confirm(form.dataset.ask)) return e.preventDefault();
  setTimeout(() => form.querySelectorAll("button").forEach((b) => (b.disabled = true)));
});
addEventListener("pageshow", (e) => {
  if (e.persisted) document.querySelectorAll("button:disabled").forEach((b) => (b.disabled = false));
});
