import { route, sql, fail, text, requireAdmin, needId, notify, sendEmail, storage, membership, APP_URL, type User } from "./lib";
import { settle, providers } from "./billing";
import { PRICE_USD } from "../shared/config";

const log = (a: User, action: string, target: string) => sql`insert into audit (admin_id, action, target) values (${a.id}, ${action}, ${target})`;

route("GET", "/api/admin/stats", async (c) => {
  requireAdmin(c.user);
  const [s] = await sql`select
    count(*)::int as users,
    count(*) filter (where paid_until > now())::int as paying,
    count(*) filter (where trial_ends_at > now() and (paid_until is null or paid_until <= now()))::int as trials,
    count(*) filter (where email_verified and coalesce(trial_ends_at, now()) <= now() and (paid_until is null or paid_until <= now()))::int as expired,
    count(*) filter (where not email_verified)::int as unverified,
    count(*) filter (where suspended)::int as suspended
    from users where role = 'user'`;
  const [r] = await sql`select count(*)::int as n from users u where role = 'user' and paid_until > now() - interval '3 days'
    and exists (select 1 from subscriptions x where x.user_id = u.id and x.status = 'active') and exists (select 1 from payments p where p.user_id = u.id and p.status = 'paid')`;
  const [m] = await sql`select coalesce(sum(amount_cents) filter (where paid_at > date_trunc('month', now())), 0)::int as month,
    coalesce(sum(amount_cents), 0)::int as total from payments where status = 'paid'`;
  const listings = await sql`select kind, status, count(*)::int as n from listings group by 1, 2 order by 1, 2`;
  const [q] = await sql`select (select count(*) from listings where status = 'pending')::int as pending_listings,
    (select count(*) from files where review = 'unverified' and purpose <> all(array['photo','video','avatar','logo','attachment','site']))::int as documents,
    (select count(*) from reports where status = 'open')::int as reports,
    (select count(*) from contact_messages where not handled)::int as contact,
    (select count(*) from conversations)::int as conversations`;
  return { ...s, ...q, mrr: r.n * PRICE_USD, revenue_month: m.month / 100, revenue_total: m.total / 100, listings };
});

route("GET", "/api/admin/users", async (c) => {
  requireAdmin(c.user);
  const s = "%" + (c.url.searchParams.get("q") || "").slice(0, 80) + "%";
  const rows = await sql`select u.*, exists(select 1 from subscriptions x where x.user_id = u.id and x.status = 'active') as auto_renew,
    exists(select 1 from subscriptions x where x.user_id = u.id and x.status = 'active' and x.created_at < u.trial_ends_at) as trial_plan,
    (select count(*)::int from users d where d.phone = u.phone and d.id <> u.id) as same_phone
    from users u where email ilike ${s} or full_name ilike ${s} or coalesce(company,'') ilike ${s} order by created_at desc limit 100`;
  return rows.map(({ password_hash, ...u }: any) => ({ ...u, membership: membership(u) }));
});
route("POST", "/api/admin/users/:id", async (c) => {
  const a = requireAdmin(c.user), id = needId(c.params[0]), b = await c.body();
  if (id === a.id && b.action === "suspend") fail(400, "You cannot suspend yourself");
  const updates: Record<string, any> = {
    suspend: { suspended: true }, unsuspend: { suspended: false },
    verify_owner: { owner_verified: true }, unverify_owner: { owner_verified: false },
    verify_company: { company_verified: true }, unverify_company: { company_verified: false },
  };
  if (b.action === "grant_month") await sql`update users set paid_until = greatest(now(), coalesce(paid_until, now()), coalesce(trial_ends_at, now())) + interval '1 month' where id = ${id}`;
  else if (updates[b.action]) await sql`update users set ${sql(updates[b.action])} where id = ${id}`;
  else fail(400, "Unknown action");
  if (b.action === "suspend") await sql`delete from sessions where user_id = ${id}`;
  if (/^verify_/.test(b.action)) await notify(id, "ONMCONNECT has added a verification badge to your profile.", "/dashboard");
  await log(a, b.action, id);
  return { ok: true };
});
route("GET", "/api/admin/users/:id/documents", async (c) => {
  requireAdmin(c.user);
  return sql`select id, name, purpose, review, created_at from files where owner_id = ${needId(c.params[0])} and listing_id is null and purpose = 'verification'`;
});

