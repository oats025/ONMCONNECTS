import { route, json, sql, fail, text, requireUser, requireAdmin, needId, notify, membership, limit } from "./lib";
import { MINERALS, EQUIPMENT_CATEGORIES, LOGISTICS_SERVICES, COUNTRIES, SELLER_TYPES, slug } from "../shared/config";

const CATS: Record<string, string[]> = { mineral: MINERALS, equipment: EQUIPMENT_CATEGORIES, logistics: LOGISTICS_SERVICES };
const open = sql`r.status = 'open' and r.expires_at > now() and not u.suspended`;

/* ---------- Requests for quotes ---------- */
route("GET", "/api/rfqs", async (c) => {
  const q = c.url.searchParams, type = q.get("type"), country = q.get("country"), s = q.get("q")?.slice(0, 100);
  const mine = q.get("mine") === "1" && c.user;
  let where = mine ? sql`r.user_id = ${c.user!.id} and r.status <> 'removed'` : open;
  if (type && type in CATS) where = sql`${where} and r.type = ${type}`;
  if (country) where = sql`${where} and r.country = ${country}`;
  if (s) where = sql`${where} and (r.title ilike ${"%" + s.replace(/[\\%_]/g, "\\$&") + "%"} or r.category ilike ${"%" + s.replace(/[\\%_]/g, "\\$&") + "%"})`;
  return sql`select r.id, r.type, r.category, r.title, r.quantity, r.country, r.status, r.created_at, r.expires_at,
      coalesce(u.company, u.full_name) as requester, u.company_verified,
      (select count(*)::int from rfq_replies p where p.rfq_id = r.id) as replies
    from rfqs r join users u on u.id = r.user_id where ${where} order by r.created_at desc limit 60`;
});
route("GET", "/api/rfqs/:id", async (c) => {
  const id = needId(c.params[0]);
  const [r] = await sql`select r.*, coalesce(u.company, u.full_name) as requester, u.company_verified, u.country as requester_country
    from rfqs r join users u on u.id = r.user_id where r.id = ${id} and (${open} or r.user_id = ${c.user?.id ?? null})`;
  if (!r) fail(404, "This request is closed or does not exist");
  const full = !!c.user && membership(c.user).active;
  const mine = c.user?.id === r.user_id;
  const [n] = await sql`select count(*)::int as n from rfq_replies where rfq_id = ${id}`;
  const replied = c.user ? (await sql`select 1 from rfq_replies where rfq_id = ${id} and user_id = ${c.user.id}`).length > 0 : false;
  return { ...r, details: full || mine ? r.details : null, budget: full || mine ? r.budget : null, replies: n.n, is_owner: mine, replied };
});
route("POST", "/api/rfqs", async (c) => {
  const u = requireUser(c.user); limit("rfq:" + u.id, 5, 86400);
  if (!membership(u).active) fail(402, "An active membership is required to post a request");
  const b = await c.body();
  if (!(b.type in CATS)) fail(400, "Choose what you need");
  const category = text(b.category, "Category", { required: true, max: 100 });
  if (!CATS[b.type].includes(category)) fail(400, "Choose a category from the list");
  const country = text(b.country, "Country", { required: true, max: 100 });
  if (!COUNTRIES.includes(country)) fail(400, "Choose a country from the list");
  const [r] = await sql`insert into rfqs ${sql({ user_id: u.id, type: b.type, category, country, title: text(b.title, "Title", { required: true, max: 150 }),
    quantity: text(b.quantity, "Quantity", { max: 100, required: false }) || null, budget: text(b.budget, "Budget", { max: 100, required: false }) || null, details: text(b.details, "Details", { required: true, max: 3000 }) })} returning id`;
  return json({ id: r.id }, 201);
});
route("POST", "/api/rfqs/:id/respond", async (c) => {
  const u = requireUser(c.user), id = needId(c.params[0]); limit("rfqr:" + u.id, 30, 86400);
  if (!membership(u).active) fail(402, "An active membership is required");
  if (!SELLER_TYPES.includes(u.account_type)) fail(403, "Only sellers, equipment and logistics providers can respond to requests");
  const [r] = await sql`select r.user_id, r.title from rfqs r join users u on u.id = r.user_id where r.id = ${id} and ${open}`;
  if (!r) fail(404, "This request is closed");
  if (r.user_id === u.id) fail(400, "This is your own request");
  const fresh = await sql`insert into rfq_replies (rfq_id, user_id) values (${id}, ${u.id}) on conflict do nothing returning 1`;
  if (fresh.length) await notify(r.user_id, `${u.company || u.full_name} responded to your request "${r.title}".`, "/messages");
  return { user_id: r.user_id, title: r.title };
});
route("POST", "/api/rfqs/:id/close", async (c) => {
  const u = requireUser(c.user);
  await sql`update rfqs set status = 'closed' where id = ${needId(c.params[0])} and user_id = ${u.id}`; return { ok: true };
});
route("POST", "/api/admin/rfqs/:id/remove", async (c) => { requireAdmin(c.user); await sql`update rfqs set status = 'removed' where id = ${needId(c.params[0])}`; return { ok: true }; });

/* ---------- News (written and published by the owner) ---------- */
route("GET", "/api/news", () => sql`select slug, title, summary, published_at from news where published order by published_at desc limit 50`);
route("GET", "/api/news/:slug", async (c) => {
  const [n] = await sql`select slug, title, summary, body, published_at from news where slug = ${c.params[0]} and published`;
  if (!n) fail(404, "Article not found"); return n;
});
route("GET", "/api/admin/news", async (c) => { requireAdmin(c.user); return sql`select id, slug, title, summary, body, published, published_at from news order by created_at desc`; });
route("POST", "/api/admin/news", async (c) => {
  requireAdmin(c.user); const b = await c.body();
  const title = text(b.title, "Title", { required: true, max: 150 }), summary = text(b.summary, "Summary", { required: true, max: 300 }), body = text(b.body, "Article", { required: true, max: 20000 });
  const publish = b.published === "on" || b.published === true || b.published === "true";
  if (b.id) {
    await sql`update news set title = ${title}, summary = ${summary}, body = ${body}, published = ${publish},
      published_at = case when ${publish} then coalesce(published_at, now()) else null end where id = ${needId(b.id)}`;
    return { ok: true };
  }
  let s = slug(title).slice(0, 80) || "article";
  if ((await sql`select 1 from news where slug = ${s}`).length) s += "-" + Math.random().toString(36).slice(2, 6);
  await sql`insert into news (slug, title, summary, body, published, published_at) values (${s}, ${title}, ${summary}, ${body}, ${publish}, ${publish ? new Date() : null})`;
  return { ok: true };
});
route("POST", "/api/admin/news/:id/delete", async (c) => { requireAdmin(c.user); await sql`delete from news where id = ${needId(c.params[0])}`; return { ok: true }; });
