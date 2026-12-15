// Prepaid gateways (one payment = one month). A membership is only credited after the
// provider itself confirms the money, for a reference that we created and stored.
import { sql, env, APP_URL, fail, token, type User } from "./lib";
import { settle, call, back, hmac, equal, CENTS, base, type Provider } from "./billing-core";
import { PRICE_USD, bundle } from "../shared/config";

type Row = { user_id: string; provider_ref: string; amount_cents: number; months: number };
type Spec = {
  label: string; methods: string; keys: string[];
  start: (u: User, ref: string, months: number) => Promise<{ url?: string; form?: { action: string; fields: Record<string, string> }; ref: string }>;
  /** Ask the provider whether this payment is complete. `notice` is the callback data, when there is one. */
  paid: (row: Row, notice?: any) => Promise<boolean>;
  notice?: (raw: string, req: Request) => Promise<{ ref: string; data?: any; reply?: unknown } | null>;
};
const hasValue = (amount: unknown, currency: unknown, months = 1) => String(currency).toUpperCase() === "USD" && Number(amount) >= bundle(months)!.usd;

function prepaid(id: string, s: Spec): Provider {
  const row = async (ref: string) => (await sql`select * from payments where provider = ${id} and provider_ref = ${ref}`)[0] as Row | undefined;
  const check = async (ref: string, notice?: any) => {
    const p = await row(ref);
    if (!p || !(await s.paid(p, notice))) return false;
    return settle(p.user_id, id, p.provider_ref, p.amount_cents, "USD", p.months);
  };
  return {
    label: s.label, methods: s.methods, keys: s.keys, recurring: () => false, bundles: true,
    enabled: () => s.keys.every((k) => !!env[k]),
    async checkout(u, months = 1) {
      const b = bundle(months)!;
      const r = await s.start(u, "onm-" + token(12), b.months);
      await sql`insert into payments (user_id, provider, provider_ref, amount_cents, months) values (${u.id}, ${id}, ${r.ref}, ${b.usd * 100}, ${b.months})`;
      return r;
    },
    // On return from the provider, look at this member's recent unpaid attempts.
    async confirm(_ref, u) {
      for (const p of await sql`select provider_ref from payments where provider = ${id} and user_id = ${u.id} and status = 'pending' order by created_at desc limit 3`)
        if (await check(p.provider_ref)) return true;
      return false;
    },
    poll: (ref) => check(ref),
    webhook: s.notice && (async (raw, req) => {
      const n = await s.notice!(raw, req);
      if (n) await check(n.ref, n.data);
      return n?.reply;
    }),
  };
}

const jsonHeaders = (extra: Record<string, string>) => ({ "content-type": "application/json", accept: "application/json", ...extra });

// ---------------- Cryptocurrency (NOWPayments) ----------------
const nowp = (path: string, body?: unknown) => call(base("NOWPAYMENTS_API_BASE", "https://api.nowpayments.io") + path, {
  method: body ? "POST" : "GET", headers: jsonHeaders({ "x-api-key": env.NOWPAYMENTS_API_KEY! }), body: body ? JSON.stringify(body) : undefined,
});
const sorted = (v: any): any => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const Crypto = prepaid("nowpayments", {
  label: "Cryptocurrency", methods: "Bitcoin, USDT and other coins via NOWPayments", keys: ["NOWPAYMENTS_API_KEY", "NOWPAYMENTS_IPN_SECRET"],
  async start(_u, ref, months) {
    const b = bundle(months)!;
    const r = await nowp("/v1/invoice", { price_amount: b.usd, price_currency: "usd", order_id: ref, order_description: `ONMCONNECT Membership, ${b.months} month${b.months > 1 ? "s" : ""}`, ipn_callback_url: `${APP_URL}/api/webhooks/nowpayments`, success_url: back("nowpayments"), cancel_url: back("nowpayments") + "&status=cancelled" });
    return { url: r.invoice_url, ref };
  },
  async paid(p, d) {
    if (!d?.payment_id) return false;
    const r = await nowp(`/v1/payment/${encodeURIComponent(d.payment_id)}`);
    return r.payment_status === "finished" && r.order_id === p.provider_ref && hasValue(r.price_amount, r.price_currency, p.months);
  },
  async notice(raw, req) {
    const data = JSON.parse(raw);
    if (!equal(req.headers.get("x-nowpayments-sig") || "", hmac("sha512", env.NOWPAYMENTS_IPN_SECRET!, JSON.stringify(sorted(data))))) fail(400, "Bad signature");
    return { ref: data.order_id, data };
  },
});

export const gateways: Record<string, Provider> = { nowpayments: Crypto };
