import { SQL, S3Client } from "bun";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash, randomBytes } from "node:crypto";

export const env = process.env;
export const PROD = env.NODE_ENV === "production";
export const APP_URL = (env.APP_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, "");
export const DATA_DIR = resolve(env.DATA_DIR || "data");
export const HIDE_LAPSED = env.HIDE_LAPSED_LISTINGS !== "false";
/** The one person allowed to administer the site. When set, nobody else can hold the admin role. */
export const OWNER_EMAIL = (env.OWNER_EMAIL || "").trim().toLowerCase();
// The secret address of the admin area, and the key for the one-time owner sign-up.
const door = (env.ADMIN_PATH || "").trim().replace(/^\/+|\/+$/g, "");
export const ADMIN_PATH = /^[a-z0-9-]{8,60}$/.test(door) ? door : "";
export const ADMIN_SETUP_KEY = (env.ADMIN_SETUP_KEY || "").length >= 16 ? env.ADMIN_SETUP_KEY! : "";
export async function applyOwner() {
  if (!OWNER_EMAIL) return;
  await sql`update users set role = 'user' where role = 'admin' and lower(email) <> ${OWNER_EMAIL}`;
  // A verified email is the proof of ownership: registering the address is not enough.
  await sql`update users set role = 'admin' where lower(email) = ${OWNER_EMAIL} and email_verified`;
}
export const GRACE_DAYS = 3; // for auto-renewing plans, while the provider collects the renewal

export const sql = new SQL(env.DATABASE_URL || "postgres://postgres@127.0.0.1:5432/onm");

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export const fail = (status: number, message: string): never => { throw new HttpError(status, message); };
export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = (n = 32) => randomBytes(n).toString("base64url");
export const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
export const needId = (s: unknown) => (isId(s) ? s : fail(404, "Not found"));

export function text(v: unknown, label: string, { max = 200, required = true } = {}): string {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  if (!s && required) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
}

// ---------- file storage: local disk, or any S3-compatible bucket (including Supabase Storage) ----------
const s3 = env.S3_BUCKET ? new S3Client({
  bucket: env.S3_BUCKET, endpoint: env.S3_ENDPOINT, region: env.S3_REGION,
  accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY,
}) : null;
if (!s3) mkdirSync(join(DATA_DIR, "uploads"), { recursive: true });
export const storage = {
  async put(key: string, data: Uint8Array, type: string) {
    if (s3) await s3.write(key, data, { type }); else await Bun.write(join(DATA_DIR, "uploads", key), data);
  },
  get(key: string): Blob { return s3 ? (s3.file(key) as unknown as Blob) : Bun.file(join(DATA_DIR, "uploads", key)); },
  async remove(key: string) {
    try { if (s3) await s3.delete(key); else await Bun.file(join(DATA_DIR, "uploads", key)).delete(); } catch {}
  },
};

// ---------- email (queued in the database, delivered through Resend) ----------
export async function sendEmail(to: string, subject: string, body: string) {
  await sql`insert into emails (to_addr, subject, body) values (${to}, ${subject}, ${body})`;
  flushEmails().catch((e) => console.error("email", e.message));
}
let flushing = false, again = false;
export async function flushEmails() {
  if (flushing) { again = true; return; } // a run is already sending: it will look at the queue once more
  flushing = true;
  try { do {
    again = false;
    const rows = await sql`select * from emails where sent_at is null and attempts < 5 order by created_at limit 500`;
    for (const m of rows) {
      if (!env.RESEND_API_KEY) {
        if (!PROD) console.log(`\n--- email to ${m.to_addr}: ${m.subject}\n${m.body}\n---`);
        else { console.warn("RESEND_API_KEY not set: email left in queue"); break; }
        await sql`update emails set sent_at = now() where id = ${m.id}`;
        continue;
      }
      const r = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
        method: "POST",
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ from: env.EMAIL_FROM || "ONMCONNECT <no-reply@example.com>", to: [m.to_addr], subject: m.subject, text: m.body }),
      });
      if (r.ok) await sql`update emails set sent_at = now() where id = ${m.id}`;
      else await sql`update emails set attempts = attempts + 1, error = ${(await r.text()).slice(0, 500)} where id = ${m.id}`;
    }
  } while (again); } finally { flushing = false; }
}

// ---------- realtime + notifications ----------
let publisher: (userId: string, payload: unknown) => void = () => {};
export const setPublisher = (fn: typeof publisher) => (publisher = fn);
export const push = (userId: string, payload: unknown) => publisher(userId, payload);
export async function notify(userId: string, body: string, link: string) {
  await sql`insert into notifications (user_id, body, link) values (${userId}, ${body}, ${link})`;
  push(userId, { type: "notification", body, link });
}

// ---------- membership: the single rule everything else uses ----------
export type User = Record<string, any>;
export function membership(u: User) {
  const now = Date.now();
  const trial = u.trial_ends_at ? new Date(u.trial_ends_at).getTime() : 0;
  const paid = u.paid_until ? new Date(u.paid_until).getTime() : 0;
  const grace = u.auto_renew ? GRACE_DAYS * 864e5 : 0;
  const state = paid && paid + grace > now ? "active" : trial && trial + (u.trial_plan && !paid ? GRACE_DAYS * 864e5 : 0) > now ? "trial" : !u.email_verified ? "unverified" : "expired";
  const active = u.role === "admin" || (u.email_verified && !u.suspended && (state === "active" || state === "trial"));
  return { state: state as string, active: !!active, trial_ends_at: u.trial_ends_at, paid_until: u.paid_until, auto_renew: !!u.auto_renew };
}
export const requireUser = (u: User | null) => u ?? fail(401, "Please sign in");
export const requireMember = (u: User | null) => {
  const user = requireUser(u);
  if (!user.email_verified) fail(403, "Please verify your email address first");
  if (!membership(user).active) fail(402, "An active membership is required for this");
  return user;
};
export const requireAdmin = (u: User | null) => (u?.role === "admin" ? u : fail(404, "Not found"));

// ---------- rate limiting (per server instance) ----------
const hits = new Map<string, { n: number; reset: number }>();
export function limit(key: string, max: number, seconds: number) {
  const now = Date.now();
  if (hits.size > 50000) hits.clear();
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + seconds * 1000 }); return; }
  if (++h.n > max) fail(429, "Too many attempts. Please wait and try again.");
}

export type Ctx = { req: Request; url: URL; user: User | null; params: string[]; ip: string; body: () => Promise<any>; };
type Handler = (c: Ctx) => unknown;
export const routes: { method: string; re: RegExp; fn: Handler }[] = [];
export function route(method: string, path: string, fn: Handler) {
  routes.push({ method, re: new RegExp("^" + path.replace(/:\w+/g, "([^/]+)") + "$"), fn });
}
