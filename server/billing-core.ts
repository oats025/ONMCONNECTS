import { createHmac, timingSafeEqual } from "node:crypto";
import { sql, fail, env, APP_URL, sendEmail, notify, type User } from "./lib";
import { rewardInviter } from "./growth";
import { PRICE_USD, bundle, EQUIPMENT_PACK, type Plan } from "../shared/config";

export const CENTS = PRICE_USD * 100;
export const base = (name: string, fallback: string) => env[name] || fallback;
export const back = (provider: string, ref = "") => `${APP_URL}/dashboard?tab=membership&provider=${provider}${ref ? "&ref=" + encodeURIComponent(ref) : ""}`;

export async function call(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  const body = await r.text();
  if (!r.ok) { console.error("payment provider", url, r.status, body.slice(0, 500)); fail(502, "The payment provider rejected the request. Please try another method."); }
  return body.startsWith("<") ? body : JSON.parse(body || "{}");
}
export const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const hmac = (algo: string, key: string, data: string) => createHmac(algo, key).update(data).digest("hex");

/** Record a verified payment and extend access by the months paid for (one month, or a bundle), exactly once per provider reference. */
export async function settle(userId: string, provider: string, ref: string, amountCents: number, currency = "USD", months = 1) {
  const plan = bundle(months);
  if (!plan || currency.toUpperCase() !== "USD" || !(amountCents >= plan.usd * 100)) { console.warn("payment ignored: wrong amount", provider, ref, amountCents, currency); return false; }
  const done = await sql.begin(async (tx) => {
    const [u] = await tx`select id, email from users where id = ${userId} for update`;
    if (!u) return null;
    await tx`insert into payments (user_id, provider, provider_ref, amount_cents, months) values (${userId}, ${provider}, ${ref}, ${amountCents}, ${months}) on conflict (provider, provider_ref) do nothing`;
    const [p] = await tx`update payments set status = 'paid', paid_at = now(), amount_cents = ${amountCents} where provider = ${provider} and provider_ref = ${ref} and status <> 'paid' and user_id = ${userId} returning id`;
    if (!p) return null;
    // Paying early never costs days: the month is added after the trial or the current period.
    const [n] = await tx`update users set paid_until = greatest(now(), coalesce(trial_ends_at, now()), coalesce(paid_until, now())) + make_interval(months => ${months}) where id = ${userId} returning paid_until`;
    await tx`update payments set period_end = ${n.paid_until} where id = ${p.id}`;
    return { email: u.email, until: n.paid_until as Date };
  });
  if (!done) return false;
  await sendEmail(done.email, "ONMCONNECT payment received", `Thank you. We received US$${(amountCents / 100).toFixed(2)}.\nYour membership runs until ${new Date(done.until).toDateString()}.`);
  await notify(userId, "Payment received. Your membership is active.", "/dashboard?tab=membership");
  await rewardInviter(userId).catch((e) => console.error("referral", e.message));
  return true;
}
/** An equipment listing pack: adds listing credits once per provider reference. Does not change the membership. */
export async function settlePack(userId: string, provider: string, ref: string, amountCents: number, currency = "USD") {
  if (currency.toUpperCase() !== "USD" || !(amountCents >= EQUIPMENT_PACK.usd * 100)) { console.warn("pack payment ignored: wrong amount", provider, ref, amountCents, currency); return false; }
  const done = await sql.begin(async (tx) => {
    const [u] = await tx`select id, email from users where id = ${userId} for update`;
    if (!u) return null;
    await tx`insert into payments (user_id, provider, provider_ref, amount_cents, months, product) values (${userId}, ${provider}, ${ref}, ${amountCents}, 0, 'equipment_pack') on conflict (provider, provider_ref) do nothing`;
    const [p] = await tx`update payments set status = 'paid', paid_at = now(), amount_cents = ${amountCents} where provider = ${provider} and provider_ref = ${ref} and status <> 'paid' and user_id = ${userId} returning id`;
    if (!p) return null;
    await tx`update users set equipment_credits = equipment_credits + ${EQUIPMENT_PACK.listings} where id = ${userId}`;
    return u.email as string;
  });
  if (!done) return false;
  await sendEmail(done, "ONMCONNECT equipment pack received", `Thank you. We received US$${(amountCents / 100).toFixed(2)}.\nYou can now publish ${EQUIPMENT_PACK.listings} equipment listings. Each stays public for ${EQUIPMENT_PACK.days} days after approval.`);
  await notify(userId, `Equipment pack received: ${EQUIPMENT_PACK.listings} listings added.`, "/dashboard?tab=new");
  return true;
}
export type Provider = {
  keys: string[]; poll?: (ref: string) => Promise<boolean>;
  label: string; methods: string; recurring: () => boolean; bundles?: boolean; enabled: () => boolean;
  checkout: (u: User, plan: Plan) => Promise<{ url?: string; instructions?: string; form?: { action: string; fields: Record<string, string> }; ref?: string }>;
  confirm?: (ref: string, u: User) => Promise<boolean>;
  cancel?: (sub: any) => Promise<void>;
  webhook?: (raw: string, req: Request) => Promise<unknown>;
};

