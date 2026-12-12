// Usage: bun server/cli.ts make-admin you@example.com
import { sql, OWNER_EMAIL } from "./lib";
import { migrate } from "./index";
const [cmd, email] = process.argv.slice(2);
await migrate();
if (cmd === "make-admin" && email && OWNER_EMAIL && email.toLowerCase() !== OWNER_EMAIL) console.log("OWNER_EMAIL is set, so only that address can be administrator.");
else if (cmd === "make-admin" && email) {
  const r = await sql`update users set role = 'admin', email_verified = true where lower(email) = ${email.toLowerCase()} returning email`;
  console.log(r.length ? `${r[0].email} is now an administrator` : "No account with that email. Register it on the website first.");
} else console.log("Commands: make-admin <email>");
await sql.close();
