import { route, sql, fail, requireUser, env, sendEmail, notify, membership, limit, token, text, APP_URL } from "./lib";
import { PRICE_USD, plan as planOf, type Plan } from "../shared/config";
import { settle, settlePack, call, back, hmac, equal, base, CENTS, type Provider } from "./billing-core";
import { gateways } from "./gateways";
export { settle, hmac };

async function setSub(userId: string, provider: string, ref: string, status: string, cancelToken: string | null = null) {
  await sql`insert into subscriptions (user_id, provider, provider_ref, status, cancel_token) values (${userId}, ${provider}, ${ref}, ${status}, ${cancelToken})
    on conflict (provider, provider_ref) do update set status = case when subscriptions.status = 'canceled' then 'canceled' else excluded.status end,
    cancel_token = coalesce(excluded.cancel_token, subscriptions.cancel_token)`;
}

// ---------------- Stripe ----------------
const stripe = (path: string, params?: Record<string, string>, method = "POST") =>
  call(base("STRIPE_API_BASE", "https://api.stripe.com") + path, {
    method: params ? method : "GET", headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
const Stripe: Provider = {
  keys: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
  label: "Bank card (Stripe)", methods: "Visa, Mastercard, Amex, Apple Pay, Google Pay", recurring: () => true, bundles: true,
  enabled: () => !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
  async checkout(u, plan) {
    if (plan.product !== "membership" || plan.months > 1) { // a prepaid bundle or pack: one payment, no automatic renewal
      const b = plan;
      return { url: (await stripe("/v1/checkout/sessions", {
        mode: "payment", customer_email: u.email, client_reference_id: u.id, "metadata[months]": String(b.months), "metadata[product]": b.product, "metadata[user_id]": u.id,
        success_url: back("stripe") + "&status=success", cancel_url: back("stripe") + "&status=cancelled",
        "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": String(b.usd * 100),
        "line_items[0][price_data][product_data][name]": b.name,
      })).url };
    }
    const p: Record<string, string> = {
      mode: "subscription", customer_email: u.email, client_reference_id: u.id,
      success_url: back("stripe") + "&status=success", cancel_url: back("stripe") + "&status=cancelled",
      "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": String(CENTS),
      "line_items[0][price_data][recurring][interval]": "month", "line_items[0][price_data][product_data][name]": "ONMCONNECT Membership",
      "subscription_data[metadata][user_id]": u.id,
    };
    // Subscribing during the trial: Stripe takes the first charge when the trial ends (needs 48h lead).
    const trialEnd = u.trial_ends_at ? new Date(u.trial_ends_at).getTime() : 0;
    if (trialEnd > Date.now() + 49 * 3600e3 && !u.paid_until) p["subscription_data[trial_end]"] = String(Math.floor(trialEnd / 1000));
    return { url: (await stripe("/v1/checkout/sessions", p)).url };
  },
  async cancel(s) { await stripe(`/v1/subscriptions/${s.provider_ref}`, { cancel_at_period_end: "true" }); },
  async webhook(raw, req) {
    const parts = (req.headers.get("stripe-signature") || "").split(",").map((x) => x.split("="));
    const t = parts.find((x) => x[0] === "t")?.[1] ?? "";
    const good = hmac("sha256", env.STRIPE_WEBHOOK_SECRET!, `${t}.${raw}`);
    if (!parts.some((x) => x[0] === "v1" && equal(x[1] ?? "", good)) || Math.abs(Date.now() / 1000 - Number(t)) > 300) fail(400, "Bad signature");
    const e = JSON.parse(raw), o = e.data.object;
    if (e.type === "checkout.session.completed" && o.mode === "payment" && o.payment_status === "paid" && o.client_reference_id)
      await (o.metadata?.product === "equipment_pack" ? settlePack(o.client_reference_id, "stripe", o.id, o.amount_total, o.currency) : settle(o.client_reference_id, "stripe", o.id, o.amount_total, o.currency, Number(o.metadata?.months || 1)));
    if (e.type === "checkout.session.completed" && o.subscription) await setSub(o.client_reference_id, "stripe", o.subscription, "active");
    if (e.type === "invoice.paid" || e.type === "invoice.payment_failed") {
      const details = o.parent?.subscription_details ?? o.subscription_details;
      const subId = o.subscription ?? details?.subscription;
      const [known] = await sql`select user_id from subscriptions where provider = 'stripe' and provider_ref = ${subId ?? ""}`;
      const userId = known?.user_id ?? details?.metadata?.user_id;
      if (!userId) return;
      if (e.type === "invoice.paid") { await setSub(userId, "stripe", subId, "active"); if (o.amount_paid > 0) await settle(userId, "stripe", o.id, o.amount_paid, o.currency); }
      else await notify(userId, "Your card payment failed. Update your payment method to keep access.", "/dashboard?tab=membership");
    }
    if (e.type === "customer.subscription.deleted") await sql`update subscriptions set status = 'canceled', canceled_at = now() where provider = 'stripe' and provider_ref = ${o.id}`;
  },
};

// ---------------- DPO Pay (prepaid month; operates across much of Africa) ----------------
const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tag = (s: string, t: string) => s.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1] ?? "";
const dpoCall = (inner: string) => call(base("DPO_API_URL", "https://secure.3gdirectpay.com/API/v6/"), {
  method: "POST", headers: { "content-type": "application/xml" },
  body: `<?xml version="1.0" encoding="utf-8"?><API3G><CompanyToken>${xml(env.DPO_COMPANY_TOKEN!)}</CompanyToken>${inner}</API3G>`,
}) as Promise<string>;
export async function dpoConfirm(ref: string) {
  const [p] = await sql`select * from payments where provider = 'dpo' and provider_ref = ${ref}`;
  if (!p) return false;
  const r = await dpoCall(`<Request>verifyToken</Request><TransactionToken>${xml(ref)}</TransactionToken>`);
  if (tag(r, "Result") !== "000") return false;
  return p.product === "equipment_pack" ? settlePack(p.user_id, "dpo", ref, p.amount_cents) : settle(p.user_id, "dpo", ref, p.amount_cents, "USD", p.months);
}
const Dpo: Provider = {
  keys: ["DPO_COMPANY_TOKEN", "DPO_SERVICE_TYPE"], poll: (ref) => dpoConfirm(ref),
  label: "Bank card (DPO Pay)", methods: "Debit and credit cards across Africa", recurring: () => false, bundles: true,
  enabled: () => !!(env.DPO_COMPANY_TOKEN && env.DPO_SERVICE_TYPE),
  async checkout(u, b) {
    const date = new Date().toISOString().slice(0, 16).replace("T", " ").replace(/-/g, "/");
    const r = await dpoCall(`<Request>createToken</Request><Transaction><PaymentAmount>${b.usd}.00</PaymentAmount><PaymentCurrency>USD</PaymentCurrency>
      <CompanyRef>${u.id}</CompanyRef><RedirectURL>${xml(back("dpo"))}</RedirectURL><BackURL>${xml(back("dpo"))}</BackURL><customerEmail>${xml(u.email)}</customerEmail></Transaction>
      <Services><Service><ServiceType>${xml(env.DPO_SERVICE_TYPE!)}</ServiceType><ServiceDescription>${xml(b.name)}</ServiceDescription><ServiceDate>${date}</ServiceDate></Service></Services>`);
    const t = tag(r, "TransToken");
    if (tag(r, "Result") !== "000" || !t) fail(502, "DPO could not start the payment");
    await sql`insert into payments (user_id, provider, provider_ref, amount_cents) values (${u.id}, 'dpo', ${t}, ${b.usd * 100})`;
    await sql`update payments set months = ${b.months}, product = ${b.product} where provider = 'dpo' and provider_ref = ${t}`;
    return { url: base("DPO_PAY_URL", "https://secure.3gdirectpay.com/payv2.php") + "?ID=" + encodeURIComponent(t), ref: t };
  },
  confirm: (ref) => dpoConfirm(ref),
};

// ---------------- PayPal ----------------
const paypalBase = () => base("PAYPAL_API_BASE", env.PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
async function paypal(path: string, body?: unknown) {
  const auth = await call(paypalBase() + "/v1/oauth2/token", {
    method: "POST", body: "grant_type=client_credentials",
    headers: { authorization: "Basic " + btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`), "content-type": "application/x-www-form-urlencoded" },
  });
  return call(paypalBase() + path, { method: "POST", headers: { authorization: `Bearer ${auth.access_token}`, "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
}
const PayPal: Provider = {
  keys: ["PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET", "PAYPAL_PLAN_ID", "PAYPAL_WEBHOOK_ID"],
  label: "PayPal", methods: "PayPal balance, cards", recurring: () => true,
  enabled: () => !!(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_PLAN_ID && env.PAYPAL_WEBHOOK_ID),
  async checkout(u) {
    const s = await paypal("/v1/billing/subscriptions", {
      plan_id: env.PAYPAL_PLAN_ID, custom_id: u.id,
      application_context: { brand_name: "ONMCONNECT", return_url: back("paypal") + "&status=success", cancel_url: back("paypal") + "&status=cancelled" },
    });
    await setSub(u.id, "paypal", s.id, "pending");
    return { url: s.links.find((l: any) => l.rel === "approve").href };
  },
  async cancel(s) { await paypal(`/v1/billing/subscriptions/${s.provider_ref}/cancel`, { reason: "Cancelled by member" }); },
  async webhook(raw, req) {
    const h = (n: string) => req.headers.get("paypal-" + n);
    const e = JSON.parse(raw);
    const v = await paypal("/v1/notifications/verify-webhook-signature", {
      transmission_id: h("transmission-id"), transmission_time: h("transmission-time"), cert_url: h("cert-url"), auth_algo: h("auth-algo"),
      transmission_sig: h("transmission-sig"), webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: e,
    });
    if (v.verification_status !== "SUCCESS") fail(400, "Bad signature");
    const r = e.resource;
    const ref = e.event_type === "PAYMENT.SALE.COMPLETED" ? r.billing_agreement_id : r.id;
    const [s] = await sql`select * from subscriptions where provider = 'paypal' and provider_ref = ${ref ?? ""}`;
    if (!s) return;
    if (e.event_type === "PAYMENT.SALE.COMPLETED") { await setSub(s.user_id, "paypal", ref, "active"); await settle(s.user_id, "paypal", r.id, Math.round(Number(r.amount.total) * 100), r.amount.currency); }
    if (/BILLING\.SUBSCRIPTION\.(CANCELLED|SUSPENDED|EXPIRED)/.test(e.event_type)) await sql`update subscriptions set status = 'canceled', canceled_at = now() where id = ${s.id}`;
  },
};

export const providers: Record<string, Provider> = { stripe: Stripe, paypal: PayPal, dpo: Dpo, ...gateways };
const enabled = (id: string) => (providers[id]?.enabled() ? providers[id] : fail(400, "This payment method is not available"));

route("GET", "/api/billing/providers", () =>
  Object.entries(providers).filter(([, p]) => p.enabled()).map(([id, p]) => ({ id, label: p.label, methods: p.methods, recurring: p.recurring(), bundles: !!p.bundles })));
route("GET", "/api/admin/gateways", (c) => {
  if (c.user?.role !== "admin") fail(404, "Not found");
  return Object.entries(providers).map(([id, p]) => ({ id, label: p.label, enabled: p.enabled(), missing: p.keys.filter((k) => !env[k]), webhook: p.webhook ? `${APP_URL}/api/webhooks/${id}` : null }));
});
route("POST", "/api/billing/checkout", async (c) => {
  const u = requireUser(c.user);
  if (!u.email_verified) fail(403, "Please verify your email address first");
  limit("pay:" + u.id, 15, 3600);
  const { provider, months: m, product } = await c.body();
  const plan = planOf(product, m ?? 1) ?? fail(400, "Choose a membership bundle from the list");
  const p = enabled(provider);
  if ((plan.months !== 1 || plan.product !== "membership") && !p.bundles) fail(400, "This payment method sells single months only. Choose another method for a bundle or pack.");
  if (plan.months === 1 && plan.product === "membership" && p.recurring() && u.auto_renew) fail(409, "You already have an auto-renewing membership. Cancel it before choosing another method.");
  return p.checkout(u, plan);
});
route("POST", "/api/billing/confirm", async (c) => {
  const u = requireUser(c.user);
  limit("confirm:" + u.id, 20, 3600);
  const b = await c.body();
  const p = enabled(b.provider);
  if (p.confirm) await p.confirm(text(b.ref, "Reference"), u);
  const [n] = await sql`select u.*, exists(select 1 from subscriptions s where s.user_id = u.id and s.status = 'active') as auto_renew,
    exists(select 1 from subscriptions s where s.user_id = u.id and s.status = 'active' and s.created_at < u.trial_ends_at) as trial_plan from users u where id = ${u.id}`;
  return membership(n);
});
route("POST", "/api/billing/cancel", async (c) => {
  const u = requireUser(c.user);
  const subs = await sql`select * from subscriptions where user_id = ${u.id} and status = 'active'`;
  if (!subs.length) fail(400, "There is no auto-renewing subscription to cancel");
  for (const s of subs) {
    await providers[s.provider]?.cancel?.(s);
    await sql`update subscriptions set status = 'canceled', canceled_at = now() where id = ${s.id}`;
  }
  await sendEmail(u.email, "Your ONMCONNECT membership is cancelled", "Auto-renewal is off. You keep access until the end of the period you have paid for.");
  return { ok: true };
});
route("GET", "/api/billing/history", async (c) =>
  sql`select provider, provider_ref, amount_cents, currency, status, period_end, created_at from payments where user_id = ${requireUser(c.user).id} and status = 'paid' order by created_at desc`);
route("POST", "/api/webhooks/:provider", async (c) => {
  const p = enabled(c.params[0]);
  if (!p.webhook) fail(404, "Not found");
  return (await p.webhook!(await c.req.text(), c.req)) ?? { received: true };
});
