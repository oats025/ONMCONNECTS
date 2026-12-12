// One-time owner sign-up at the secret admin address. It needs the email in OWNER_EMAIL
// and the setup key from the server's settings, and it closes once the owner exists.
import { createHash, timingSafeEqual } from "node:crypto";
import { route, sql, fail, text, json, limit, sendEmail, OWNER_EMAIL, ADMIN_PATH, ADMIN_SETUP_KEY } from "./lib";
import { startSession } from "./auth";

export const ownerExists = async () => !!(await sql`select 1 from users where lower(email) = ${OWNER_EMAIL} and role = 'admin'`).length;
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

route("POST", "/api/owner/setup", async (c) => {
  limit("owner-setup:" + c.ip, 5, 3600);
  const b = await c.body();
  // To anyone who does not know the address, or once you have signed up, there is nothing here.
  if (!ADMIN_PATH || !ADMIN_SETUP_KEY || !OWNER_EMAIL || !same(String(b.path ?? ""), "/" + ADMIN_PATH) || (await ownerExists())) fail(404, "Not found");
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!same(String(b.key ?? ""), ADMIN_SETUP_KEY) || email !== OWNER_EMAIL) fail(400, "The email or setup key is not correct");
  const name = text(b.full_name, "Full name");
  const password = String(b.password ?? "");
  if (password.length < 12 || password.length > 200) fail(400, "Use a password of at least 12 characters");
  const hash = await Bun.password.hash(password);
  // The setup key proves control of the server, so an address someone else typed in earlier is taken back.
  let [u] = await sql`update users set password_hash = ${hash}, full_name = ${name}, role = 'admin', email_verified = true, suspended = false, listed = false
    where lower(email) = ${email} returning id`;
  if (u) {
    await sql`delete from sessions where user_id = ${u.id}`;
    await sql`delete from tokens where user_id = ${u.id}`;
  } else {
    [u] = await sql`insert into users (email, password_hash, full_name, phone, country, account_type, role, email_verified, listed)
      values (${email}, ${hash}, ${name}, '', 'Other', 'mining_company', 'admin', true, false) returning id`;
  }
  await sql`insert into audit (admin_id, action, target) values (${u.id}, 'owner-setup', ${email})`;
  await sendEmail(email, "Your ONMCONNECT owner account is ready", "The owner account was just created. If this was not you, change ADMIN_SETUP_KEY and reset your password now.");
  return json({ ok: true }, 201, { "set-cookie": await startSession(u.id) });
});
