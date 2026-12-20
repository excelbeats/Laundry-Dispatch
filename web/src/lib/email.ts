import type { Env } from "../env.ts";
import { getSettings } from "./settings.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface Mail {
  to: string;
  subject: string;
  lines: string[];
  facts?: [string, string][];
  button?: { label: string; url: string };
}
interface Extra { from?: string; replyTo?: string; footer?: string[]; stopUrl?: string }

/** The same message as a phone-friendly page and as plain text. */
export function render(m: Mail, x: Extra = {}): { html: string; text: string } {
  const p = (s: string, style = "margin:0 0 14px") => `<p style="${style}">${esc(s)}</p>`;
  const facts = m.facts?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:20px 0;border-top:2px solid #041f45;border-collapse:collapse">${m.facts
        .map(([k, v]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px dotted #bfd3f0;color:#3d5478">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px dotted #bfd3f0;text-align:right;font-weight:700">${esc(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const button = m.button
    ? `<p style="margin:24px 0"><a href="${esc(m.button.url)}" style="background:#0f6fe2;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:10px;display:inline-block">${esc(m.button.label)}</a></p>`
    : "";
  const small = "margin:0 0 6px;font-size:14px;color:#3d5478";
  const foot = x.footer || x.stopUrl
    ? `<div style="margin-top:28px;padding-top:16px;border-top:1px solid #d9e8ff">${(x.footer ?? []).map((l) => p(l, small)).join("")}${x.stopUrl ? `<p style="${small}"><a href="${esc(x.stopUrl)}" style="color:#3d5478">Stop these emails</a></p>` : ""}</div>`
    : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(m.subject)}</title></head><body style="margin:0;background:#ffffff">
<div style="font:16px/1.5 -apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;color:#041f45;max-width:520px;margin:0 auto;padding:24px 20px">
<p style="margin:0 0 22px;font-size:20px;font-weight:800;font-style:italic;letter-spacing:-.02em">Laundry <span style="color:#0f6fe2">Dispatch</span></p>
${m.lines.map((l) => p(l)).join("\n")}
${facts}${button}${foot}
</div></body></html>`;
  const text = [
    ...m.lines,
    ...(m.facts?.length ? [m.facts.map(([k, v]) => `${k}: ${v}`).join("\n")] : []),
    ...(m.button ? [`${m.button.label}: ${m.button.url}`] : []),
    ...(x.footer ?? []),
    ...(x.stopUrl ? [`Stop these emails: ${x.stopUrl}`] : []),
  ].join("\n\n");
  return { html, text };
}

/** A failure is logged and reported back, never shown to a customer. */
export async function sendMail(env: Env, m: Mail, x: Extra = {}): Promise<boolean> {
  try {
    await env.EMAIL.send({
      to: m.to, subject: m.subject, ...render(m, x),
      from: { email: x.from ?? "alerts@laundrydispatch.com", name: "Laundry Dispatch" },
      ...(x.replyTo ? { replyTo: x.replyTo } : {}),
      ...(x.stopUrl ? { headers: { "List-Unsubscribe": `<${x.stopUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    });
    return true;
  } catch (e) {
    console.error("email failed", m.subject, e);
    return false;
  }
}

/** Tells everyone on the alert list in Settings. Only people who can sign in get a link to the board. */
export async function alertOwner(env: Env, subject: string, lines: string[], { path = "/dispatch", approve = false } = {}) {
  try {
    const { alert_emails } = await getSettings(env.DB);
    const staff = (await env.DB.prepare("SELECT email FROM staff").all<{ email: string }>()).results.map((s) => s.email);
    // Someone who can't open the board may still be a driver who can approve the booking from their route.
    const approvers = approve ? (await env.DB.prepare("SELECT email, token FROM drivers WHERE active = 1 AND can_approve = 1").all<{ email: string; token: string }>()).results : [];
    const button = (to: string) => {
      if (to === env.ALERT_EMAIL || staff.includes(to)) return { label: "Open the dispatch board", url: env.SITE_URL + path };
      const driver = approvers.find((d) => d.email === to);
      return driver && { label: "Approve it on your route", url: `${env.SITE_URL}/run/${driver.token}` };
    };
    await Promise.all((alert_emails.length ? alert_emails : [env.ALERT_EMAIL]).map((to) =>
      sendMail(env, { to, subject, lines, button: button(to) })));
  } catch (e) {
    console.error("alert failed", subject, e);
  }
}
