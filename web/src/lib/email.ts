import type { Env } from "../env.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Plain, phone-friendly email. A failure is logged, never shown to a customer. */
export async function sendMail(env: Env, to: string, subject: string, lines: string[], button?: { label: string; url: string }) {
  const html = `<div style="font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#041f45;max-width:520px">
${lines.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join("\n")}
${button ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="background:#0f6fe2;color:#fff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:8px;display:inline-block">${esc(button.label)}</a></p>` : ""}
</div>`;
  const text = [...lines, ...(button ? [`${button.label}: ${button.url}`] : [])].join("\n\n");
  try {
    await env.EMAIL.send({ to, from: { email: "alerts@laundrydispatch.com", name: "Laundry Dispatch" }, subject, html, text });
    return true;
  } catch (e) {
    console.error("email failed", subject, e);
    return false;
  }
}

export const alertOwner = (env: Env, subject: string, lines: string[], path = "/dispatch") =>
  sendMail(env, env.ALERT_EMAIL, subject, lines, { label: "Open the dispatch board", url: env.SITE_URL + path });
