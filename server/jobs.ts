import { sql, sendEmail, flushEmails, APP_URL } from "./lib";
import { providers } from "./billing";
import { runAlerts } from "./growth";
import { runExtras } from "./extras";

/** Send each reminder once. `key` includes the date it refers to, so a new period reminds again. */
async function remind(rows: any[], kind: string, subject: string, body: (u: any) => string) {
  for (const u of rows) {
    const key = `${kind}:${new Date(u.at).toISOString().slice(0, 10)}`;
    const fresh = await sql`insert into reminders values (${u.id}, ${key}) on conflict do nothing returning 1`;
    if (fresh.length) await sendEmail(u.email, subject, `Hello ${u.full_name},\n\n${body(u)}\n\n${APP_URL}/dashboard?tab=membership`);
  }
}
export async function runJobs() {
  const day = (d: Date) => new Date(d).toDateString();
  const base = sql`email_verified and not suspended and role = 'user'`;
  const noPlan = sql`not exists (select 1 from subscriptions s where s.user_id = users.id and s.status = 'active')`;
  await remind(await sql`select *, trial_ends_at as at from users where ${base} and paid_until is null and trial_ends_at between now() and now() + interval '2 days' and ${noPlan}`,
    "trial-ending", "Your ONMCONNECT trial ends soon", (u) => `Your free trial ends on ${day(u.at)}. Subscribe for US$50 per month to keep publishing and messaging.`);
  await remind(await sql`select *, trial_ends_at as at from users where ${base} and paid_until is null and trial_ends_at between now() - interval '7 days' and now() and ${noPlan}`,
    "trial-ended", "Your ONMCONNECT trial has ended", () => "Your free trial has ended. Subscribe for US$50 per month to publish listings and contact members.");
  await remind(await sql`select *, paid_until as at from users u where ${base} and paid_until between now() and now() + interval '3 days'
    and not exists (select 1 from subscriptions s where s.user_id = u.id and s.status = 'active')`,
    "renew", "Time to renew your ONMCONNECT membership", (u) => `Your paid period ends on ${day(u.at)}. This payment method does not renew by itself, so please pay for your next month.`);
  await remind(await sql`select *, paid_until as at from users u where ${base} and paid_until between now() and now() + interval '3 days'
    and exists (select 1 from subscriptions s where s.user_id = u.id and s.status = 'active')`,
    "autorenew", "Your ONMCONNECT membership renews soon", (u) => `Your membership renews automatically on ${day(u.at)} (US$50). You can cancel from your dashboard.`);
  await remind(await sql`select *, paid_until as at from users where ${base} and paid_until between now() - interval '7 days' and now() - interval '3 days'`,
    "lapsed", "Your ONMCONNECT membership has expired", () => "Renew to restore your listings and messaging.");
  for (const p of await sql`select provider, provider_ref from payments where status = 'pending' and created_at > now() - interval '2 days'`) {
    const g = providers[p.provider];
    if (g?.poll && g.enabled()) await g.poll(p.provider_ref).catch((e) => console.error(p.provider, e.message));
  }
  await runAlerts().catch((e) => console.error("alerts", e.message));
  await runExtras().catch((e) => console.error("extras", e.message));
  await sql`delete from sessions where expires_at < now()`;
  await sql`delete from tokens where expires_at < now()`;
  await flushEmails();
}
