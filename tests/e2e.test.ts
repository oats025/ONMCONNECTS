// Needs an EMPTY PostgreSQL database in DATABASE_URL (it is wiped). Run: DATABASE_URL=... bun test
import { test, expect, beforeAll, afterAll } from "bun:test";
import { createHmac } from "node:crypto";

const PORT = 3911, BASE = `http://localhost:${PORT}`, GW = 3912;
Object.assign(process.env, {
  TRUST_PROXY: "true", OWNER_EMAIL: "Boss@Example.com", ADMIN_PATH: "hq-test-door", ADMIN_SETUP_KEY: "setup-key-for-tests-only", APP_URL: BASE, DATA_DIR: "/tmp/onm-test-data",
  STRIPE_SECRET_KEY: "sk_test", STRIPE_WEBHOOK_SECRET: "whsec", STRIPE_API_BASE: `http://localhost:${GW}`,
  PAYPAL_CLIENT_ID: "id", PAYPAL_CLIENT_SECRET: "s", PAYPAL_PLAN_ID: "P-1", PAYPAL_WEBHOOK_ID: "W", PAYPAL_API_BASE: `http://localhost:${GW}`,
  DPO_COMPANY_TOKEN: "ct", DPO_SERVICE_TYPE: "1", DPO_API_URL: `http://localhost:${GW}/dpo`,
  NOWPAYMENTS_API_KEY: "n", NOWPAYMENTS_IPN_SECRET: "ipn", NOWPAYMENTS_API_BASE: `http://localhost:${GW}`,
  RESEND_API_KEY: "re", RESEND_API_BASE: `http://localhost:${GW}`,
});

const payouts: { body: string; key: string | null }[] = [];
const mail: { to: string; subject: string; text: string }[] = [];
let cryptoRef = "", server: any, gateway: any, sql: any, jobs: any;

beforeAll(async () => {
  gateway = Bun.serve({ port: GW, async fetch(req) {
    const p = new URL(req.url).pathname, body = await req.text();
    const J = (x: unknown) => Response.json(x);
    if (p === "/emails") { const m = JSON.parse(body); mail.push({ to: m.to[0], subject: m.subject, text: m.text }); return J({}); }
    if (p === "/v1/balance") return J({ available: [{ currency: "usd", amount: 20000 }], pending: [{ currency: "usd", amount: 5000 }] });
    if (p === "/v1/payouts") { payouts.push({ body, key: req.headers.get("idempotency-key") }); return J({ id: "po_" + payouts.length }); }
    if (p === "/v1/checkout/sessions") return J({ url: "https://stripe.test/pay" });
    if (p.startsWith("/v1/subscriptions/")) return J({});
    if (p === "/v1/oauth2/token") return J({ access_token: "t" });
    if (p === "/v1/notifications/verify-webhook-signature") return J({ verification_status: "SUCCESS" });
    if (p === "/v1/billing/subscriptions") return J({ id: "I-PP", links: [{ rel: "approve", href: "https://paypal.test/a" }] });
    if (p === "/dpo") return new Response(body.includes("createToken") ? "<API3G><Result>000</Result><TransToken>DPO-TOKEN-1</TransToken></API3G>" : "<API3G><Result>000</Result></API3G>");
    if (p === "/v1/invoice") { cryptoRef = JSON.parse(body).order_id; return J({ invoice_url: "https://crypto.test" }); }
    if (p === "/v1/payment/77") return J({ payment_status: "finished", order_id: cryptoRef, price_amount: 50, price_currency: "usd" });
    return new Response("unknown", { status: 404 });
  } });
  const lib = await import("../server/lib"); sql = lib.sql;
  await sql.unsafe("drop schema public cascade; create schema public;");
  const app = await import("../server/index"); await app.migrate(); await app.migrate();
  server = app.start(PORT); jobs = await import("../server/jobs");
});
afterAll(async () => { server.stop(true); gateway.stop(true); await sql.close(); });

