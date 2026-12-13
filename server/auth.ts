import { checkTotp } from "./extras";
import { route, sql, fail, text, json, token, sha, limit, sendEmail, membership, requireUser, APP_URL, PROD, OWNER_EMAIL, ADMIN_PATH, applyOwner, type User } from "./lib";
import { rememberInviter } from "./growth";
import { ACCOUNT_TYPES, COUNTRIES, TRIAL_DAYS } from "../shared/config";

const COOKIE = "onm_session";
export async function currentUser(req: Request): Promise<User | null> {
  const t = req.headers.get("cookie")?.match(/(?:^|;\s*)onm_session=([\w-]+)/)?.[1];
  if (!t) return null;
  const [u] = await sql`select u.*, exists(select 1 from subscriptions s where s.user_id = u.id and s.status = 'active') as auto_renew,
    exists(select 1 from subscriptions s where s.user_id = u.id and s.status = 'active' and s.created_at < u.trial_ends_at) as trial_plan
    from sessions x join users u on u.id = x.user_id where x.token_hash = ${sha(t)} and x.expires_at > now()`;
  return u && !u.suspended ? u : null;
}
export function publicSelf(u: User) {
  const { password_hash, totp_secret, ...rest } = u;
  return { ...rest, membership: membership(u) };
}
export async function startSession(userId: string) {
  const t = token();
  await sql`insert into sessions (token_hash, user_id, expires_at) values (${sha(t)}, ${userId}, now() + interval '30 days')`;
  return `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${PROD ? "; Secure" : ""}`;
}
async function makeToken(userId: string, kind: "verify" | "reset", hours: number) {
  const t = token();
  await sql`delete from tokens where user_id = ${userId} and kind = ${kind}`;
  await sql`insert into tokens values (${sha(t)}, ${userId}, ${kind}, now() + make_interval(hours => ${hours}))`;
  return t;
}
async function sendVerification(u: { id: string; email: string; full_name: string }) {
  const t = await makeToken(u.id, "verify", 48);
  await sendEmail(u.email, "Verify your ONMCONNECT email",
    `Hello ${u.full_name},\n\nConfirm your email to start your ${TRIAL_DAYS}-day free trial (no card needed):\n${APP_URL}/verify?token=${t}\n\nThis link expires in 48 hours.`);
}
const password = (v: unknown) => {
  const p = typeof v === "string" ? v : "";
  if (p.length < 10 || p.length > 200) fail(400, "Password must be at least 10 characters");
  return p;
};
function profileFields(b: any) {
  const country = text(b.country, "Country");
  if (!COUNTRIES.includes(country)) fail(400, "Choose a country from the list");
  const website = text(b.website, "Website", { required: false });
  if (website && !/^https?:\/\/[^\s"<>]+$/i.test(website)) fail(400, "Website must start with http:// or https://");
  return {
    full_name: text(b.full_name, "Full name"), company: text(b.company, "Company name", { required: false }) || null,
    phone: text(b.phone, "Phone number", { max: 40 }), country, website: website || null,
  };
}

route("POST", "/api/register", async (c) => {
  limit("reg:" + c.ip, 10, 3600);
  const b = await c.body();
  const email = text(b.email, "Email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Enter a valid email address");
  if (!(b.account_type in ACCOUNT_TYPES)) fail(400, "Choose an account type");
  const p = profileFields(b);
  if (["mineral_supplier", "mining_company", "equipment_provider"].includes(b.account_type) && !p.company) fail(400, "Company name is required for this account type");
  if (!b.accept_terms) fail(400, "Please accept the Terms and Privacy Policy");
  const hash = await Bun.password.hash(password(b.password));
  if ((await sql`select 1 from users where lower(email) = ${email}`).length) fail(409, "An account with this email already exists");
  const [u] = await sql`insert into users ${sql({ ...p, email, password_hash: hash, account_type: b.account_type })} returning *`;
  await sendVerification(u);
  await rememberInviter(u.id, b.ref);
  return json({ user: publicSelf(u) }, 201, { "set-cookie": await startSession(u.id) });
});

route("POST", "/api/verify", async (c) => {
  const b = await c.body();
  const [t] = await sql`delete from tokens where token_hash = ${sha(String(b.token))} and kind = 'verify' and expires_at > now() returning user_id`;
  if (!t) fail(400, "This verification link is invalid or has expired");
  // The trial starts once, when the email is first confirmed.
  await sql`update users set email_verified = true, trial_ends_at = coalesce(trial_ends_at, now() + make_interval(days => ${TRIAL_DAYS})) where id = ${t.user_id}`;
  const [v] = await sql`select email from users where id = ${t.user_id}`;
  if (OWNER_EMAIL && v.email.toLowerCase() === OWNER_EMAIL) await applyOwner();
  return { ok: true };
});
route("POST", "/api/verify/resend", async (c) => {
  const u = requireUser(c.user);
  limit("resend:" + u.id, 3, 3600);
  if (!u.email_verified) await sendVerification(u as any);
  return { ok: true };
});

route("POST", "/api/login", async (c) => {
  const b = await c.body();
  const email = text(b.email, "Email").toLowerCase();
  limit("login:" + c.ip, 30, 900);
  limit("login:" + email, 10, 900);
  const [u] = await sql`select * from users where lower(email) = ${email}`;
  const ok = u ? await Bun.password.verify(String(b.password ?? ""), u.password_hash) : (await Bun.password.hash("equalise-timing"), false);
  if (!ok) fail(401, "Incorrect email or password");
  if (u.suspended) fail(403, "This account is suspended. Contact support.");
  if (u.totp_on) {
    if (!b.code) return json({ need_code: true }, 200);
    limit("totp:" + u.id, 10, 900);
    if (!checkTotp(u.totp_secret, b.code)) fail(401, "That sign-in code is not right");
  }
  return json({ ok: true }, 200, { "set-cookie": await startSession(u.id) });
});
route("POST", "/api/logout", async (c) => {
  const t = c.req.headers.get("cookie")?.match(/onm_session=([\w-]+)/)?.[1];
  if (t) await sql`delete from sessions where token_hash = ${sha(t)}`;
  return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Max-Age=0` });
});
route("POST", "/api/forgot", async (c) => {
  limit("forgot:" + c.ip, 5, 3600);
  const email = text((await c.body()).email, "Email").toLowerCase();
  const [u] = await sql`select * from users where lower(email) = ${email}`;
  if (u) await sendEmail(u.email, "Reset your ONMCONNECT password",
    `Use this link within 1 hour to set a new password:\n${APP_URL}/reset?token=${await makeToken(u.id, "reset", 1)}\n\nIf you did not ask for this, ignore this email.`);
  return { ok: true }; // same answer whether or not the account exists
});
route("POST", "/api/reset", async (c) => {
  limit("reset:" + c.ip, 10, 3600);
  const b = await c.body();
  const hash = await Bun.password.hash(password(b.password));
  const [t] = await sql`delete from tokens where token_hash = ${sha(String(b.token))} and kind = 'reset' and expires_at > now() returning user_id`;
  if (!t) fail(400, "This reset link is invalid or has expired");
  await sql`update users set password_hash = ${hash} where id = ${t.user_id}`;
  await sql`delete from sessions where user_id = ${t.user_id}`;
  return { ok: true };
});

route("GET", "/api/me", async (c) => {
  if (!c.user) return { user: null };
  const [n] = await sql`select count(*)::int as n from messages m join conversations v on v.id = m.conversation_id
    where (v.user_a = ${c.user.id} or v.user_b = ${c.user.id}) and m.sender_id <> ${c.user.id} and m.read_at is null`;
  const notifications = await sql`select * from notifications where user_id = ${c.user.id} order by created_at desc limit 15`;
  const self = publicSelf(c.user);
  return { user: c.user.role === "admin" ? { ...self, admin_path: ADMIN_PATH || "admin" } : self, unread: n.n, notifications };
});
route("POST", "/api/me/notifications/read", async (c) => {
  await sql`update notifications set read = true where user_id = ${requireUser(c.user).id}`;
  return { ok: true };
});
route("PUT", "/api/me", async (c) => {
  const u = requireUser(c.user);
  const b = await c.body();
  const p = profileFields(b);
  const changedIdentity = p.company !== u.company || p.full_name !== u.full_name;
  await sql`update users set ${sql({ ...p, bio: text(b.bio, "About", { max: 2000, required: false }) || null, listed: !!b.listed })} where id = ${u.id}`;
  // A verified badge belongs to the name that was checked.
  if (changedIdentity) await sql`update users set owner_verified = false, company_verified = false where id = ${u.id}`;
  return { ok: true };
});
