// Owner analytics. Visits are counted without cookies: a visitor is a one-way hash of
// address + browser with a random daily salt that is deleted the next day.
import { createHash, randomBytes } from "node:crypto";
import { route, sql, requireAdmin, limit } from "./lib";

const PAGES = new Set(["/", "/about", "/minerals", "/mines", "/investments", "/equipment", "/logistics", "/owners", "/pricing", "/contact", "/help", "/terms", "/privacy", "/login", "/register", "/listing"]);
const BOT = /bot|crawl|spider|preview|headless|curl|wget|monitor/i;

route("POST", "/api/visit", async (c) => {
  limit("visit:" + c.ip, 300, 3600);
  const b = await c.body(), agent = c.req.headers.get("user-agent") || "";
  let path = String(b.path || "").split("?")[0];
  if (/^\/listing\/[\w-]+$/.test(path)) path = "/listing";
  if (/^\/owners\/[\w-]+$/.test(path)) path = "/owners";
  // Your own visits and automated visitors are not counted.
  if (!PAGES.has(path) || c.user?.role === "admin" || BOT.test(agent)) return { ok: true };
  await sql`delete from visit_salt where day < current_date`;
  await sql`insert into visit_salt (day, salt) values (current_date, ${randomBytes(16).toString("hex")}) on conflict (day) do nothing`;
  const [{ salt }] = await sql`select salt from visit_salt where day = current_date`;
  const hash = createHash("sha256").update(`${salt}|${c.ip}|${agent}`).digest("hex");
  await sql`insert into visitors (day, hash) values (current_date, ${hash}) on conflict do nothing`;
  await sql`insert into page_views (day, path, views) values (current_date, ${path}, 1) on conflict (day, path) do update set views = page_views.views + 1`;
  return { ok: true };
});

route("GET", "/api/admin/analytics", async (c) => {
  requireAdmin(c.user);
  const daily = await sql`select to_char(d, 'YYYY-MM-DD') as label,
      (select count(*) from visitors v where v.day = d::date)::int as visitors,
      (select coalesce(sum(views), 0) from page_views p where p.day = d::date)::int as views
    from generate_series(current_date - 29, current_date, interval '1 day') d order by d`;
  const monthly = await sql`select to_char(m, 'YYYY-MM') as label,
      (select count(*) from users u where u.role = 'user' and date_trunc('month', u.created_at) = m)::int as signups,
      (select coalesce(sum(amount_cents), 0) from payments p where p.status = 'paid' and date_trunc('month', p.paid_at) = m)::int as revenue_cents
    from generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m order by m`;
  const pages = await sql`select path as label, sum(views)::int as n from page_views where day > current_date - 30 group by 1 order by 2 desc limit 8`;
  const types = await sql`select account_type as label, count(*)::int as n from users where role = 'user' group by 1 order by 2 desc`;
  const countries = await sql`select country as label, count(*)::int as n from users where role = 'user' group by 1 order by 2 desc limit 8`;
  const methods = await sql`select provider as label, sum(amount_cents)::int / 100 as n from payments where status = 'paid' group by 1 order by 2 desc`;
  const top = await sql`select id, title, views, (select count(*)::int from saved s where s.listing_id = l.id) as saves,
      (select count(*)::int from conversations x where x.listing_id = l.id) as inquiries from listings l where status = 'approved' order by views desc limit 8`;
  const [e] = await sql`select
    (select count(*) from messages where created_at > now() - interval '30 days')::int as messages,
    (select count(*) from conversations where created_at > now() - interval '30 days')::int as inquiries,
    (select count(*) from saved)::int as saves,
    (select count(*) from users where role = 'user' and email_verified)::int as verified,
    (select count(distinct p.user_id) from payments p join users u on u.id = p.user_id where p.status = 'paid' and u.role = 'user')::int as ever_paid`;
  return { daily, monthly, pages, types, countries, methods, top, ...e };
});
