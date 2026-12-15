// Single-file preview: the real pages, with an in-memory stand-in for the server.
import "./preview-flag";
import { FIELDS } from "../shared/config";
import { go } from "./ui";

const soon = (d: number) => new Date(Date.now() + d * 864e5).toISOString();
const seller = { owner_id: "o1", seller: "Sample Minerals (fictional)", owner_verified: false, company_verified: true };
const L = (id: string, kind: string, title: string, category: string, country: string, location: string, x: any) =>
  ({ id, kind, title: "SAMPLE " + title, category, country, location, price: null, licence_verified: false, status: "approved", created_at: soon(-2), description: "Fictional sample listing that shows how the page works.", photo: null, ...seller, ...x });
const m = { capacity: "500 per month", min_order: "10", export: "Subject to permit" };
const listings = [
  L("l1", "mineral", "Chrome ore", "Chrome", "South Africa", "Rustenburg", { quantity: 9000, unit: "tonnes", price: 240, price_unit: "tonne", grade: 42, grade_unit: "%", details: m }),
  L("l2", "mineral", "Lithium spodumene", "Lithium", "Zimbabwe", "Midlands", { quantity: 3000, unit: "tonnes", grade: 6, grade_unit: "%", details: m }),
  L("l3", "mineral", "Copper concentrate", "Copper", "Zambia", "Copperbelt", { quantity: 1200, unit: "tonnes", price: 2100, price_unit: "tonne", grade: 28, grade_unit: "%", details: m }),
  L("l4", "mine", "Northern Copper Project", "Copper", "Namibia", "Tsumeb", { price: 4500000, op_status: "Under development", licence_verified: true, details: { ownership: "Sample", licence_number: "SAMPLE-1", licence_authority: "Sample authority", licence_expiry: "2031-06-30", reserves: "Sample estimate only", capacity: "Sample", infrastructure: "Sample", seller_contact: "sample@example.com" } }),
  L("l6", "equipment", "Excavator 336 (sample)", "Excavators", "South Africa", "Johannesburg", { price: 185000, quantity: 2, op_status: "Used: good", details: { brand: "Sample make", model: "336", year: 2019, offer: "For sale", delivery: "Inspect in Johannesburg" } }),
  L("l7", "logistics", "Bulk haulage Copperbelt to Durban (sample)", "Road haulage (bulk minerals)", "Zambia", "Kitwe", { price: 95, price_unit: "tonne", details: { coverage: "Zambia, Zimbabwe, South Africa", capacity: "40 trucks", operator_licence: "SAMPLE-1" } }),
  L("l5", "opportunity", "Manganese expansion", "Manganese", "Namibia", "Otjozondjupa", { price: 750000, op_status: "Producing", opportunity_type: "Mine expansion", details: { opportunity_type: "Mine expansion", offer: "Sample", use_of_funds: "Sample" } }),
];
const owner = { id: "o1", name: seller.seller, account_type: "mine_owner", country: "South Africa", bio: "A fictional company used in this preview.", owner_verified: false, company_verified: true };

let role: "visitor" | "seller" | "investor" | "admin" = "visitor";
const saved = new Set<string>();
const chat: any[] = [{ id: "m1", sender_id: "them", body: "Hello, thank you for your interest. This is a sample conversation.", created_at: soon(-1), files: [] }];
const user = () => role === "visitor" ? null : {
  id: "me", full_name: `Sample ${role[0].toUpperCase() + role.slice(1)}`, company: "Sample (fictional)", phone: "+000 0000000", country: "South Africa", listed: true,
  account_type: role === "investor" ? "investor" : "mine_owner", role: role === "admin" ? "admin" : "user", admin_path: "admin", owner_verified: false, company_verified: role === "seller",
  membership: { state: "trial", active: true, trial_ends_at: soon(7), paid_until: null, auto_renew: false },
};
const conversation = () => ({ id: "c1", listing_id: "l4", listing_title: listings[3].title, other_id: "o1", other_name: seller.seller, preview: chat.at(-1).body, last_sender: chat.at(-1).sender_id, started_by: "me", unread: 0 });

