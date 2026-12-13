// Referral rewards and saved-search email alerts.
import { randomInt } from "node:crypto";
import { route, sql, fail, limit, requireUser, needId, sendEmail, notify, APP_URL } from "./lib";
import { search } from "./listings";
import { KINDS, type Kind } from "../shared/config";

export const REWARD_DAYS = 30, MAX_REWARDS = 12, MAX_SEARCHES = 10;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alike characters

async function codeFor(userId: string) {
  const [u] = await sql`select referral_code from users where id = ${userId}`;
  if (u?.referral_code) return u.referral_code as string;
  for (;;) {
    const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const [done] = await sql`update users set referral_code = ${code} where id = ${userId} and referral_code is null returning referral_code`;
    if (done) return code;
    const [again] = await sql`select referral_code from users where id = ${userId}`;
    if (again?.referral_code) return again.referral_code as string;
  }
}

/** Called at sign-up. A code that does not exist is ignored without saying so. */
export async function rememberInviter(newUserId: string, code: unknown) {
  const c = typeof code === "string" ? code.trim().toUpperCase().slice(0, 12) : "";
  if (!c) return;
  const [r] = await sql`select id from users where referral_code = ${c} and id <> ${newUserId} and not suspended`;
  if (r) await sql`insert into referrals (referred, referrer) values (${newUserId}, ${r.id}) on conflict do nothing`;
}

/** The inviter earns free days once, when the member they invited first pays in full. */
export async function rewardInviter(paidUserId: string) {
  const [r] = await sql`update referrals set rewarded_at = now()
    where referred = ${paidUserId} and rewarded_at is null
      and (select count(*) from referrals x where x.referrer = referrals.referrer and x.rewarded_at is not null) < ${MAX_REWARDS}
      and exists (select 1 from users u where u.id = referrals.referrer and u.email_verified and not u.suspended)
    returning referrer`;
  if (!r) return;
  const [u] = await sql`update users set paid_until = greatest(now(), coalesce(trial_ends_at, now()), coalesce(paid_until, now())) + make_interval(days => ${REWARD_DAYS})
    where id = ${r.referrer} returning email, full_name`;
  const msg = `A member you invited just subscribed. We added ${REWARD_DAYS} free days to your membership.`;
  await notify(r.referrer, msg, "/dashboard?tab=invite");
  await sendEmail(u.email, "You earned free membership days", `Hello ${u.full_name},\n\n${msg}\n\n${APP_URL}/dashboard?tab=invite`);
}

route("GET", "/api/referrals", async (c) => {
  const u = requireUser(c.user);
  const code = await codeFor(u.id);
  const [n] = await sql`select count(*)::int as invited, count(rewarded_at)::int as rewarded from referrals where referrer = ${u.id}`;
  return { code, link: `${APP_URL}/register?ref=${code}`, invited: n.invited, rewarded: n.rewarded, days_earned: n.rewarded * REWARD_DAYS, reward_days: REWARD_DAYS, max: MAX_REWARDS };
});

// ---------------- Saved searches ----------------
const KEYS = ["q", "category", "country", "op_status", "type", "unit", "min_price", "max_price", "min_quantity", "min_grade"];
const clean = (p: any) => Object.fromEntries(KEYS.filter((k) => typeof p?.[k] === "string" && p[k].trim()).map((k) => [k, String(p[k]).trim().slice(0, 100)]));

route("GET", "/api/searches", async (c) => {
  const u = requireUser(c.user);
  const [x] = await sql`select alerts_off from users where id = ${u.id}`;
  return { alerts_off: x.alerts_off, items: await sql`select id, kind, label, params, created_at from saved_searches where user_id = ${u.id} order by created_at desc` };
});
route("POST", "/api/searches", async (c) => {
  const u = requireUser(c.user), b = await c.body();
  if (!u.email_verified) fail(403, "Please verify your email address first");
  limit("search-save:" + u.id, 30, 3600);
  if (!(b.kind in KINDS)) fail(400, "Unknown listing type");
  const params = clean(b.params);
  if (!Object.keys(params).length) fail(400, "Choose at least one filter first, such as a mineral or country");
  const [n] = await sql`select count(*)::int as n from saved_searches where user_id = ${u.id}`;
  if (n.n >= MAX_SEARCHES) fail(409, `You can keep ${MAX_SEARCHES} alerts. Remove one first.`);
  const label = `${KINDS[b.kind as Kind].plural}: ` + Object.entries(params).map(([k, v]) => (k === "q" ? `"${v}"` : k.startsWith("m") && /price|quantity|grade/.test(k) ? `${k.replace("_", " ")} ${v}` : v)).join(", ");
  const same = await sql`select 1 from saved_searches where user_id = ${u.id} and kind = ${b.kind} and params = ${sql.json(params)}`;
  if (!same.length) await sql`insert into saved_searches (user_id, kind, params, label) values (${u.id}, ${b.kind}, ${sql.json(params)}, ${label})`;
  await sql`update users set alerts_off = false where id = ${u.id}`;
  return { ok: true };
});
route("POST", "/api/searches/remove/:id", async (c) => {
  const u = requireUser(c.user);
  await sql`delete from saved_searches where id = ${needId(c.params[0])} and user_id = ${u.id}`;
  return { ok: true };
});
route("POST", "/api/alerts/toggle", async (c) => {
  const u = requireUser(c.user), b = await c.body();
  await sql`update users set alerts_off = ${!b.on} where id = ${u.id}`;
  return { ok: true };
});
// One tap from the email. The token is private to the member, so no sign-in is needed.
route("POST", "/api/alerts/unsubscribe", async (c) => {
  limit("unsub:" + c.ip, 20, 3600);
  const t = String((await c.body()).token ?? "");
  const done = /^[0-9a-f]{32}$/.test(t) ? await sql`update users set alerts_off = true where alert_token = ${t} returning id` : [];
  if (!done.length) fail(400, "This link is not valid");
  return { ok: true };
});

/** Once a day per search: email what was approved since the last check. */
export async function runAlerts() {
  const due = await sql`with due as (select id, last_checked from saved_searches where last_checked < now() - interval '20 hours' for update skip locked)
    update saved_searches s set last_checked = now() from due where s.id = due.id returning s.id, s.user_id, s.kind, s.params, s.label, due.last_checked as since`;
  const byUser = new Map<string, any[]>();
  for (const d of due) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d]);
  for (const [userId, searches] of byUser) {
    const [u] = await sql`select email, full_name, alert_token from users where id = ${userId} and email_verified and not suspended and not alerts_off`;
    if (!u) continue;
    const blocks: string[] = [];
    for (const s of searches) {
      const q = new URLSearchParams({ ...s.params, kind: s.kind, since: new Date(s.since).toISOString(), sort: "" });
      const r = await search(q);
      if (!r.total) continue;
      const lines = r.items.slice(0, 8).map((l: any) => `  - ${l.title} (${l.category}, ${l.country})\n    ${APP_URL}/listing/${l.id}`);
      blocks.push(`${s.label}\n${r.total} new\n${lines.join("\n")}${r.total > 8 ? `\n  …and ${r.total - 8} more on the site` : ""}`);
    }
    if (!blocks.length) continue;
    await sendEmail(u.email, "New ONMCONNECT listings that match your alerts",
      `Hello ${u.full_name},\n\n${blocks.join("\n\n")}\n\nManage your alerts: ${APP_URL}/dashboard?tab=alerts\nStop all alert emails: ${APP_URL}/unsubscribe?token=${u.alert_token}`);
  }
}
