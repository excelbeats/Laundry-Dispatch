import type { Child } from "hono/jsx";
import { money, type Line } from "../../public/js/pricing.js";

/** The paper ticket used for estimates, orders and the board. */
export const Ticket = (p: { id?: string; number?: string; stamp?: string; title: string; class?: string; children?: Child }) => (
  <div class={`ticket ${p.class ?? ""}`} id={p.id}>
    <div class="ticket-head">
      <span class="ticket-title">{p.title}</span>
      {p.number && <span class="serial">No. {p.number}</span>}
      {p.stamp && <span class="serial">{p.stamp}</span>}
    </div>
    {p.children}
  </div>
);

export const Lines = ({ lines, total, totalLabel = "Total" }: { lines: Line[]; total: number; totalLabel?: string }) => (
  <dl class="lines">
    {lines.map((l) => (
      <div>
        <dt>{l.label}</dt>
        <dd>{money(l.cents)}</dd>
      </div>
    ))}
    <div class="lines-total">
      <dt>{totalLabel}</dt>
      <dd>{money(total)}</dd>
    </div>
  </dl>
);

export const Notice = ({ kind = "info", children }: { kind?: "info" | "bad" | "good"; children?: Child }) => (
  <p class={`notice notice-${kind}`} role={kind === "bad" ? "alert" : "status"}>{children}</p>
);