function answer(method: string, path: string, q: URLSearchParams, body: any): any {
  const kind = (k: string) => listings.filter((l) => l.kind === k);
  const [, a, id] = path.split("/");
  if (path === "/me") return method === "PUT" ? { ok: true } : { user: user(), unread: 0, notifications: [] };
  if (path === "/login" || path === "/register") { role = body?.account_type === "investor" ? "investor" : "seller"; return { ok: true }; }
  if (path === "/logout") { role = "visitor"; return { ok: true }; }
  if (path === "/content") return {};
  if (path === "/rfqs") return [{ id: "r1", type: "mineral", category: "Chrome", title: "500 tonnes of chrome ore, delivered to Durban (sample)", quantity: "500 tonnes", country: "South Africa", status: "open", created_at: soon(-2), expires_at: soon(28), requester: "Sample Buyer (fictional)", company_verified: true, replies: 2 }];
  if (a === "rfqs" && id) return { id, type: "mineral", category: "Chrome", title: "500 tonnes of chrome ore, delivered to Durban (sample)", quantity: "500 tonnes", country: "South Africa", status: "open", created_at: soon(-2), expires_at: soon(28), requester: "Sample Buyer (fictional)", company_verified: true, details: role === "visitor" ? null : "Sample details only.", budget: role === "visitor" ? null : "US$ 240 per tonne", replies: 2, is_owner: false, replied: false };
  if (path === "/news") return [{ slug: "welcome", title: "Welcome to ONMCONNECT (sample)", summary: "A sample article for this preview.", published_at: soon(-3) }];
  if (a === "news" && id) return { slug: id, title: "Welcome to ONMCONNECT (sample)", summary: "Sample", body: "## Sample heading\n\nThis is sample text in the preview.", published_at: soon(-3) };
  if (path === "/home") return { mineral: kind("mineral"), mine: kind("mine"), opportunity: kind("opportunity"), equipment: kind("equipment"), logistics: kind("logistics"), companies: [owner] };
  if (path === "/listings" && method === "GET") {
    const has = (l: any) => `${l.title} ${l.category} ${l.location}`.toLowerCase().includes((q.get("q") || "").toLowerCase());
    const eq = (l: any, k: string, f = k) => !q.get(k) || l[f] === q.get(k);
    const num = (v: any, k: string, ok: (a: number, b: number) => boolean) => !q.get(k) || (v != null && ok(v, Number(q.get(k))));
    const items = kind(q.get("kind")!).filter((l: any) => has(l) && eq(l, "category") && eq(l, "country") && eq(l, "op_status") && eq(l, "unit") && eq(l, "type", "opportunity_type")
      && num(l.price, "min_price", (x, y) => x >= y) && num(l.price, "max_price", (x, y) => x <= y) && num(l.quantity, "min_quantity", (x, y) => x >= y) && num(l.grade, "min_grade", (x, y) => x >= y));
    const s = q.get("sort");
    items.sort((x: any, y: any) => s === "price_asc" ? (x.price ?? 1e15) - (y.price ?? 1e15) : s === "price_desc" ? (y.price ?? -1) - (x.price ?? -1) : s === "country" ? x.country.localeCompare(y.country) : s === "quantity" ? y.quantity - x.quantity : s === "grade" ? y.grade - x.grade : 0);
    return { items, total: items.length, page: 1, pages: 1 };
  }
  if (a === "listings" && method === "GET") {
    const l: any = listings.find((x) => x.id === id);
    const full = role !== "visitor";
    const details = { ...l.details };
    if (!full) for (const f of (FIELDS as any)[l.kind]) if (f.members) delete details[f.key];
    return { ...l, details, files: [], saved: saved.has(l.id), seller_country: "South Africa", is_owner: role === "seller", contact: full ? { name: "Sample Owner", email: "sample@example.com", phone: "+000 0000000" } : null };
  }
  if (a === "saved") { saved.has(id) ? saved.delete(id) : saved.add(id); return { saved: saved.has(id) }; }
  if (path === "/owners") return [owner];
  if (a === "owners") return { ...owner, contact: null, listings };
  if (path === "/me/listings") return role === "investor" ? [] : listings.map((l) => ({ ...l, views: 0, saves: 0, inquiries: 0 }));
  if (path === "/me/saved") return listings.filter((l) => saved.has(l.id));
  if (path === "/me/documents") return [];
  if (path === "/visit") return { ok: true };
  if (path === "/explore") return { minerals: [{ name: "Copper", n: 4 }, { name: "Chrome", n: 2 }, { name: "Lithium", n: 1 }], mines: [{ name: "Zambia", n: 2 }, { name: "Namibia", n: 1 }] };
  if (path === "/referrals") return { code: "SAMPLE42", link: "https://example.com/register?ref=SAMPLE42", invited: 3, rewarded: 1, days_earned: 30, reward_days: 30, max: 12 };
  if (path === "/searches") return { alerts_off: false, items: [{ id: "s1", label: "Minerals: Copper, Zambia", created_at: soon(-3) }] };
  if (path === "/searches" || path.startsWith("/alerts")) return { ok: true };
  // Sample figures, only reachable in the owner's separate admin preview.
  if (path.startsWith("/admin") && role !== "admin") throw new Error("Not found");
  if (path === "/admin/stats") return { mrr: 800, revenue_month: 1600, revenue_total: 7200, users: 122, paying: 31, trials: 18, expired: 73, unverified: 6, suspended: 1, pending_listings: 3, documents: 4, reports: 1, contact: 2, conversations: 96, listings: [{ kind: "mine", status: "approved", n: 14 }, { kind: "mineral", status: "approved", n: 52 }, { kind: "opportunity", status: "approved", n: 9 }, { kind: "mine", status: "pending", n: 3 }] };
  if (path === "/admin/analytics") {
    const daily = Array.from({ length: 30 }, (_, i) => { const v = 20 + ((i * 17) % 23) + i; return { label: new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10), visitors: v, views: v * 3 + (i % 7) * 4 }; });
    const monthly = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 11 + i); return { label: d.toISOString().slice(0, 7), signups: Math.round(i * 2.5) + (i % 3), revenue_cents: Math.max(0, i - 3) * 20000 }; });
    const n = (pairs: [string, number][]) => pairs.map(([label, n]) => ({ label, n }));
    return { daily, monthly, pages: n([["/", 920], ["/mines", 610], ["/minerals", 540], ["/listing", 410], ["/pricing", 230]]), types: n([["mine_owner", 41], ["investor", 33], ["mineral_buyer", 22], ["mineral_supplier", 17], ["mining_company", 9]]),
      countries: n([["South Africa", 38], ["Namibia", 27], ["Zambia", 21], ["Ghana", 14], ["Other", 22]]), methods: n([["stripe", 4200], ["dpo", 2100], ["nowpayments", 900]]),
      top: listings.slice(0, 5).map((l, i) => ({ id: l.id, title: l.title, views: 320 - i * 55, saves: 18 - i * 3, inquiries: 9 - i })), messages: 214, inquiries: 47, saves: 63, verified: 122, ever_paid: 31 };
  }
  if (path === "/admin/wallet") return { stripe: { available_cents: 135000, pending_cents: 25000, other: [] }, stripe_error: "",
    accounts: [["stripe", "Bank card (Stripe)", 420000, 260000], ["dpo", "Bank card (DPO Pay)", 210000, 150000], ["nowpayments", "Cryptocurrency", 90000, 90000]].map(([id, label, collected_cents, withdrawn_cents]) => ({ id, label, connected: true, collected_cents, withdrawn_cents })),
    history: [{ id: "w1", provider: "stripe", amount_cents: 260000, method: "bank payout", status: "sent", reference: "po_sample", created_at: soon(-20) }, { id: "w2", provider: "dpo", amount_cents: 150000, method: "recorded by you", status: "sent", note: "Sample entry", created_at: soon(-9) }] };
  if (path === "/billing/providers") return [["stripe", "Bank card (Stripe)", "Visa, Mastercard, Amex, Apple Pay, Google Pay", true], ["paypal", "PayPal", "PayPal balance and cards", true], ["dpo", "Bank card (DPO Pay)", "Debit and credit cards across Africa", false], ["nowpayments", "Cryptocurrency", "Bitcoin, USDT and other coins via NOWPayments", false]].map(([id, label, methods, recurring]) => ({ id, label, methods, recurring, bundles: id !== "paypal" }));
  if (path === "/billing/history") return [];
  if (path === "/admin/gateways") return (answer("GET", "/billing/providers", q, null) as any[]).map((p) => ({ id: p.id, label: p.label, enabled: false, missing: ["set up on the live server"], webhook: null }));
  if (path === "/conversations" && method === "GET") return [conversation()];
  if (a === "conversations") {
    if (method === "POST") { chat.push({ id: "m" + (chat.length + 1), sender_id: "me", body: body.body, created_at: soon(0), files: [] }); return { id: "c1" }; }
    return { messages: [...chat], other_id: "o1", blocked: false, i_blocked: false };
  }
  if (path === "/admin/stats") return { mrr: 0, revenue_month: 0, revenue_total: 0, users: 2, paying: 0, trials: 2, expired: 0, unverified: 0, suspended: 0, pending_listings: 0, documents: 0, reports: 0, contact: 0, conversations: 1, listings: [{ kind: "mine", status: "approved", n: 1 }, { kind: "mineral", status: "approved", n: 3 }, { kind: "opportunity", status: "approved", n: 1 }] };
  if (a === "admin" && method === "GET") return [];
  if (path === "/contact" || path === "/billing/confirm") return { ok: true };
  throw new Error("This is a preview, so that action is switched off. It works in the full application.");
}

window.fetch = async (input: any, init: any = {}) => {
  const url = new URL(String(input), "https://preview.local");
  try {
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    return Response.json(answer(init.method || "GET", url.pathname.replace(/^\/api/, ""), url.searchParams, body));
  } catch (e: any) { return Response.json({ error: e.message }, { status: 400 }); }
};

const bar = document.createElement("div");
bar.className = "preview-bar";
bar.innerHTML = "<b>PREVIEW</b><span>Sample data. Nothing is saved or sent.</span><span>View as:</span>";
for (const r of ["visitor", "seller", "investor"] as const) {
  const b = document.createElement("button");
  b.textContent = r;
  b.onclick = () => {
    role = r;
    go(r === "visitor" ? "/" : r === "admin" ? "/admin" : "/dashboard");
    dispatchEvent(new Event("preview-role"));
    bar.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  };
  bar.append(b);
}
if ((window as any).__OWNER_PREVIEW__) {
  role = "admin";
  bar.innerHTML = "<b>OWNER ADMIN PREVIEW</b><span>Every figure here is made up. No money moves.</span>";
  go("/admin");
}
document.body.append(bar);
import("./main");
