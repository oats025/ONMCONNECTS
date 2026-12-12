// Owner wallet. This site never holds money: Stripe, DPO and NOWPayments do.
// Only Stripe is asked to move funds (to the bank account saved in Stripe). Other withdrawals
// are made on the provider's own site and can be written down here to keep the books straight.
import { route, sql, env, fail, requireAdmin, text, limit, sendEmail, type User } from "./lib";
import { providers } from "./billing";
import { base } from "./billing-core";

async function stripe(path: string, params?: Record<string, string>, key?: string) {
  let r: Response;
  try {
    r = await fetch(base("STRIPE_API_BASE", "https://api.stripe.com") + path, {
      method: params ? "POST" : "GET", signal: AbortSignal.timeout(20000),
      headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, ...(params ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...(key ? { "idempotency-key": key } : {}) },
      body: params ? new URLSearchParams(params).toString() : undefined,
    });
  } catch { fail(502, "Stripe did not answer. Check your Stripe dashboard before trying again."); }
  const data: any = await r!.json().catch(() => ({}));
  // The owner is the only reader, so Stripe's own explanation is the useful one.
  if (!r!.ok) fail(502, "Stripe: " + (data.error?.message || r!.status));
  return data;
}

const sum = (list: any[] = []) => list.filter((x) => x.currency === "usd").reduce((a, x) => a + x.amount, 0);
async function stripeBalance() {
  const b = await stripe("/v1/balance");
  return { available_cents: sum(b.available), pending_cents: sum(b.pending),
    other: (b.available ?? []).filter((x: any) => x.currency !== "usd" && x.amount > 0).map((x: any) => ({ currency: x.currency, cents: x.amount })) };
}

route("GET", "/api/admin/wallet", async (c) => {
  requireAdmin(c.user);
  const rows = await sql`select k.id, coalesce(p.cents, 0)::int as collected, coalesce(w.cents, 0)::int as withdrawn
    from (values ('stripe'), ('paypal'), ('dpo'), ('nowpayments')) k(id)
    left join (select provider, sum(amount_cents) as cents from payments where status = 'paid' group by 1) p on p.provider = k.id
    left join (select provider, sum(amount_cents) as cents from withdrawals where status = 'sent' group by 1) w on w.provider = k.id`;
  let live: any = null, live_error = "";
  if (providers.stripe!.enabled()) await stripeBalance().then((b) => (live = b)).catch((e) => (live_error = e.message));
  return {
    accounts: rows.map((r: any) => ({ id: r.id, label: providers[r.id]!.label, connected: providers[r.id]!.enabled(), collected_cents: r.collected, withdrawn_cents: r.withdrawn })),
    stripe: live, stripe_error: live_error,
    history: await sql`select id, provider, amount_cents, currency, method, status, note, reference, created_at from withdrawals order by created_at desc limit 100`,
  };
});

const cents = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s) || Number(s) <= 0) fail(400, "Enter an amount such as 250 or 250.50");
  return Math.round(Number(s) * 100);
};

async function confirmPassword(owner: User, password: unknown) {
  limit("withdraw:" + owner.id, 5, 3600);
  const [u] = await sql`select password_hash from users where id = ${owner.id}`;
  if (!(await Bun.password.verify(String(password ?? ""), u.password_hash))) fail(403, "That password is not correct");
}

route("POST", "/api/admin/wallet/withdraw", async (c) => {
  const owner = requireAdmin(c.user), b = await c.body();
  const amount = cents(b.amount);
  if (!/^[0-9a-f-]{36}$/i.test(b.request_id ?? "")) fail(400, "Reload the page and try again");
  if (!providers.stripe!.enabled()) fail(409, "Stripe is not connected yet");
  await confirmPassword(owner, b.password);
  const balance = await stripeBalance();
  if (amount > balance.available_cents) fail(400, `Only US$${(balance.available_cents / 100).toFixed(2)} is available to withdraw`);
  // The row is claimed first, so a double click or a retry can never send the money twice.
  const [row] = await sql`insert into withdrawals (request_id, provider, amount_cents, method, status) values (${b.request_id}, 'stripe', ${amount}, 'bank payout', 'sending')
    on conflict (request_id) do nothing returning id`;
  if (!row) fail(409, "This withdrawal was already submitted. Check the history below.");
  let payout: any;
  try {
    payout = await stripe("/v1/payouts", { amount: String(amount), currency: "usd", description: "ONMCONNECT withdrawal" }, "onm-" + b.request_id);
  } catch (e: any) {
    await sql`update withdrawals set status = 'failed', note = ${String(e.message).slice(0, 300)} where id = ${row.id}`;
    throw e;
  }
  await sql`update withdrawals set status = 'sent', reference = ${payout.id} where id = ${row.id}`;
  await sql`insert into audit (admin_id, action, target) values (${owner.id}, 'withdraw', ${payout.id})`;
  await sendEmail(owner.email, "ONMCONNECT withdrawal requested", `A withdrawal of US$${(amount / 100).toFixed(2)} was sent to your bank through Stripe (${payout.id}).\nIf this was not you, change your password and your Stripe keys immediately.`);
  return { ok: true, reference: payout.id };
});

route("POST", "/api/admin/wallet/record", async (c) => {
  const owner = requireAdmin(c.user), b = await c.body();
  if (!["paypal", "dpo", "nowpayments"].includes(b.provider)) fail(400, "Choose PayPal, DPO Pay or cryptocurrency");
  const amount = cents(b.amount), note = text(b.note, "Note", { required: false, max: 300 });
  await sql`insert into withdrawals (request_id, provider, amount_cents, method, status, note) values (gen_random_uuid(), ${b.provider}, ${amount}, 'recorded by you', 'sent', ${note})`;
  await sql`insert into audit (admin_id, action, target) values (${owner.id}, 'record-withdrawal', ${b.provider})`;
  return { ok: true };
});
route("POST", "/api/admin/wallet/remove/:id", async (c) => {
  requireAdmin(c.user);
  // Only your own notes can be removed. Stripe withdrawals stay on record.
  const done = await sql`delete from withdrawals where id::text = ${c.params[0]!} and method = 'recorded by you' returning id`;
  if (!done.length) fail(404, "Not found");
  return { ok: true };
});
