import { EQUIPMENT_PACK } from "../shared/config";
import { route, sql, fail, json, text, requireUser, requireMember, membership, needId, isId, storage, limit, HIDE_LAPSED, GRACE_DAYS, type User } from "./lib";
import { FIELDS, KINDS, SELLER_TYPES, DOC_PURPOSES, type Kind } from "../shared/config";

/** A listing is publicly visible when approved and its owner is in good standing. */
export const visible = () => HIDE_LAPSED
  ? sql`l.status = 'approved' and not o.suspended and ((l.kind = 'equipment' and l.pack_until > now()) or o.role = 'admin' or o.trial_ends_at > now() or o.paid_until > now()
      or (o.paid_until > now() - make_interval(days => ${GRACE_DAYS}) and exists(select 1 from subscriptions s where s.user_id = o.id and s.status = 'active'))
      or (o.paid_until is null and o.trial_ends_at > now() - make_interval(days => ${GRACE_DAYS}) and exists(select 1 from subscriptions s where s.user_id = o.id and s.status = 'active' and s.created_at < o.trial_ends_at)))`
  : sql`l.status = 'approved' and not o.suspended`;

const cardColumns = () => sql`l.id, l.kind, l.title, l.category, l.country, l.location, l.price, l.price_unit, l.quantity, l.unit,
  l.grade, l.grade_unit, l.op_status, l.licence_verified, l.featured, l.created_at, l.details->>'opportunity_type' as opportunity_type,
  o.id as owner_id, coalesce(o.company, o.full_name) as seller, o.owner_verified, o.company_verified,
  (select f.id from files f where f.listing_id = l.id and f.purpose = 'photo' and f.review <> 'rejected' order by f.created_at limit 1) as photo`;