route("GET", "/api/admin/listings", async (c) => {
  requireAdmin(c.user);
  const status = c.url.searchParams.get("status") || "pending";
  const rows = await sql`select l.id, l.kind, l.title, l.status, l.licence_verified, l.featured, l.country, l.updated_at, l.details->>'licence_number' as licence_number,
    coalesce(o.company, o.full_name) as seller, o.email,
    (select count(*)::int from listings d where d.owner_id <> l.owner_id and d.details->>'licence_number' = l.details->>'licence_number') as duplicate_licence
    from listings l join users o on o.id = l.owner_id where l.status = ${status} order by l.updated_at limit 100`;
  const files = rows.length ? await sql`select id, listing_id, name, purpose, review from files where listing_id in ${sql(rows.map((r: any) => r.id))} order by created_at` : [];
  return rows.map((r: any) => ({ ...r, files: files.filter((f: any) => f.listing_id === r.id) }));
});
route("POST", "/api/admin/listings/:id", async (c) => {
  const a = requireAdmin(c.user), id = needId(c.params[0]), b = await c.body();
  const [l] = await sql`select l.*, o.email from listings l join users o on o.id = l.owner_id where l.id = ${id}`;
  if (!l) fail(404, "Not found");
  const reason = text(b.reason, "Reason", { required: ["reject", "remove"].includes(b.action), max: 1000 });
  const updates: Record<string, any> = {
    approve: { status: "approved", reject_reason: null, approved_at: l.approved_at ?? new Date() }, reject: { status: "rejected", reject_reason: reason }, remove: { status: "removed", reject_reason: reason },
    verify_licence: { licence_verified: true }, unverify_licence: { licence_verified: false }, feature: { featured: true }, unfeature: { featured: false },
  };
  if (!updates[b.action]) fail(400, "Unknown action");
  if (b.action === "verify_licence" && !(await sql`select 1 from files where listing_id = ${id} and purpose = 'licence'`).length) fail(400, "No licence document has been uploaded");
  await sql`update listings set ${sql(updates[b.action])} where id = ${id}`;
  if (["approve", "reject", "remove"].includes(b.action)) {
    const msg = b.action === "approve" ? `"${l.title}" is approved and live.` : `"${l.title}" was ${b.action === "reject" ? "not approved" : "removed"}: ${reason}`;
    await notify(l.owner_id, msg, "/dashboard?tab=listings");
    await sendEmail(l.email, "ONMCONNECT listing review", `${msg}\n${APP_URL}/dashboard?tab=listings`);
  }
  await log(a, b.action, id);
  return { ok: true };
});
route("POST", "/api/admin/files/:id", async (c) => {
  const a = requireAdmin(c.user), id = needId(c.params[0]), b = await c.body();
  if (!["verified", "rejected", "unverified"].includes(b.review)) fail(400, "Unknown decision");
  await sql`update files set review = ${b.review}, review_note = ${text(b.note, "Note", { required: false, max: 500 })} where id = ${id}`;
  await log(a, "document:" + b.review, id);
  return { ok: true };
});

route("GET", "/api/admin/payments", async (c) => {
  requireAdmin(c.user);
  return sql`select p.*, u.email from payments p join users u on u.id = p.user_id where p.status = 'paid' order by p.created_at desc limit 200`;
});
route("GET", "/api/admin/subscriptions", async (c) => {
  requireAdmin(c.user);
  return sql`select s.*, u.email, u.paid_until from subscriptions s join users u on u.id = s.user_id order by s.created_at desc limit 200`;
});

route("GET", "/api/admin/reports", async (c) => {
  requireAdmin(c.user);
  return sql`select r.*, a.email as reporter, b.email as reported, l.title as listing_title from reports r
    join users a on a.id = r.reporter_id left join users b on b.id = r.user_id left join listings l on l.id = r.listing_id order by (r.status = 'open') desc, r.created_at desc limit 100`;
});
// Private messages are readable by staff only when a participant reported that conversation.
route("GET", "/api/admin/reports/:id/messages", async (c) => {
  const a = requireAdmin(c.user);
  const [r] = await sql`select * from reports where id = ${needId(c.params[0])} and conversation_id is not null`;
  if (!r) fail(404, "No conversation attached");
  await log(a, "read-reported-conversation", r.conversation_id);
  return sql`select m.body, m.created_at, u.email from messages m join users u on u.id = m.sender_id where conversation_id = ${r.conversation_id} order by m.created_at`;
});
route("POST", "/api/admin/reports/:id", async (c) => {
  const a = requireAdmin(c.user), id = needId(c.params[0]), b = await c.body();
  await sql`update reports set status = ${b.status === "dismissed" ? "dismissed" : "resolved"}, resolution = ${text(b.resolution, "Resolution", { required: false, max: 1000 })} where id = ${id}`;
  await log(a, "report:" + b.status, id);
  return { ok: true };
});
route("GET", "/api/admin/contact", async (c) => { requireAdmin(c.user); return sql`select * from contact_messages order by handled, created_at desc limit 100`; });
route("POST", "/api/admin/contact/:id", async (c) => { requireAdmin(c.user); await sql`update contact_messages set handled = true where id = ${needId(c.params[0])}`; return { ok: true }; });

export const CONTENT_KEYS = ["hero_headline", "hero_sub", "announcement", "about", "help", "terms", "privacy", "contact_details"];
route("PUT", "/api/admin/content", async (c) => {
  const a = requireAdmin(c.user), b = await c.body();
  if (!CONTENT_KEYS.includes(b.key)) fail(400, "Unknown content key");
  const value = text(b.value, "Text", { required: false, max: 40000 });
  if (value) await sql`insert into content values (${b.key}, ${value}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  else await sql`delete from content where key = ${b.key}`;
  await log(a, "content", b.key);
  return { ok: true };
});
route("GET", "/api/content", async () => ({
  ...Object.fromEntries((await sql`select key, value from content`).map((r: any) => [r.key, r.value])),
  // Public contact details come from the server settings, so they can be changed without touching the code.
  contact_email: process.env.CONTACT_EMAIL || "", contact_phone: process.env.CONTACT_PHONE || "",
  contact_whatsapp: (process.env.CONTACT_WHATSAPP || "").replace(/\D/g, ""), contact_address: process.env.CONTACT_ADDRESS || "",
}));
