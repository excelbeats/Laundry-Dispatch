import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { App, Env, Staff } from "../env.ts";
import { sha256, token } from "./ids.ts";

type C = Context<App>;
const COOKIE = "ld_dispatch";
const DAYS = 30;

export async function currentStaff(c: C): Promise<Staff | null> {
  const t = getCookie(c, COOKIE);
  if (!t) return null;
  return c.env.DB
    .prepare("SELECT s.* FROM sessions x JOIN staff s ON s.id = x.staff_id WHERE x.token_hash = ? AND x.expires_at > datetime('now')")
    .bind(await sha256(t))
    .first<Staff>();
}

export async function signIn(c: C, staffId: number) {
  const t = token(32);
  await c.env.DB.prepare(`INSERT INTO sessions (token_hash, staff_id, expires_at) VALUES (?, ?, datetime('now', '+${DAYS} days'))`).bind(await sha256(t), staffId).run();
  setCookie(c, COOKIE, t, { path: "/", httpOnly: true, secure: new URL(c.req.url).protocol === "https:", sameSite: "Lax", maxAge: DAYS * 86400 });
}

export async function signOut(c: C) {
  const t = getCookie(c, COOKIE);
  if (t) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(t)).run();
  deleteCookie(c, COOKIE, { path: "/" });
}

/** A one-time link for choosing a password. */
export async function passwordLink(env: Env, staffId: number, hours: number): Promise<string> {
  const t = token(32);
  await env.DB.prepare(`INSERT INTO staff_links (token_hash, staff_id, expires_at) VALUES (?, ?, datetime('now', '+${hours} hours'))`).bind(await sha256(t), staffId).run();
  return `${env.SITE_URL}/dispatch/password/${t}`;
}

export const staffForLink = async (env: Env, t: string) =>
  env.DB
    .prepare("SELECT s.* FROM staff_links l JOIN staff s ON s.id = l.staff_id WHERE l.token_hash = ? AND l.expires_at > datetime('now')")
    .bind(await sha256(t))
    .first<Staff>();
