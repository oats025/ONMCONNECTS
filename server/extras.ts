import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { route, sql, fail, text, requireUser, requireAdmin, needId, notify, sendEmail, flushEmails, membership, limit, APP_URL, OWNER_EMAIL } from "./lib";

/* ---------- Two-step sign-in (authenticator app, RFC 6238) ---------- */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32encode = (b: Buffer) => { let bits = "", out = ""; for (const x of b) bits += x.toString(2).padStart(8, "0"); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
const b32decode = (s: string) => { let bits = ""; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0"); const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
export function totp(secret: string, at = Date.now()) {
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac("sha1", b32decode(secret)).update(ctr).digest(), o = h[19] & 15;
  return String(((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6).padStart(6, "0");
}
export function checkTotp(secret: string, code: unknown) {
  const c = String(code ?? "").replace(/\s/g, ""); if (!/^\d{6}$/.test(c)) return false;
  return [-1, 0, 1].some((d) => { const a = Buffer.from(totp(secret, Date.now() + d * 30000)), b = Buffer.from(c); return timingSafeEqual(a, b); });
}
route("POST", "/api/2fa/start", async (c) => {
  const u = requireUser(c.user);
  const secret = b32encode(randomBytes(20));
  await sql`update users set totp_secret = ${secret}, totp_on = false where id = ${u.id}`;
  return { secret, uri: `otpauth://totp/ONMCONNECT:${encodeURIComponent(u.email)}?secret=${secret}&issuer=ONMCONNECT` };
});
route("POST", "/api/2fa/enable", async (c) => {
  const u = requireUser(c.user); limit("2fa:" + u.id, 10, 900);
  const [r] = await sql`select totp_secret from users where id = ${u.id}`;
  if (!r?.totp_secret || !checkTotp(r.totp_secret, (await c.body()).code)) fail(400, "That code is not right. Check the time on your phone and try again.");
  await sql`update users set totp_on = true where id = ${u.id}`; return { ok: true };
});
route("POST", "/api/2fa/disable", async (c) => {
  const u = requireUser(c.user); limit("2fa:" + u.id, 10, 900);
  const [r] = await sql`select totp_secret, password_hash from users where id = ${u.id}`;
  const b = await c.body();
  if (!(await Bun.password.verify(String(b.password ?? ""), r.password_hash)) || !checkTotp(r.totp_secret, b.code)) fail(400, "Password or code is not right");
  await sql`update users set totp_on = false, totp_secret = null where id = ${u.id}`; return { ok: true };
});

/* ---------- Reviews (only between members who have really talked) ---------- */
route("GET", "/api/reviews/:id", async (c) => {
  const id = needId(c.params[0]);
  const rows = await sql`select r.id, r.rating, r.body, r.created_at, coalesce(u.company, u.full_name) as reviewer_name
    from reviews r join users u on u.id = r.reviewer where r.reviewee = ${id} and not r.hidden order by r.created_at desc limit 50`;
  const avg = rows.length ? Math.round(rows.reduce((s: number, r: any) => s + r.rating, 0) / rows.length * 10) / 10 : null;
  let can = false;
  if (c.user && c.user.id !== id) {
    const [t] = await sql`select 1 from conversations v where ((v.user_a = ${c.user.id} and v.user_b = ${id}) or (v.user_a = ${id} and v.user_b = ${c.user.id}))
      and (select count(distinct m.sender_id) from messages m where m.conversation_id = v.id) = 2 limit 1`;
    can = !!t;
  }
  return { reviews: rows, average: avg, count: rows.length, can_review: can };
});
route("POST", "/api/reviews/:id", async (c) => {
  const u = requireUser(c.user), id = needId(c.params[0]); limit("review:" + u.id, 10, 86400);
  if (!membership(u).active) fail(402, "An active membership is required");
  const b = await c.body(), rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, "Choose 1 to 5 stars");
  const body = text(b.body, "Review", { max: 1000 });
  const [t] = await sql`select 1 from conversations v where ((v.user_a = ${u.id} and v.user_b = ${id}) or (v.user_a = ${id} and v.user_b = ${u.id}))
    and (select count(distinct m.sender_id) from messages m where m.conversation_id = v.id) = 2 limit 1`;
  if (!t) fail(403, "You can review members after you have both sent messages in a conversation");
  await sql`insert into reviews (reviewer, reviewee, rating, body) values (${u.id}, ${id}, ${rating}, ${body})
    on conflict (reviewer, reviewee) do update set rating = excluded.rating, body = excluded.body, hidden = false`;
  await notify(id, "You received a new review.", `/owners/${id}`);
  return { ok: true };
});
route("POST", "/api/admin/reviews/:id", async (c) => {
  requireAdmin(c.user); await sql`update reviews set hidden = true where id = ${needId(c.params[0])}`; return { ok: true };
});

/* ---------- Featuring requests ---------- */
route("POST", "/api/listings/:id/feature-request", async (c) => {
  const u = requireUser(c.user), id = needId(c.params[0]); limit("feat:" + u.id, 5, 86400);
  const [l] = await sql`select title from listings where id = ${id} and owner_id = ${u.id} and status = 'approved'`;
  if (!l) fail(404, "Only your approved listings can be featured");
  for (const a of await sql`select id, email from users where role = 'admin'`) {
    await notify(a.id, `${u.company || u.full_name} asks to feature "${l.title}".`, "/dashboard");
    await sendEmail(a.email, "Featuring request", `${u.email} would like "${l.title}" featured.\n${APP_URL}/listing/${id}`);
  }
  return { ok: true };
});

/* ---------- Admin broadcasts ---------- */
route("POST", "/api/admin/broadcast", async (c) => {
  const a = requireAdmin(c.user); limit("bcast:" + a.id, 3, 86400);
  const b = await c.body(), subject = text(b.subject, "Subject", { max: 150 }), body = text(b.body, "Message", { max: 5000 });
  const who = await sql`select email, full_name from users where email_verified and not suspended and not alerts_off`;
  for (const u of who) await sendEmail(u.email, subject, `Hello ${u.full_name},\n\n${body}\n\n${APP_URL}`);
  flushEmails().catch(() => {});
  return { sent: who.length };
});

/* ---------- Document expiry and monthly report (called by jobs) ---------- */
export async function runExtras() {
  const soon = await sql`select f.id, f.name, f.expires_on, f.owner_id, f.listing_id, l.title from files f left join listings l on l.id = f.listing_id
    where f.expires_on is not null and f.expires_on <= current_date + 30 and f.expires_on >= current_date`;
  for (const f of soon) {
    const key = `doc-expiry:${f.id}`;
    if ((await sql`insert into reminders values (${f.owner_id}, ${key}) on conflict do nothing returning 1`).length)
      await notify(f.owner_id, `Your document "${f.name}" expires on ${new Date(f.expires_on).toDateString()}. Upload a new one.`, f.listing_id ? `/dashboard?tab=edit&id=${f.listing_id}` : "/dashboard");
  }
  const gone = await sql`select f.id, f.name, f.owner_id, f.listing_id, f.purpose from files f where f.expires_on is not null and f.expires_on < current_date and f.review <> 'rejected'`;
  for (const f of gone) {
    await sql`update files set review = 'rejected' where id = ${f.id}`;
    if (f.purpose === "licence" && f.listing_id) await sql`update listings set licence_verified = false where id = ${f.listing_id}`;
    await notify(f.owner_id, `"${f.name}" has expired, so its verified badge was removed. Upload a current document.`, "/dashboard");
  }
  if (new Date().getUTCDate() === 1) { // monthly revenue report to the owner, once
    const key = `report:${new Date().toISOString().slice(0, 7)}`;
    const [adm] = await sql`select id, email from users where role = 'admin' ${OWNER_EMAIL ? sql`and lower(email) = ${OWNER_EMAIL}` : sql``} limit 1`;
    if (adm && (await sql`insert into reminders values (${adm.id}, ${key}) on conflict do nothing returning 1`).length) {
      const [r] = await sql`select coalesce(sum(amount_cents),0)::int as cents, count(*)::int as n from payments where status = 'paid' and created_at >= date_trunc('month', now() - interval '1 month') and created_at < date_trunc('month', now())`;
      const [m] = await sql`select count(*)::int as n from users where created_at >= date_trunc('month', now() - interval '1 month') and created_at < date_trunc('month', now())`;
      await sendEmail(adm.email, "ONMCONNECT monthly report", `Last month:\n- Money received: US$${(r.cents / 100).toLocaleString()} from ${r.n} payments\n- New members: ${m.n}\n\nFull analytics: ${APP_URL}`);
    }
  }
}