/** Visible listings and mineral/country counts that the search-friendly pages and the home page link to. */
export async function exploreCounts() {
  const minerals = await sql`select l.category as name, count(*)::int as n from listings l join users o on o.id = l.owner_id where l.kind = 'mineral' and ${visible()} group by 1 order by 2 desc`;
  const mines = await sql`select l.country as name, count(*)::int as n from listings l join users o on o.id = l.owner_id where l.kind = 'mine' and ${visible()} group by 1 order by 2 desc`;
  return { minerals, mines };
}
export async function search(q: URLSearchParams) {
  const kind = q.get("kind") as Kind;
  if (!(kind in KINDS)) fail(400, "Unknown listing type");
  const like = (v: string) => "%" + v.replace(/[\\%_]/g, "\\$&") + "%";
  const num = (k: string) => (q.get(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : null);
  let where = sql`l.kind = ${kind} and ${visible()}`;
  const add = (cond: any) => (where = sql`${where} and ${cond}`);
  const s = q.get("q")?.slice(0, 100);
  if (s) add(sql`(l.title ilike ${like(s)} or l.description ilike ${like(s)} or l.location ilike ${like(s)} or l.category ilike ${like(s)})`);
  const since = Date.parse(q.get("since") ?? "");
  if (!Number.isNaN(since)) add(sql`coalesce(l.approved_at, l.created_at) > ${new Date(since)}`);
  if (q.get("category")) add(sql`l.category = ${q.get("category")}`);
  if (q.get("country")) add(sql`l.country = ${q.get("country")}`);
  if (q.get("op_status")) add(sql`l.op_status = ${q.get("op_status")}`);
  if (q.get("type")) add(sql`l.details->>'opportunity_type' = ${q.get("type")}`);
  if (q.get("unit")) add(sql`l.unit = ${q.get("unit")}`);
  if (num("min_price") !== null) add(sql`l.price >= ${num("min_price")}`);
  if (num("max_price") !== null) add(sql`l.price <= ${num("max_price")}`);
  if (num("min_quantity") !== null) add(sql`l.quantity >= ${num("min_quantity")}`);
  if (num("min_grade") !== null) add(sql`l.grade >= ${num("min_grade")}`);
  const order = ({
    price_asc: sql`l.price asc nulls last`, price_desc: sql`l.price desc nulls last`,
    quantity: sql`l.quantity desc nulls last`, grade: sql`l.grade desc nulls last`, country: sql`l.country asc, l.title asc`,
  } as Record<string, any>)[q.get("sort") || ""] ?? sql`l.featured desc, l.created_at desc`;
  const page = Math.max(1, Math.floor(num("page") ?? 1));
  const items = await sql`select ${cardColumns()} from listings l join users o on o.id = l.owner_id where ${where} order by ${order} limit 12 offset ${(page - 1) * 12}`;
  const [t] = await sql`select count(*)::int as n from listings l join users o on o.id = l.owner_id where ${where}`;
  return { items, total: t.n, page, pages: Math.max(1, Math.ceil(t.n / 12)) };
}
route("GET", "/api/listings", (c) => search(c.url.searchParams));
route("GET", "/api/explore", () => exploreCounts());

route("GET", "/api/home", async () => {
  const top = (kind: Kind) => sql`select ${cardColumns()} from listings l join users o on o.id = l.owner_id
    where l.kind = ${kind} and ${visible()} order by l.featured desc, l.created_at desc limit 3`;
  const companies = await sql`select id, coalesce(company, full_name) as name, country, logo_file from users
    where company_verified and listed and not suspended order by created_at desc limit 8`;
  return { mineral: await top("mineral"), mine: await top("mine"), opportunity: await top("opportunity"), equipment: await top("equipment"), logistics: await top("logistics"), companies };
});

route("GET", "/api/listings/:id", async (c) => {
  const id = needId(c.params[0]);
  const u = c.user;
  const [l] = await sql`select l.*, (${visible()}) as is_public, coalesce(o.company, o.full_name) as seller, o.full_name, o.email, o.phone, o.website,
    o.country as seller_country, o.owner_verified, o.company_verified, o.logo_file
    from listings l join users o on o.id = l.owner_id where l.id = ${id}`;
  const mine = !!u && l?.owner_id === u.id, admin = u?.role === "admin";
  if (!l || (!l.is_public && !mine && !admin)) fail(404, "This listing is not available");
  const member = !!u && membership(u).active;
  const full = member || mine || admin;
  if (!mine && !admin) await sql`update listings set views = views + 1 where id = ${id}`;
  const files = (await sql`select id, name, purpose, mime, review from files where listing_id = ${id} order by created_at`)
    .filter((f: any) => mine || admin || (f.review !== "rejected" && DOC_PURPOSES[f.purpose]?.access !== "admin"))
    .map((f: any) => ({ ...f, locked: !full && DOC_PURPOSES[f.purpose]?.access !== "public" }));
  const details = { ...l.details };
  if (!full) for (const f of FIELDS[l.kind as Kind]) if (f.members) delete details[f.key];
  const { email, phone, website, full_name, reject_reason, is_public, views, ...rest } = l;
  return {
    ...rest, details, files,
    saved: u ? (await sql`select 1 from saved where user_id = ${u.id} and listing_id = ${id}`).length > 0 : false,
    contact: full ? { name: full_name, email, phone, website } : null,
    is_owner: mine, ...(mine || admin ? { reject_reason, views } : {}),
  };
});

function clean(kind: Kind, body: any) {
  const columns: Record<string, any> = {}, details: Record<string, any> = {};
  for (const f of FIELDS[kind]) {
    let v: any = text(body[f.key], f.label, { required: !!f.required, max: f.type === "textarea" ? 5000 : 200 });
    if (v && f.type === "number") { v = Number(v); if (!Number.isFinite(v) || v < 0 || v > 1e13) fail(400, `${f.label}: enter a positive number`); }
    if (v && f.type === "select" && !f.options!.includes(v)) fail(400, `${f.label}: choose from the list`);
    if (v && f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(400, `${f.label}: invalid date`);
    (f.column ? columns : details)[f.key] = v === "" ? null : v;
  }
  if (kind === "mine" && details.licence_expiry < new Date().toISOString().slice(0, 10)) fail(400, "The mining licence has expired");
  return { columns, details };
}

route("POST", "/api/listings", async (c) => {
  const u = requireUser(c.user);
  if (!SELLER_TYPES.includes(u.account_type) && u.role !== "admin") fail(403, "Only mine owners, suppliers, mining companies and equipment or logistics providers can publish listings");
  limit("create:" + u.id, 20, 3600);
  const b = await c.body();
  if (!(b.kind in KINDS)) fail(400, "Unknown listing type");
  if (b.kind !== "equipment") requireMember(u); // only equipment can be paid for per listing
  const { columns, details } = clean(b.kind, b);
  let pack: Date | null = null;
  if (!membership(u).active && u.role !== "admin") {
    // No membership: an equipment listing can be paid for with a listing pack credit.
    const used = await sql`update users set equipment_credits = equipment_credits - 1 where id = ${u.id} and equipment_credits > 0 returning equipment_credits`;
    if (!used.length) fail(402, `To publish equipment without a membership, buy an Equipment Listing Pack (US$${EQUIPMENT_PACK.usd} for ${EQUIPMENT_PACK.listings} listings).`);
    pack = new Date(Date.now() + EQUIPMENT_PACK.days * 864e5);
  }
  const [l] = await sql`insert into listings ${sql({ ...columns, owner_id: u.id, kind: b.kind, pack_until: pack })} returning id`;
  await sql`update listings set details = ${details}::jsonb where id = ${l.id}`;
  return json({ id: l.id }, 201);
});

route("PUT", "/api/listings/:id", async (c) => {
  const u = requireUser(c.user);
  const [l] = await sql`select * from listings where id = ${needId(c.params[0])} and owner_id = ${u.id}`;
  if (!l) fail(404, "Not found");
  if (!(l.kind === "equipment" && l.pack_until && new Date(l.pack_until) > new Date())) requireMember(u); // pack listings can be edited until the pack period ends
  if (l.status === "removed") fail(403, "This listing was removed by ONMCONNECT");
  const { columns, details } = clean(l.kind, await c.body());
  const licenceChanged = ["licence_number", "licence_authority", "licence_expiry", "ownership"].some((k) => (l.details[k] ?? null) !== (details[k] ?? null)) || l.title !== columns.title;
  await sql`update listings set ${sql(columns)} where id = ${l.id}`;
  await sql`update listings set details = ${details}::jsonb, status = 'pending', reject_reason = null, updated_at = now(),
    licence_verified = licence_verified and ${!licenceChanged} where id = ${l.id}`;
  return { ok: true };
});

route("DELETE", "/api/listings/:id", async (c) => {
  const u = requireUser(c.user); // deleting your own data never needs a membership
  const id = needId(c.params[0]);
  const keys = await sql`select storage_key from files where listing_id = ${id}`;
  const gone = await sql`delete from listings where id = ${id} and owner_id = ${u.id} returning id`;
  if (!gone.length) fail(404, "Not found");
  for (const k of keys) await storage.remove(k.storage_key);
  return { ok: true };
});

route("GET", "/api/me/listings", async (c) => {
  const u = requireUser(c.user);
  return sql`select l.id, l.kind, l.title, l.status, l.reject_reason, l.views, l.licence_verified, l.featured, l.created_at,
    (select count(*)::int from saved s where s.listing_id = l.id) as saves,
    (select count(*)::int from conversations v where v.listing_id = l.id) as inquiries
    from listings l where l.owner_id = ${u.id} order by l.created_at desc`;
});
route("GET", "/api/me/saved", async (c) => {
  const u = requireUser(c.user);
  return sql`select ${cardColumns()} from saved s join listings l on l.id = s.listing_id join users o on o.id = l.owner_id where s.user_id = ${u.id} and ${visible()}`;
});
route("POST", "/api/saved/:id", async (c) => {
  const u = requireUser(c.user), id = needId(c.params[0]);
  const gone = await sql`delete from saved where user_id = ${u.id} and listing_id = ${id} returning 1`;
  if (!gone.length) await sql`insert into saved select ${u.id}::uuid, id from listings where id = ${id}`;
  return { saved: !gone.length };
});

route("GET", "/api/owners", async (c) => {
  const q = c.url.searchParams, s = q.get("q")?.slice(0, 80);
  let where = sql`listed and email_verified and not suspended and role = 'user' and account_type in ('mine_owner','mineral_supplier','mining_company','equipment_provider')`;
  if (q.get("country")) where = sql`${where} and country = ${q.get("country")}`;
  if (s) where = sql`${where} and (coalesce(company,'') ilike ${"%" + s + "%"} or full_name ilike ${"%" + s + "%"})`;
  if (q.get("verified")) where = sql`${where} and (owner_verified or company_verified)`;
  return sql`select id, coalesce(company, full_name) as name, account_type, country, bio, logo_file, owner_verified, company_verified
    from users where ${where} order by (owner_verified or company_verified) desc, created_at desc limit 60`;
});
route("GET", "/api/owners/:id", async (c) => {
  const id = needId(c.params[0]);
  const [o] = await sql`select id, coalesce(company, full_name) as name, full_name, email, phone, website, account_type, country, bio, logo_file, avatar_file,
    owner_verified, company_verified, listed from users where id = ${id} and not suspended and email_verified`;
  if (!o || (!o.listed && c.user?.id !== id)) fail(404, "Profile not available");
  const member = !!c.user && membership(c.user).active;
  const { email, phone, website, full_name, ...pub } = o;
  const listings = await sql`select ${cardColumns()} from listings l join users o on o.id = l.owner_id where l.owner_id = ${id} and ${visible()} order by l.created_at desc`;
  return { ...pub, contact: member ? { name: full_name, email, phone, website } : null, listings };
});

route("POST", "/api/reports", async (c) => {
  const u = requireUser(c.user); // anyone signed in can report fraud, paid or not
  limit("report:" + u.id, 10, 3600);
  const b = await c.body();
  const row: Record<string, any> = { reporter_id: u.id, reason: text(b.reason, "Reason"), details: text(b.details, "Details", { max: 3000, required: false }) };
  if (isId(b.listing_id)) {
    const [l] = await sql`select id, owner_id from listings where id = ${b.listing_id}`;
    if (l) { row.listing_id = l.id; row.user_id = l.owner_id; }
  } else if (isId(b.conversation_id)) {
    const [v] = await sql`select * from conversations where id = ${b.conversation_id} and (user_a = ${u.id} or user_b = ${u.id})`;
    if (v) { row.conversation_id = v.id; row.user_id = v.user_a === u.id ? v.user_b : v.user_a; }
  } else if (isId(b.user_id)) row.user_id = (await sql`select id from users where id = ${b.user_id}`)[0]?.id;
  if (!row.user_id) fail(400, "Nothing to report");
  await sql`insert into reports ${sql(row)}`;
  return { ok: true };
});

route("POST", "/api/contact", async (c) => {
  limit("contact:" + c.ip, 5, 3600);
  const b = await c.body();
  await sql`insert into contact_messages ${sql({
    name: text(b.name, "Name"), email: text(b.email, "Email"), subject: text(b.subject, "Subject"), message: text(b.message, "Message", { max: 4000 }),
  })}`;
  return { ok: true };
});
