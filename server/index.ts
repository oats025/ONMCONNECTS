import { join, resolve } from "node:path";
import { sql, routes, HttpError, json, setPublisher, flushEmails, APP_URL, PROD, env, applyOwner, OWNER_EMAIL, ADMIN_PATH, ADMIN_SETUP_KEY, type Ctx } from "./lib";
import { currentUser } from "./auth";
import "./files";
import { visible, search, exploreCounts } from "./listings";
import { landing, slug, LANDING_MINERALS, LANDING_COUNTRIES } from "../shared/config";
import { GUIDES, FAQ } from "../shared/guides";
import "./messages";
import "./billing";
import "./admin";
import "./analytics";
import "./wallet";
import "./growth";
import "./extras";
import "./more";
import { ownerExists } from "./owner";
import { runJobs } from "./jobs";

const PUBLIC = resolve(import.meta.dir, "../public");

export async function migrate() {
  const schema = await Bun.file(join(import.meta.dir, "schema.sql")).text();
  await sql.unsafe(schema);
  await applyOwner();
}

const PAGES: Record<string, [string, string]> = {
  "/": ["The World of Mining, Connected", "ONMCONNECT connects mine owners, mineral suppliers, investors and buyers through one global marketplace."],
  "/about": ["About ONMCONNECT", "A mining marketplace and investment network starting in Africa."],
  "/minerals": ["Mineral Marketplace", "Gold, diamonds, copper, lithium, chrome and more from mine owners and suppliers."],
  "/mines": ["Mines for Sale", "Mining operations available for acquisition or investment."],
  "/requests": ["Requests for Quotes", "Buyers post what they need: minerals, equipment or transport. Sellers and providers respond."],
  "/news": ["Mining News and Updates", "News and updates from ONMCONNECT for mine owners, buyers and investors."],
  "/equipment": ["Mining Equipment and Machinery for Sale", "Excavators, trucks, drilling rigs, crushers and spare parts from verified sellers."],
  "/logistics": ["Mining Logistics and Transport", "Haulage, freight, customs clearance, warehousing and inspection for minerals and equipment."],
  "/investments": ["Mining Investment Opportunities", "Joint ventures, equity partnerships, exploration and expansion projects."],
  "/owners": ["Find Mine Owners", "Directory of mine owners, suppliers and mining companies."],
  "/pricing": ["Membership and Pricing", "7 days free, then US$50 per month."],
  "/contact": ["Contact Us", "Contact the ONMCONNECT team."], "/help": ["Help Centre", "Answers about membership, listings and safety."],
  "/terms": ["Terms and Conditions", "Terms of use."], "/privacy": ["Privacy Policy", "How we handle your data."],
  "/guides": ["Mining Guides", "Plain-language guides on avoiding scams, checking licences, reading assay certificates and investing in mining."],
  "/unsubscribe": ["Stop alert emails", "Stop ONMCONNECT alert emails."],
  "/login": ["Sign in", "Sign in to ONMCONNECT."], "/register": ["Join ONMCONNECT", "Start your 7-day free trial."],
};
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function page(path: string, gate = "") {
  let [title, desc] = PAGES[path] ?? ["ONMCONNECT", "The world of mining, connected."];
  let status = PAGES[path] || /^\/(dashboard|messages|admin|verify|forgot|reset)\b/.test(path) || /^\/owners\/[\w-]+$/.test(path) ? 200 : 404;
  let ld = "", body = "", thin = false;
  const place = landing(path);
  if (place) {
    const p = new URLSearchParams({ kind: place.kind }); if (place.category) p.set("category", place.category); if (place.country) p.set("country", place.country);
    const r = await search(p);
    status = 200; title = place.title; thin = r.total === 0;
    desc = r.total ? `${r.total} ${r.total === 1 ? "listing" : "listings"}. ${place.intro}`.slice(0, 160) : place.intro.slice(0, 160);
    body = `<h1>${esc(place.h1)}</h1><p>${esc(place.intro)}</p><ul>${r.items.map((l: any) => `<li><a href="/listing/${l.id}">${esc(l.title)}</a>, ${esc(l.category)}, ${esc(l.country)}</li>`).join("")}</ul>`;
    ld = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "ItemList", name: place.title, numberOfItems: r.total,
      itemListElement: r.items.map((l: any, i: number) => ({ "@type": "ListItem", position: i + 1, url: `${APP_URL}/listing/${l.id}`, name: l.title })) }).replace(/</g, "\\u003c")}</script>`;
  }
  const guide = path.match(/^\/guides\/([\w-]+)$/) && GUIDES.find((g) => path === "/guides/" + g.slug);
  if (guide) {
    status = 200; title = guide.title; desc = guide.desc;
    body = `<h1>${esc(guide.title)}</h1>` + guide.body.split(/\n{2,}/).map((p) => (p.startsWith("## ") ? `<h2>${esc(p.slice(3))}</h2>` : `<p>${esc(p)}</p>`)).join("");
    ld = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: guide.title, description: guide.desc, publisher: { "@type": "Organization", name: "ONMCONNECT" } }).replace(/</g, "\\u003c")}</script>`;
  }
  const nm = path.match(/^\/news\/([\w-]+)$/);
  if (nm) {
    const [n] = await sql`select title, summary, body, published_at from news where slug = ${nm[1]} and published`;
    if (n) {
      status = 200; title = n.title; desc = n.summary.slice(0, 160);
      body = `<h1>${esc(n.title)}</h1>` + n.body.split(/\n{2,}/).map((p: string) => (p.startsWith("## ") ? `<h2>${esc(p.slice(3))}</h2>` : `<p>${esc(p)}</p>`)).join("");
      ld = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "NewsArticle", headline: n.title, description: desc, datePublished: n.published_at, publisher: { "@type": "Organization", name: "ONMCONNECT" } }).replace(/</g, "\\u003c")}</script>`;
    }
  }
  if (path === "/guides") body = `<h1>Mining guides</h1><ul>${GUIDES.map((g) => `<li><a href="/guides/${g.slug}">${esc(g.title)}</a></li>`).join("")}</ul>`;
  if (path === "/") ld = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }).replace(/</g, "\\u003c")}</script>`;
  const m = path.match(/^\/listing\/([0-9a-f-]{36})$/i);
  if (m) {
    const [l] = await sql`select l.title, l.description, l.category, l.country, l.price from listings l join users o on o.id = l.owner_id where l.id = ${m[1]} and ${visible()}`;
    if (l) {
      status = 200; title = `${l.title}, ${l.category} in ${l.country}`; desc = l.description.slice(0, 160);
      ld = `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: l.title, description: desc, category: l.category,
        ...(l.price ? { offers: { "@type": "Offer", price: String(l.price), priceCurrency: "USD" } } : {}) }).replace(/</g, "\\u003c")}</script>`;
    }
  }
  if (gate) { status = 200; title = "Sign in"; desc = ""; }
  const full = title === "ONMCONNECT" ? title : `${title} | ONMCONNECT`;
  const priv = !!gate || thin || /^\/(dashboard|messages|admin|verify|reset|forgot|unsubscribe)/.test(path);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title><meta name="description" content="${esc(desc)}">${gate ? `<meta name="owner-gate" content="${gate}">` : `<link rel="canonical" href="${esc(APP_URL + path)}">`}
<meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website">${gate ? "" : `<meta property="og:url" content="${esc(APP_URL + path)}">`}
<meta name="theme-color" content="#0a0a0b">${priv || status === 404 ? '<meta name="robots" content="noindex">' : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#0a0a0a"><link rel="stylesheet" href="/assets/main.css">${ld}</head>
<body><div id="root">${body || `<h1>${esc(title)}</h1><p>${esc(desc)}</p>`}</div><script type="module" src="/assets/main.js"></script></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": gate ? "no-store" : "no-cache", ...(gate ? { "referrer-policy": "no-referrer" } : {}) } });
}

function secure(r: Response) {
  r.headers.set("x-content-type-options", "nosniff");
  if (!r.headers.has("referrer-policy")) r.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  r.headers.set("x-frame-options", "DENY");
  if (!r.headers.has("content-security-policy"))
    r.headers.set("content-security-policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (PROD) r.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  return r;
}

export function start(port = Number(env.PORT || 3000)) {
  const server = Bun.serve<{ userId: string }, never>({
    port, maxRequestBodySize: 110 * 1024 * 1024,
    async fetch(req, srv) {
      const url = new URL(req.url);
      const path = url.pathname;
      const ip = (env.TRUST_PROXY === "true" ? req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() : null) || srv.requestIP(req)?.address || "?";
      try {
        if (path === "/ws") {
          const origin = req.headers.get("origin");
          const u = origin && origin !== new URL(APP_URL).origin ? null : await currentUser(req);
          if (u && srv.upgrade(req, { data: { userId: u.id } })) return undefined as any;
          return new Response("Unauthorized", { status: 401 });
        }
        if (path.startsWith("/api/")) {
          const webhook = path.startsWith("/api/webhooks/");
          // Cross-site request forgery: state-changing calls must come from our own origin.
          const origin = req.headers.get("origin");
          if (req.method !== "GET" && !webhook && origin && origin !== new URL(APP_URL).origin) return secure(json({ error: "Cross-origin request refused" }, 403));
          for (const r of routes) {
            const m = r.method === req.method && path.match(r.re);
            if (!m) continue;
            const ctx: Ctx = {
              req, url, ip, params: m.slice(1), user: webhook ? null : await currentUser(req),
              body: async () => {
                if (!req.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "JSON expected");
                const b = await req.json().catch(() => null);
                if (!b || typeof b !== "object") throw new HttpError(400, "Invalid request");
                return b;
              },
            };
            const out = await r.fn(ctx);
            return secure(out instanceof Response ? out : json(out));
          }
          return secure(json({ error: "Not found" }, 404));
        }
        if (path === "/health") return new Response("ok");
        if (path === "/robots.txt") return new Response(`User-agent: *\nDisallow: /dashboard\nDisallow: /messages\nDisallow: /api/\nAllow: /api/files/\nSitemap: ${APP_URL}/sitemap.xml\n`);
        if (path === "/sitemap.xml") {
          const rows = await sql`select l.id from listings l join users o on o.id = l.owner_id where ${visible()} limit 5000`;
          // Search-friendly pages are listed only while they have something to show.
          const pairs = await sql`select l.kind, l.category, l.country from listings l join users o on o.id = l.owner_id where ${visible()} group by 1, 2, 3`;
          const pages = new Set<string>();
          for (const x of pairs) {
            const c = LANDING_COUNTRIES.includes(x.country) ? slug(x.country) : "", m = LANDING_MINERALS.includes(x.category) ? slug(x.category) : "";
            if (x.kind === "mineral" && m) { pages.add(`/minerals/${m}`); if (c) pages.add(`/minerals/${m}/${c}`); }
            if (x.kind === "mine" && c) pages.add(`/mines-for-sale/${c}`);
            if (x.kind === "opportunity" && c) pages.add(`/investments/${c}`);
          }
          const hidden = new Set(["/login", "/register", "/unsubscribe", "/terms", "/privacy"]);
          const urls = [...Object.keys(PAGES).filter((p) => !hidden.has(p)), ...GUIDES.map((g) => "/guides/" + g.slug), ...(await sql`select slug from news where published`).map((n: any) => "/news/" + n.slug), ...pages, ...rows.map((r: any) => "/listing/" + r.id)];
          return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(APP_URL + u)}</loc></url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml" } });
        }
        if (/\.\w+$/.test(path)) {
          const file = resolve(PUBLIC, "." + decodeURIComponent(path));
          if (file.startsWith(PUBLIC + "/") && (await Bun.file(file).exists())) return secure(new Response(Bun.file(file)));
          return new Response("Not found", { status: 404 });
        }
        if (ADMIN_PATH && path === "/" + ADMIN_PATH)
          return secure(await page(path, ADMIN_SETUP_KEY && OWNER_EMAIL && !(await ownerExists()) ? "setup" : "signin"));
        // With a secret address set, /admin does not exist at all.
        return secure(await page(path === "/admin" && (ADMIN_PATH || (await currentUser(req))?.role !== "admin") ? "/not-found" : path));
      } catch (e: any) {
        if (e instanceof HttpError) return secure(json({ error: e.message }, e.status));
        console.error(e);
        return secure(json({ error: "Something went wrong. Please try again." }, 500));
      }
    },
    websocket: { open(ws) { ws.subscribe("user:" + ws.data.userId); }, message() {} },
  });
  setPublisher((userId, payload) => server.publish("user:" + userId, JSON.stringify(payload)));
  return server;
}

if (import.meta.main) {
  if (PROD && !env.APP_URL?.startsWith("https://")) throw new Error("Set APP_URL to your https:// address");
  await migrate();
  if (PROD && !OWNER_EMAIL) console.warn("OWNER_EMAIL is not set: nobody is made administrator automatically");
  if (PROD && (!ADMIN_PATH || !ADMIN_SETUP_KEY)) console.warn("Set ADMIN_PATH (8+ characters: a-z, 0-9, -) and ADMIN_SETUP_KEY (16+ characters) to hide the admin area and create the owner account");
  const server = start();
  console.log(`ONMCONNECT on ${APP_URL} (port ${server.port})`);
  const tick = () => runJobs().catch((e) => console.error("jobs", e.message));
  tick(); setInterval(tick, 30 * 60e3); setInterval(() => flushEmails().catch(() => {}), 60e3);
}