type Client = { cookie: string; id: string; email: string };
async function req(c: Client | null, method: string, path: string, body?: any, headers: Record<string, string> = {}) {
  const form = body instanceof FormData, raw = typeof body === "string";
  const r = await fetch(BASE + path, { method, redirect: "manual", headers: { ...(c ? { cookie: c.cookie } : {}), ...(body && !form ? { "content-type": "application/json" } : {}), ...headers }, body: body ? (form || raw ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let data: any = t; try { data = JSON.parse(t); } catch {}
  return { status: r.status, data, headers: r.headers };
}
const waitMail = async (to: string, subject: RegExp) => { for (let i = 0; i < 100; i++) { const m = mail.findLast((x) => x.to === to && subject.test(x.subject)); if (m) return m; await Bun.sleep(30); } throw new Error("no email " + subject + " to " + to); };
async function join(email: string, account_type: string, verify = true, extra: object = {}): Promise<Client> {
  const r = await req(null, "POST", "/api/register", { email, account_type, full_name: email.split("@")[0], company: email.split("@")[0] + " Ltd", phone: "+000" + Math.random().toString().slice(2, 9), country: "Namibia", password: "correct-horse-battery", accept_terms: true, role: "admin", ...extra }, { "x-forwarded-for": email });
  expect(r.status).toBe(201);
  const c = { cookie: r.headers.get("set-cookie")!.split(";")[0], id: r.data.user.id, email };
  if (verify) { const token = (await waitMail(email, /Verify/)).text.match(/token=([\w-]+)/)![1]; expect((await req(null, "POST", "/api/verify", { token })).status).toBe(200); }
  return c;
}
const me = async (c: Client) => (await req(c, "GET", "/api/me")).data.user;
const upload = (c: Client, purpose: string, bytes: string, name: string, listing?: string) => { const f = new FormData(); f.set("file", new File([bytes], name)); f.set("purpose", purpose); if (listing) f.set("listing_id", listing); return req(c, "POST", "/api/files", f); };
const mine = { kind: "mine", title: "Northern Test Mine", category: "Copper", country: "Namibia", location: "Tsumeb", price: 2500000, op_status: "Producing", ownership: "100% owned", licence_number: "ML-1", licence_authority: "Department of Mines", licence_expiry: "2031-01-01", reserves: "10Mt", capacity: "1Mt", infrastructure: "Plant", description: "A test operation", seller_contact: "secret@example.com" };
const mineral = { kind: "mineral", title: "Chrome concentrate", category: "Chrome", country: "South Africa", location: "Rustenburg", quantity: 5000, unit: "tonnes", price: 220, price_unit: "tonne", grade: 42, grade_unit: "%", capacity: "500 t/month", min_order: "100 t", export: "Available for export", description: "Test concentrate" };

let admin: Client, owner: Client, investor: Client, other: Client, mineId: string, chromeId: string, convId: string, assay: string, licence: string;
const expire = (c: Client) => sql`update users set trial_ends_at = now() - interval '1 day', paid_until = null where id = ${c.id}`;

test("registration, verification and trial", async () => {
  admin = await join("admin@example.com", "investor");
  expect((await me(admin)).role).toBe("user"); // role cannot be chosen at sign-up
  await sql`update users set role = 'admin' where id = ${admin.id}`;
  owner = await join("owner@example.com", "mine_owner", false);
  expect((await me(owner)).membership.state).toBe("unverified");
  expect((await req(owner, "POST", "/api/listings", mine)).status).toBe(403);
  const token = (await waitMail(owner.email, /Verify/)).text.match(/token=([\w-]+)/)![1];
  await req(null, "POST", "/api/verify", { token });
  expect((await req(null, "POST", "/api/verify", { token })).status).toBe(400);
  const m = (await me(owner)).membership;
  expect(m.state).toBe("trial");
  expect(Math.round((new Date(m.trial_ends_at).getTime() - Date.now()) / 864e5)).toBe(7);
  investor = await join("investor@example.com", "investor"); other = await join("other@example.com", "mineral_buyer");
  expect((await me(owner)).password_hash).toBeUndefined();
});

test("listings are moderated, searchable, and gate private fields", async () => {
  expect((await req(investor, "POST", "/api/listings", mine)).status).toBe(403); // buyers do not publish
  expect((await req(owner, "POST", "/api/listings", { ...mine, licence_expiry: "2001-01-01" })).status).toBe(400);
  mineId = (await req(owner, "POST", "/api/listings", mine)).data.id;
  chromeId = (await req(owner, "POST", "/api/listings", mineral)).data.id;
  expect((await req(null, "GET", `/api/listings/${mineId}`)).status).toBe(404);
  assay = (await upload(owner, "assay", "%PDF-1.4 assay", "assay.pdf", mineId)).data.id;
  licence = (await upload(owner, "licence", "%PDF-1.4 licence", "licence.pdf", mineId)).data.id;
  expect((await upload(owner, "photo", "<svg onload=alert(1)>", "x.png", mineId)).status).toBe(415);
  expect((await upload(other, "assay", "%PDF-x", "x.pdf", mineId)).status).toBe(404);
  expect((await req(owner, "POST", `/api/admin/listings/${mineId}`, { action: "approve" })).status).toBe(404);
  for (const id of [mineId, chromeId]) expect((await req(admin, "POST", `/api/admin/listings/${id}`, { action: "approve" })).status).toBe(200);
  const anon = (await req(null, "GET", `/api/listings/${mineId}`)).data;
  expect(anon.contact).toBeNull(); expect(anon.details.seller_contact).toBeUndefined(); expect(anon.details.reserves).toBe("10Mt");
  expect(JSON.stringify(anon)).not.toContain(owner.email);
  expect(anon.files.map((f: any) => f.purpose)).toEqual(["assay"]); expect(anon.files[0].locked).toBe(true);
  expect((await req(null, "GET", `/api/files/${assay}`)).status).toBe(404);
  expect((await req(investor, "GET", `/api/files/${assay}`)).status).toBe(200);
  expect((await req(investor, "GET", `/api/files/${licence}`)).status).toBe(404);
  expect((await req(admin, "GET", `/api/files/${licence}`)).status).toBe(200);
  expect((await req(investor, "GET", `/api/listings/${mineId}`)).data.details.seller_contact).toBe("secret@example.com");
  const s = async (q: string) => (await req(null, "GET", "/api/listings?" + q)).data.items.map((l: any) => l.title);
  expect(await s("kind=mine&country=Namibia&category=Copper&op_status=Producing&max_price=3000000")).toEqual([mine.title]);
  expect(await s("kind=mine&max_price=10")).toEqual([]);
  expect(await s("kind=mineral&q=chrome&min_grade=40&min_quantity=1000&sort=quantity")).toEqual([mineral.title]);
  expect(await s("kind=mineral&q=%25%27%3B--")).toEqual([]);
  expect((await req(owner, "PUT", `/api/listings/${chromeId}`, { ...mineral, price: 230 })).status).toBe(200);
  expect(await s("kind=mineral")).toEqual([]); // edits go back to review
  await req(admin, "POST", `/api/admin/listings/${chromeId}`, { action: "approve" });
  expect((await req(admin, "POST", `/api/admin/listings/${mineId}`, { action: "verify_licence" })).status).toBe(200);
  const page = await req(null, "GET", `/listing/${mineId}`);
  expect(page.data).toContain("<title>Northern Test Mine, Copper in Namibia | ONMCONNECT</title>");
  expect((await req(null, "GET", "/sitemap.xml")).data).toContain(mineId);
  expect((await req(null, "GET", "/..%2fserver%2flib.ts")).status).toBe(404);
});

test("private messaging, read receipts, realtime, attachments, block and report", async () => {
  const events: any[] = [];
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { cookie: owner.cookie } } as any);
  ws.onmessage = (e) => events.push(JSON.parse(String(e.data)));
  await new Promise((r) => (ws.onopen = r));
  const file = (await upload(investor, "attachment", "%PDF-1.4 offer", "offer.pdf")).data.id;
  convId = (await req(investor, "POST", "/api/conversations", { listing_id: mineId, body: "Interested", files: [file] })).data.id;
  await Bun.sleep(100);
  expect(events.some((e) => e.type === "message")).toBe(true); ws.close();
  expect((await req(owner, "GET", "/api/me")).data.unread).toBe(1);
  expect((await req(other, "GET", `/api/conversations/${convId}`)).status).toBe(404);
  expect((await req(other, "GET", `/api/files/${file}`)).status).toBe(404);
  expect((await req(owner, "GET", `/api/files/${file}`)).status).toBe(200);
  await req(owner, "GET", `/api/conversations/${convId}`);
  expect((await req(investor, "GET", `/api/conversations/${convId}`)).data.messages[0].read_at).toBeTruthy();
  await req(owner, "POST", `/api/blocks/${investor.id}`, {});
  expect((await req(investor, "POST", `/api/conversations/${convId}`, { body: "hi" })).status).toBe(403);
  await req(owner, "POST", `/api/blocks/${investor.id}`, {});
  expect((await req(admin, "GET", `/api/conversations/${convId}`)).status).toBe(404);
  expect((await req(owner, "POST", "/api/reports", { conversation_id: convId, reason: "Other" })).status).toBe(200);
  const rep = (await req(admin, "GET", "/api/admin/reports")).data[0];
  expect((await req(admin, "GET", `/api/admin/reports/${rep.id}/messages`)).data.length).toBe(1);
  expect((await req(investor, "POST", `/api/saved/${mineId}`, {})).data.saved).toBe(true);
  expect((await req(investor, "GET", "/api/me/saved")).data.length).toBe(1);
});

test("expiry locks premium features and hides listings; reminders send once", async () => {
  await expire(investor); await expire(owner);
  expect((await req(investor, "POST", "/api/conversations", { listing_id: chromeId, body: "x" })).status).toBe(402);
  expect((await req(investor, "POST", `/api/conversations/${convId}`, { body: "x" })).status).toBe(402);
  expect((await req(investor, "GET", `/api/conversations/${convId}`)).status).toBe(200);
  expect((await req(owner, "POST", "/api/listings", mineral)).status).toBe(402);
  expect((await req(null, "GET", "/api/listings?kind=mine")).data.total).toBe(0);
  await jobs.runJobs(); await jobs.runJobs(); await Bun.sleep(300);
  expect(mail.filter((m) => m.to === investor.email && /trial has ended/.test(m.subject)).length).toBe(1);
});

test("a card sign-up made during the trial keeps access until the first charge arrives", async () => {
  const t = await join("early@example.com", "investor");
  await req(t, "POST", "/api/billing/checkout", { provider: "stripe" });
  await stripeEvent({ type: "checkout.session.completed", data: { object: { client_reference_id: t.id, subscription: "sub_early" } } });
  await sql`update subscriptions set created_at = now() - interval '2 days' where provider_ref = 'sub_early'`;
  await expire(t);
  expect((await me(t)).membership.state).toBe("trial");
  await sql`update users set trial_ends_at = now() - interval '4 days' where id = ${t.id}`;
  await sql`update subscriptions set created_at = now() - interval '6 days' where provider_ref = 'sub_early'`;
  expect((await me(t)).membership.state).toBe("expired");
  await sql`delete from users where id = ${t.id}`;
});

const stripeEvent = (e: unknown, secret = "whsec") => { const raw = JSON.stringify(e), t = Math.floor(Date.now() / 1000); return req(null, "POST", "/api/webhooks/stripe", raw, { "stripe-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}` }); };
const days = (d: string) => Math.round((new Date(d).getTime() - Date.now()) / 864e5);

test("Stripe: signed webhooks activate once, restore listings, cancel", async () => {
  expect((await req(owner, "POST", "/api/billing/checkout", { provider: "stripe" })).data.url).toContain("stripe.test");
  await stripeEvent({ type: "checkout.session.completed", data: { object: { client_reference_id: owner.id, subscription: "sub_1" } } });
  const invoice = { type: "invoice.paid", data: { object: { id: "in_1", amount_paid: 5000, currency: "usd", subscription: "sub_1" } } };
  expect((await stripeEvent(invoice, "forged")).status).toBe(400);
  expect((await me(owner)).membership.state).toBe("expired");
  await stripeEvent(invoice); await stripeEvent(invoice);
  const m = (await me(owner)).membership;
  expect(m.state).toBe("active"); expect(m.auto_renew).toBe(true); expect(days(m.paid_until)).toBeLessThan(32);
  expect((await req(null, "GET", "/api/listings?kind=mine")).data.total).toBe(1);
  expect((await req(owner, "POST", "/api/billing/checkout", { provider: "stripe" })).status).toBe(409);
  expect((await req(owner, "POST", "/api/billing/cancel", {})).status).toBe(200);
  const after = (await me(owner)).membership;
  expect(after.auto_renew).toBe(false); expect(after.state).toBe("active");
});

test("DPO card payments credit only once DPO confirms", async () => {
  const dp = await join("dp@example.com", "investor"); await expire(dp);
  const r = (await req(dp, "POST", "/api/billing/checkout", { provider: "dpo" })).data;
  expect((await me(dp)).membership.state).toBe("expired");
  expect((await req(dp, "POST", "/api/billing/confirm", { provider: "dpo", ref: r.ref })).data.state).toBe("active");
  const until = (await me(dp)).membership.paid_until;
  await req(dp, "POST", "/api/billing/confirm", { provider: "dpo", ref: r.ref }); await jobs.runJobs();
  expect((await me(dp)).membership.paid_until).toBe(until); // never credited twice
  const stats = (await req(admin, "GET", "/api/admin/stats")).data;
  expect(stats.paying).toBe(2); expect(stats.revenue_total).toBe(100); expect(stats.mrr).toBe(0);
});

test("crypto requires a correctly signed notice, and only the chosen methods exist", async () => {
  const cr = await join("crypto@example.com", "investor"); await expire(cr);
  await req(cr, "POST", "/api/billing/checkout", { provider: "nowpayments" });
  const body = { payment_status: "finished", payment_id: 77, order_id: cryptoRef };
  const sig = createHmac("sha512", "ipn").update(JSON.stringify({ order_id: cryptoRef, payment_id: 77, payment_status: "finished" })).digest("hex");
  expect((await req(null, "POST", "/api/webhooks/nowpayments", body, { "x-nowpayments-sig": "bad" })).status).toBe(400);
  expect((await req(null, "POST", "/api/webhooks/nowpayments", body, { "x-nowpayments-sig": sig })).status).toBe(200);
  expect((await me(cr)).membership.state).toBe("active");

  const list = (await req(null, "GET", "/api/billing/providers")).data;
  expect(list.map((p: any) => p.id)).toEqual(["stripe", "paypal", "dpo", "nowpayments"]);
  for (const provider of ["manual", "payfast"]) expect((await req(cr, "POST", "/api/billing/checkout", { provider })).status).toBe(400);
  expect((await req(cr, "GET", "/api/admin/gateways")).status).toBe(404);
  expect((await req(admin, "GET", "/api/admin/gateways")).data.every((g: any) => g.enabled)).toBe(true);
});

test("only the owner's verified email gets the admin panel", async () => {
  const boss = await join("boss@example.com", "investor", false);
  expect((await req(boss, "GET", "/api/admin/stats")).status).toBe(404); // registering the address is not enough
  const token = (await waitMail(boss.email, /Verify/)).text.match(/token=([\w-]+)/)![1];
  await req(null, "POST", "/api/verify", { token });
  expect((await req(boss, "GET", "/api/admin/stats")).status).toBe(200);
  expect((await req(admin, "GET", "/api/admin/stats")).status).toBe(404); // every other administrator is removed
  expect((await req(null, "GET", "/api/admin/stats")).status).toBe(404);
  await sql`update users set role = 'admin' where id = ${admin.id}`; // restore for the tests below
});

test("analytics and wallet are for the owner only", async () => {
  const boss = { cookie: (await req(null, "POST", "/api/login", { email: "boss@example.com", password: "correct-horse-battery" }, { "x-forwarded-for": "boss-login" })).headers.get("set-cookie")!.split(";")[0], id: "", email: "boss@example.com" };
  await sql`update users set role = 'admin' where email = 'boss@example.com'`;
  await sql`update users set role = 'user' where id = ${admin.id}`;
  for (const who of [null, investor, admin]) {
    for (const path of ["/api/admin/analytics", "/api/admin/wallet"]) expect((await req(who, "GET", path)).status).toBe(404);
    expect((await req(who, "POST", "/api/admin/wallet/withdraw", { amount: "1", password: "correct-horse-battery", request_id: crypto.randomUUID() })).status).toBe(404);
    expect((await req(who, "GET", "/admin")).status).toBe(404); // the page does not exist for others
  }
  expect((await req(boss, "GET", "/admin")).status).toBe(404); // moved to the secret address

  // visits: counted without cookies; the owner and bots are left out
  const visit = (who: Client | null, ip: string, agent = "Mozilla/5.0") => req(who, "POST", "/api/visit", { path: "/pricing" }, { "x-forwarded-for": ip, "user-agent": agent });
  await visit(null, "1.1.1.1"); await visit(null, "1.1.1.1"); await visit(null, "2.2.2.2"); await visit(boss, "3.3.3.3"); await visit(null, "4.4.4.4", "Googlebot");
  const a = (await req(boss, "GET", "/api/admin/analytics")).data;
  expect(a.daily.at(-1).visitors).toBe(2); expect(a.daily.at(-1).views).toBe(3); expect(a.monthly.length).toBe(12);

  const take = (amount: string, password = "correct-horse-battery", request_id: string = crypto.randomUUID()) => req(boss, "POST", "/api/admin/wallet/withdraw", { amount, password, request_id });
  expect((await take("50", "wrong-password")).status).toBe(403);
  expect((await take("200.01")).status).toBe(400); // more than is available
  expect((await take("-5")).status).toBe(400);
  expect(payouts.length).toBe(0);
  const id = crypto.randomUUID();
  expect((await take("150.50", "correct-horse-battery", id)).status).toBe(200);
  expect((await take("150.50", "correct-horse-battery", id)).status).toBe(409); // never sent twice
  expect(payouts.length).toBe(1); expect(payouts[0]!.body).toContain("amount=15050"); expect(payouts[0]!.key).toBe("onm-" + id);
  await req(boss, "POST", "/api/admin/wallet/record", { provider: "dpo", amount: "20" });
  const w = (await req(boss, "GET", "/api/admin/wallet")).data;
  expect(w.stripe.available_cents).toBe(20000);
  expect(w.accounts.find((x: any) => x.id === "stripe").withdrawn_cents).toBe(15050);
  expect(w.accounts.find((x: any) => x.id === "dpo").withdrawn_cents).toBe(2000);
  const sent = w.history.find((h: any) => h.provider === "stripe");
  expect((await req(boss, "POST", `/api/admin/wallet/remove/${sent.id}`, {})).status).toBe(404);
  await sql`update users set role = 'admin' where id = ${admin.id}`;
});

test("account security: reset, suspension, cross-origin, content", async () => {
  expect((await req(null, "POST", "/api/forgot", { email: "nobody@example.com" })).status).toBe(200);
  await req(null, "POST", "/api/forgot", { email: investor.email });
  const token = (await waitMail(investor.email, /Reset/)).text.match(/token=([\w-]+)/)![1];
  expect((await req(null, "POST", "/api/reset", { token, password: "a-brand-new-password" })).status).toBe(200);
  expect((await req(investor, "GET", "/api/me")).data.user).toBeNull();
  expect((await req(null, "POST", "/api/login", { email: investor.email, password: "a-brand-new-password" })).status).toBe(200);
  expect((await req(owner, "POST", "/api/logout", {}, { origin: "https://evil.example" })).status).toBe(403);
  await req(admin, "POST", `/api/admin/users/${owner.id}`, { action: "suspend" });
  expect((await me(owner))).toBeNull();
  expect((await req(null, "GET", "/api/listings?kind=mine")).data.total).toBe(0);
  await req(admin, "PUT", "/api/admin/content", { key: "announcement", value: "Hello" });
  expect((await req(null, "GET", "/api/content")).data.announcement).toBe("Hello");
  for (let i = 0; i < 10; i++) await req(null, "POST", "/api/login", { email: "x@example.com", password: "wrong" });
  expect((await req(null, "POST", "/api/login", { email: "x@example.com", password: "wrong" })).status).toBe(429);
});

test("owner sign-up happens once, at the secret address, with the setup key", async () => {
  await sql`delete from users where lower(email) = 'boss@example.com'`;
  const open = (await req(null, "GET", "/hq-test-door")).data;
  expect(open).toContain('name="owner-gate" content="setup"'); expect(open).toContain("noindex");
  for (const path of ["/admin", "/hq-test-doors"]) expect((await req(null, "GET", path)).status).toBe(404);
  for (const path of ["/", "/sitemap.xml", "/robots.txt", "/assets/main.js"]) expect(String((await req(null, "GET", path)).data)).not.toContain("hq-test-door");
  const form = { path: "/hq-test-door", full_name: "The Owner", email: "boss@example.com", password: "a-long-owner-password", key: "setup-key-for-tests-only" };
  const setup = (change: object, ip: string) => req(null, "POST", "/api/owner/setup", { ...form, ...change }, { "x-forwarded-for": ip });
  expect((await setup({ path: "/admin" }, "9.0.0.1")).status).toBe(404);
  expect((await setup({ key: "wrong-key-wrong-key" }, "9.0.0.2")).status).toBe(400);
  expect((await setup({ email: "intruder@example.com" }, "9.0.0.3")).status).toBe(400);
  expect((await setup({ password: "short" }, "9.0.0.4")).status).toBe(400);
  const made = await setup({}, "9.0.0.5");
  expect(made.status).toBe(201);
  const boss = { cookie: made.headers.get("set-cookie")!.split(";")[0], id: "", email: "boss@example.com" };
  expect((await req(boss, "GET", "/api/admin/stats")).status).toBe(200);
  expect((await me(boss)).admin_path).toBe("hq-test-door");
  expect((await me(investor))?.admin_path).toBeUndefined();
  expect((await setup({}, "9.0.0.6")).status).toBe(404); // closed for good
  expect((await req(null, "GET", "/hq-test-door")).data).toContain('content="signin"');
  expect(JSON.stringify((await req(null, "GET", "/api/owners")).data)).not.toContain("The Owner");
});

test("PayPal subscriptions are credited only after PayPal's signed notice", async () => {
  const pp = await join("pp@example.com", "investor"); await expire(pp);
  expect((await req(pp, "POST", "/api/billing/checkout", { provider: "paypal" })).data.url).toContain("paypal.test");
  expect((await me(pp)).membership.state).toBe("expired");
  await req(null, "POST", "/api/webhooks/paypal", { event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE1", billing_agreement_id: "I-PP", amount: { total: "50.00", currency: "USD" } } });
  expect((await me(pp)).membership.state).toBe("active");
  await req(null, "POST", "/api/webhooks/paypal", { event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE1", billing_agreement_id: "I-PP", amount: { total: "50.00", currency: "USD" } } });
  expect((await sql`select count(*)::int as n from payments where provider = 'paypal'`)[0].n).toBe(1); // never twice
});

test("search-friendly pages, guides and the sitemap only list what exists", async () => {
  await sql`update users set trial_ends_at = now() + interval '5 days', suspended = false, email_verified = true, paid_until = null where id = ${owner.id}`;
  await sql`update listings set status = 'approved', approved_at = now() - interval '10 days' where id in (${mineId}, ${chromeId})`;
  const get = async (p: string) => { const r = await req(null, "GET", p); return { status: r.status, html: String(r.data) }; };
  const full = await get("/minerals/chrome/south-africa");
  expect(full.status).toBe(200); expect(full.html).toContain("Chrome concentrate"); expect(full.html).not.toContain("noindex");
  expect((await get("/mines-for-sale/namibia")).html).toContain("Northern Test Mine");
  const empty = await get("/minerals/chrome/zambia");
  expect(empty.status).toBe(200); expect(empty.html).toContain("noindex"); // nothing to show yet, so search engines are told to skip it
  for (const p of ["/minerals/unobtanium", "/minerals/chrome/narnia", "/mines-for-sale/other", "/investments/zambia/extra", "/guides/nope"]) expect((await get(p)).status).toBe(404);
  expect((await get("/guides/how-to-check-a-mining-licence")).html).toContain("Article");
  expect((await get("/guides")).status).toBe(200);
  expect((await get("/")).html).toContain("FAQPage");
  const map = (await get("/sitemap.xml")).html;
  expect(map).toContain("/minerals/chrome/south-africa"); expect(map).toContain("/guides/how-to-avoid-mineral-trading-scams"); expect(map).toContain("/mines-for-sale/namibia");
  expect(map).not.toContain("/minerals/chrome/zambia"); expect(map).not.toContain("/login");
  const ex = (await req(null, "GET", "/api/explore")).data;
  expect(ex.minerals.find((m: any) => m.name === "Chrome").n).toBeGreaterThan(0);
});

test("referrals reward the inviter once, after the first full payment", async () => {
  const inviter = await join("inviter@example.com", "investor");
  const link = (await req(inviter, "GET", "/api/referrals")).data;
  expect(link.link).toContain("/register?ref=" + link.code);
  expect((await req(inviter, "GET", "/api/referrals")).data.code).toBe(link.code); // stable
  const bogus = await join("bogus-ref@example.com", "investor", true, { ref: "NOSUCHCODE" }); // an unknown code is simply ignored
  expect((await sql`select 1 from referrals where referred = ${bogus.id}`).length).toBe(0);
  const friend = await join("friend@example.com", "investor", true, { ref: link.code.toLowerCase() });
  expect((await req(inviter, "GET", "/api/referrals")).data.invited).toBe(1);
  const until = async () => new Date((await sql`select paid_until from users where id = ${inviter.id}`)[0].paid_until ?? 0).getTime();
  const before = await until();
  const core = await import("../server/billing-core");
  await core.settle(friend.id, "stripe", "ref-1", 100); // too small to count as a payment
  expect(await until()).toBe(before);
  await core.settle(friend.id, "stripe", "ref-2", 5000);
  const first = await until();
  expect(first - Date.now()).toBeGreaterThan(29 * 864e5);
  await core.settle(friend.id, "stripe", "ref-3", 5000); // a second payment from the same friend earns nothing more
  expect(await until()).toBe(first);
  const after = (await req(inviter, "GET", "/api/referrals")).data;
  expect(after.rewarded).toBe(1); expect(after.days_earned).toBe(30);
  expect((await waitMail("inviter@example.com", /free membership days/)).text).toContain("30 free days");
  expect((await req(null, "GET", "/api/referrals")).status).toBe(401);
});

test("saved searches email new matches once a day, and one tap stops them", async () => {
  const saver = await join("saver@example.com", "mineral_buyer"), seller = await join("alertseller@example.com", "mine_owner");
  const post = (params: object, kind = "mineral") => req(saver, "POST", "/api/searches", { kind, params });
  expect((await post({})).status).toBe(400); // an empty search would match everything
  expect((await post({ category: "Chrome", evil: "x" })).status).toBe(200);
  expect((await post({ category: "Chrome" })).status).toBe(200); // saving the same search twice keeps one
  expect((await req(saver, "GET", "/api/searches")).data.items.length).toBe(1);
  expect((await req(null, "GET", "/api/searches")).status).toBe(401);
  const jobs = await import("../server/jobs"), growth = await import("../server/growth");
  const mails = () => mail.filter((m) => m.to === "saver@example.com" && /match your alerts/.test(m.subject)).length;
  await growth.runAlerts(); expect(mails()).toBe(0); // just saved, not due yet
  const made = await req(seller, "POST", "/api/listings", { ...mineral, title: "Fresh chrome lot" }); expect(made.status).toBe(201); const fresh = made.data.id;
  await sql`update saved_searches set last_checked = now() - interval '2 days'`;
  await growth.runAlerts(); expect(mails()).toBe(0); // not approved yet, so nothing to tell
  await req(null, "POST", "/api/admin/listings/" + fresh, { action: "approve" }); // only admins may; this must not work
  await sql`update listings set status = 'approved', approved_at = now() where id = ${fresh}`;
  await sql`update saved_searches set last_checked = now() - interval '2 days'`;
  await growth.runAlerts(); await waitMail("saver@example.com", /match your alerts/);
  expect(mails()).toBe(1);
  const note = mail.findLast((m) => m.to === "saver@example.com" && /match your alerts/.test(m.subject))!;
  expect(note.text).toContain("Fresh chrome lot"); expect(note.text).toContain("/listing/" + fresh); expect(note.text).not.toContain("Chrome concentrate");
  await growth.runAlerts(); await Bun.sleep(300); expect(mails()).toBe(1); // never twice for the same listing
  const token = note.text.match(/unsubscribe\?token=([0-9a-f]{32})/)![1];
  expect((await req(null, "POST", "/api/alerts/unsubscribe", { token: "0".repeat(32) })).status).toBe(400);
  expect((await req(null, "POST", "/api/alerts/unsubscribe", { token })).status).toBe(200);
  const later = (await req(seller, "POST", "/api/listings", { ...mineral, title: "Later chrome lot" })).data.id;
  await sql`update listings set status = 'approved', approved_at = now() where id = ${later}`;
  await sql`update saved_searches set last_checked = now() - interval '2 days'`;
  await growth.runAlerts(); await Bun.sleep(300); expect(mails()).toBe(1); // stopped
  await req(saver, "POST", "/api/alerts/toggle", { on: true });
  const other2 = (await req(saver, "GET", "/api/searches")).data;
  expect(other2.alerts_off).toBe(false);
  await req(saver, "POST", `/api/searches/remove/${other2.items[0].id}`, {});
  expect((await req(saver, "GET", "/api/searches")).data.items.length).toBe(0);
});

test("two-step sign-in, reviews, broadcast and document expiry", async () => {
  const { totp } = await import("../server/extras");
  const a = await join("rv1@example.com", "investor"), b = await join("rv2@example.com", "mine_owner");
  // two-step sign-in
  const start = (await req(a, "POST", "/api/2fa/start", {})).data;
  expect((await req(a, "POST", "/api/2fa/enable", { code: "000000" })).status).toBe(400);
  expect((await req(a, "POST", "/api/2fa/enable", { code: totp(start.secret) })).status).toBe(200);
  expect(JSON.stringify((await req(a, "GET", "/api/me")).data)).not.toContain(start.secret); // the secret never comes back
  const login = (code?: string) => req(null, "POST", "/api/login", { email: a.email, password: "correct-horse-battery", ...(code ? { code } : {}) });
  expect((await login()).data.need_code).toBe(true);
  expect((await login("123456")).status).toBe(401);
  const ok = await login(totp(start.secret)); expect(ok.status).toBe(200); expect(ok.headers.get("set-cookie")).toContain("onm_session");
  // reviews need a real two-way conversation
  expect((await req(a, "POST", `/api/reviews/${b.id}`, { rating: 5, body: "Great" })).status).toBe(403);
  const conv = (await req(a, "POST", "/api/conversations", { user_id: b.id, body: "Hello" })).data.id;
  expect((await req(a, "POST", `/api/reviews/${b.id}`, { rating: 5, body: "Great" })).status).toBe(403); // b has not answered yet
  await req(b, "POST", `/api/conversations/${conv}`, { body: "Hi" });
  expect((await req(a, "POST", `/api/reviews/${b.id}`, { rating: 9, body: "x" })).status).toBe(400);
  expect((await req(a, "POST", `/api/reviews/${b.id}`, { rating: 4, body: "Honest and quick to answer" })).status).toBe(200);
  expect((await req(a, "POST", `/api/reviews/${a.id}`, { rating: 5, body: "me" })).status).toBe(403);
  const r = (await req(null, "GET", `/api/reviews/${b.id}`)).data; expect(r.count).toBe(1); expect(r.average).toBe(4);
  // broadcast is admin-only
  expect((await req(b, "POST", "/api/admin/broadcast", { subject: "Hi", body: "Hello all" })).status).toBe(404);
  const boss = await join("bcast@example.com", "investor"); await sql`update users set role = 'admin' where id = ${boss.id}`;
  const sent = await req(boss, "POST", "/api/admin/broadcast", { subject: "News for members", body: "New minerals added" });
  expect(sent.status).toBe(200); expect(sent.data.sent).toBeGreaterThan(2);
  await waitMail("rv2@example.com", /News for members/);
  // an expired licence loses its verified badge
  await sql`update users set trial_ends_at = now() + interval '5 days' where id = ${b.id}`;
  const lid = (await req(b, "POST", "/api/listings", { ...mine, title: "Expiry mine" })).data.id;
  const f = new FormData(); f.set("file", new File(["%PDF-1.4 licence"], "licence.pdf")); f.set("purpose", "licence"); f.set("listing_id", lid); f.set("expires_on", "2020-01-01");
  expect((await req(b, "POST", "/api/files", f)).status).toBe(200);
  await sql`update listings set licence_verified = true where id = ${lid}`;
  await (await import("../server/extras")).runExtras();
  expect((await sql`select licence_verified from listings where id = ${lid}`)[0].licence_verified).toBe(false);
  expect((await req(b, "GET", "/api/me")).data.notifications.some((n: any) => /expired/.test(n.body))).toBe(true);
});

test("equipment and logistics sections", async () => {
  const prov = await join("fleet@example.com", "equipment_provider", true, { company: "Fleet Ltd" });
  expect((await req(prov, "GET", "/api/me")).data.user.account_type).toBe("equipment_provider");
  const equip = { kind: "equipment", title: "Excavator 336", category: "Excavators", country: "South Africa", location: "Johannesburg", op_status: "Used: good",
    brand: "Cat", model: "336", year: 2019, quantity: 2, price: 185000, offer: "For sale", delivery: "Inspect in Johannesburg", description: "Well kept, full service history" };
  expect((await req(prov, "POST", "/api/listings", { ...equip, category: "Gold" })).status).toBe(400); // must be an equipment category
  const e = await req(prov, "POST", "/api/listings", equip); expect(e.status).toBe(201);
  const lg = await req(prov, "POST", "/api/listings", { kind: "logistics", title: "Bulk haulage to Durban", category: "Road haulage (bulk minerals)", country: "Zambia", location: "Kitwe",
    coverage: "Zambia, Zimbabwe, South Africa", capacity: "40 trucks", price: 95, price_unit: "tonne", operator_licence: "OP-1", description: "Insured and tracked" });
  expect(lg.status).toBe(201);
  await sql`update listings set status = 'approved', approved_at = now() where id in (${e.data.id}, ${lg.data.id})`;
  const se = await req(null, "GET", "/api/listings?kind=equipment&category=Excavators"); expect(se.data.items.map((x: any) => x.title)).toEqual(["Excavator 336"]);
  expect((await req(null, "GET", "/api/listings?kind=logistics")).data.total).toBe(1);
  expect((await req(null, "GET", "/api/listings?kind=equipment&category=Drilling%20rigs")).data.total).toBe(0);
  const home = (await req(null, "GET", "/api/home")).data; expect(home.equipment.length).toBe(1); expect(home.logistics.length).toBe(1);
  expect((await req(null, "GET", "/equipment")).status).toBe(200); expect((await req(null, "GET", "/logistics")).status).toBe(200);
  const buyer = await join("eqbuyer@example.com", "mineral_buyer");
  expect((await req(buyer, "POST", "/api/listings", equip)).status).toBe(403); // buyers cannot publish
  expect((await req(buyer, "POST", "/api/searches", { kind: "equipment", params: { category: "Excavators" } })).status).toBe(200);
});

test("requests for quotes and news", async () => {
  const buyer = await join("rfqbuyer@example.com", "mineral_buyer"), seller = await join("rfqseller@example.com", "mineral_supplier", true, { company: "Rfq Supply" });
  const rfq = { type: "mineral", category: "Chrome", title: "500 tonnes chrome ore to Durban", quantity: "500 tonnes", country: "South Africa", budget: "US$240/t", details: "42% Cr2O3 minimum, CIF Durban" };
  expect((await req(null, "POST", "/api/rfqs", rfq)).status).toBe(401);
  expect((await req(buyer, "POST", "/api/rfqs", { ...rfq, category: "Excavators" })).status).toBe(400);
  const r = await req(buyer, "POST", "/api/rfqs", rfq); expect(r.status).toBe(201);
  const id = r.data.id;
  const pub = (await req(null, "GET", `/api/rfqs/${id}`)).data; expect(pub.details).toBeNull(); expect(pub.budget).toBeNull(); // members only
  expect((await req(seller, "GET", `/api/rfqs/${id}`)).data.details).toContain("Cr2O3");
  expect((await req(null, "GET", "/api/rfqs?type=mineral")).data.length).toBeGreaterThan(0);
  expect((await req(buyer, "POST", `/api/rfqs/${id}/respond`, {})).status).toBe(403); // buyers cannot respond
  expect((await req(seller, "POST", `/api/rfqs/${id}/respond`, {})).status).toBe(200);
  expect((await req(seller, "GET", `/api/rfqs/${id}`)).data.replies).toBe(1);
  await req(seller, "POST", `/api/rfqs/${id}/respond`, {}); expect((await req(seller, "GET", `/api/rfqs/${id}`)).data.replies).toBe(1); // counted once
  expect((await req(seller, "POST", `/api/rfqs/${id}/close`, {})).status).toBe(200); // not the owner: nothing changes
  expect((await req(null, "GET", `/api/rfqs/${id}`)).status).toBe(200);
  await req(buyer, "POST", `/api/rfqs/${id}/close`, {});
  expect((await req(null, "GET", `/api/rfqs/${id}`)).status).toBe(404);
  // news is written by the admin only
  const boss = await join("newsboss@example.com", "investor"); await sql`update users set role = 'admin' where id = ${boss.id}`;
  expect((await req(buyer, "POST", "/api/admin/news", { title: "x", summary: "y", body: "z" })).status).toBe(404);
  expect((await req(boss, "POST", "/api/admin/news", { title: "Chrome prices rise", summary: "A short summary", body: "## Heading\n\nText here", published: true })).status).toBe(200);
  expect((await req(boss, "POST", "/api/admin/news", { title: "Draft piece", summary: "s", body: "b" })).status).toBe(200);
  const list = (await req(null, "GET", "/api/news")).data; expect(list.map((n: any) => n.slug)).toEqual(["chrome-prices-rise"]);
  expect((await req(null, "GET", "/api/news/chrome-prices-rise")).data.body).toContain("Text here");
  const html = await (await fetch(BASE + "/news/chrome-prices-rise")).text(); expect(html).toContain("NewsArticle");
  expect(await (await fetch(BASE + "/sitemap.xml")).text()).toContain("/news/chrome-prices-rise");
});

test("membership bundles: prepaid months are credited once and only for the right amount", async () => {
  const bu = await join("bundle@example.com", "investor"); await expire(bu);
  expect((await req(bu, "POST", "/api/billing/checkout", { provider: "stripe", months: 5 })).status).toBe(400); // not a bundle
  expect((await req(bu, "POST", "/api/billing/checkout", { provider: "paypal", months: 3 })).status).toBe(400); // PayPal sells months only
  expect((await req(bu, "POST", "/api/billing/checkout", { provider: "stripe", months: 3 })).data.url).toContain("stripe.test");
  const paid = (amount: number, months: number, id: string) => ({ type: "checkout.session.completed", data: { object: { id, mode: "payment", payment_status: "paid", client_reference_id: bu.id, amount_total: amount, currency: "usd", metadata: { months: String(months) } } } });
  await stripeEvent(paid(5000, 12, "cs_cheat")); // paid for one month, claims twelve
  expect((await me(bu)).membership.state).toBe("expired");
  await stripeEvent(paid(13500, 3, "cs_ok")); await stripeEvent(paid(13500, 3, "cs_ok"));
  const m = (await me(bu)).membership;
  expect(m.state).toBe("active"); expect(m.auto_renew).toBe(false); expect(days(m.paid_until)).toBeGreaterThan(88); expect(days(m.paid_until)).toBeLessThan(93);
  const list = (await req(bu, "GET", "/api/billing/providers")).data; expect(list.find((p: any) => p.id === "paypal").bundles).toBe(false);
});

test("equipment listing pack: sell machinery without a membership", async () => {
  const dealer = await join("dealer@example.com", "equipment_provider", true, { company: "Dealer Ltd" }); await expire(dealer);
  const equip = { kind: "equipment", title: "Used crusher", category: "Crushers and screens", country: "Namibia", location: "Windhoek", op_status: "Used: good",
    brand: "Sandvik", model: "CJ412", year: 2017, quantity: 1, price: 90000, offer: "For sale", delivery: "Windhoek", description: "Runs well" };
  expect((await req(dealer, "POST", "/api/listings", equip)).status).toBe(402); // no membership, no pack
  expect((await req(dealer, "POST", "/api/listings", { ...equip, kind: "mine" })).status).toBe(402);
  expect((await req(dealer, "POST", "/api/billing/checkout", { provider: "paypal", product: "equipment_pack" })).status).toBe(400); // PayPal: monthly only
  expect((await req(dealer, "POST", "/api/billing/checkout", { provider: "stripe", product: "equipment_pack" })).data.url).toContain("stripe.test");
  const sess = (amount: number, id: string) => ({ type: "checkout.session.completed", data: { object: { id, mode: "payment", payment_status: "paid", client_reference_id: dealer.id, amount_total: amount, currency: "usd", metadata: { product: "equipment_pack" } } } });
  await stripeEvent(sess(1000, "cs_cheap")); // too little
  expect((await req(dealer, "POST", "/api/listings", equip)).status).toBe(402);
  await stripeEvent(sess(3000, "cs_pack")); await stripeEvent(sess(3000, "cs_pack")); // replay is ignored
  expect((await me(dealer)).membership.state).toBe("expired"); // a pack is not a membership
  expect((await req(dealer, "GET", "/api/me")).data.user.equipment_credits).toBe(5);
  const l = await req(dealer, "POST", "/api/listings", equip); expect(l.status).toBe(201);
  expect((await req(dealer, "GET", "/api/me")).data.user.equipment_credits).toBe(4);
  await sql`update listings set status = 'approved', approved_at = now() where id = ${l.data.id}`;
  expect((await req(null, "GET", "/api/listings?kind=equipment&category=Crushers%20and%20screens")).data.total).toBe(1); // public without a membership
  expect((await req(dealer, "PUT", `/api/listings/${l.data.id}`, { ...equip, price: 85000 })).status).toBe(200);
  await sql`update listings set status = 'approved', pack_until = now() - interval '1 day' where id = ${l.data.id}`; // pack period over
  expect((await req(null, "GET", "/api/listings?kind=equipment&category=Crushers%20and%20screens")).data.total).toBe(0);
  expect((await req(dealer, "PUT", `/api/listings/${l.data.id}`, equip)).status).toBe(402);
});
