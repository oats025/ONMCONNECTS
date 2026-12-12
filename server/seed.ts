// Fictional SAMPLE data for local development only. Never run on a live site.
import { sql, PROD } from "./lib";
import { migrate } from "./index";
if (PROD) throw new Error("Refusing to add sample data in production");
await migrate();
const hash = await Bun.password.hash("sample-password-123");
const user = async (email: string, name: string, company: string, type: string, extra = {}) =>
  (await sql`insert into users ${sql({ email, password_hash: hash, full_name: name, company, phone: "+000 0000000", country: "South Africa", account_type: type, email_verified: true, trial_ends_at: new Date(Date.now() + 7 * 864e5), ...extra })}
    on conflict do nothing returning id`)[0]?.id;
const owner = await user("owner@sample.test", "Sample Owner", "Sample Minerals (fictional)", "mine_owner", { company_verified: true });
await user("investor@sample.test", "Sample Investor", "Sample Capital (fictional)", "investor");
await user("admin@sample.test", "Sample Admin", "", "investor", { role: "admin" });
if (owner) {
  const add = async (kind: string, v: Record<string, any>, details: object) => {
    const [l] = await sql`insert into listings ${sql({ owner_id: owner, kind, status: "approved", description: "Fictional sample listing for testing the platform.", ...v })} returning id`;
    await sql`update listings set details = ${details}::jsonb where id = ${l.id}`;
  };
  const m = { capacity: "500 per month", min_order: "10", export: "Subject to permit" };
  await add("mineral", { title: "SAMPLE Copper concentrate", category: "Copper", country: "Zambia", location: "Copperbelt", quantity: 1200, unit: "tonnes", price: 2100, price_unit: "tonne", grade: 28, grade_unit: "%" }, m);
  await add("mineral", { title: "SAMPLE Lithium spodumene", category: "Lithium", country: "Zimbabwe", location: "Midlands", quantity: 3000, unit: "tonnes", grade: 6, grade_unit: "%" }, m);
  await add("mineral", { title: "SAMPLE Chrome ore", category: "Chrome", country: "South Africa", location: "Rustenburg", quantity: 9000, unit: "tonnes", price: 240, price_unit: "tonne", grade: 42, grade_unit: "%" }, m);
  await add("mine", { title: "SAMPLE Northern Copper Project", category: "Copper", country: "Namibia", location: "Tsumeb", price: 4500000, op_status: "Under development" },
    { ownership: "Sample", licence_number: "SAMPLE-1", licence_authority: "Sample authority", licence_expiry: "2031-06-30", reserves: "Sample estimate only", capacity: "Sample", infrastructure: "Sample", seller_contact: "sample" });
  await add("opportunity", { title: "SAMPLE Manganese expansion", category: "Manganese", country: "Namibia", location: "Otjozondjupa", price: 750000, op_status: "Producing" },
    { opportunity_type: "Mine expansion", offer: "Sample", use_of_funds: "Sample" });
}
console.log("Sample accounts: owner@sample.test, investor@sample.test, admin@sample.test  password: sample-password-123");
await sql.close();
