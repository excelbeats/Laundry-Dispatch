export interface Env {
  DB: D1Database;
  EMAIL: SendEmail;
  LIMIT_LOGIN: RateLimit;
  LIMIT_BOOK: RateLimit;
  SITE_URL: string;
  CONTACT_EMAIL: string;
  ALERT_EMAIL: string;
  OWNER_EMAIL: string;
  STRIPE_SECRET_KEY?: string;
}

export interface Staff { id: number; email: string; name: string; password_hash: string | null }
export type App = { Bindings: Env; Variables: { staff: Staff } };
