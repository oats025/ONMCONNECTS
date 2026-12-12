import { route, sql, fail, text, requireUser, requireMember, needId, isId, notify, push, sendEmail, limit, membership, APP_URL, type User } from "./lib";

async function thread(id: string, u: User) {
  const [v] = await sql`select * from conversations where id = ${needId(id)} and (user_a = ${u.id} or user_b = ${u.id})`;
  if (!v) fail(404, "Conversation not found");
  return { ...v, other: (v.user_a === u.id ? v.user_b : v.user_a) as string };
}
async function blockedBetween(a: string, b: string) {
  return (await sql`select 1 from blocks where (blocker = ${a} and blocked = ${b}) or (blocker = ${b} and blocked = ${a})`).length > 0;
}

async function deliver(u: User, v: { id: string; other: string }, body: string, fileIds: unknown) {
  const ids = Array.isArray(fileIds) ? fileIds.filter(isId).slice(0, 5) : [];
  if (!body && !ids.length) fail(400, "Write a message or attach a file");
  const [m] = await sql`insert into messages (conversation_id, sender_id, body) values (${v.id}, ${u.id}, ${body}) returning *`;
  for (const id of ids) await sql`update files set message_id = ${m.id} where id = ${id} and owner_id = ${u.id} and purpose = 'attachment' and message_id is null`;
  await sql`update conversations set last_at = now() where id = ${v.id}`;
  push(v.other, { type: "message", conversation_id: v.id });
  const name = u.company || u.full_name;
  await notify(v.other, `New message from ${name}`, `/messages?c=${v.id}`);
  // At most one email per conversation per quarter hour.
  const [recent] = await sql`select count(*)::int as n from messages where conversation_id = ${v.id} and sender_id = ${u.id} and created_at > now() - interval '15 minutes'`;
  if (recent.n === 1) {
    const [to] = await sql`select email from users where id = ${v.other}`;
    await sendEmail(to.email, `New message from ${name} on ONMCONNECT`, `Sign in to read and reply:\n${APP_URL}/messages?c=${v.id}`);
  }
  return m;
}

route("POST", "/api/conversations", async (c) => {
  const u = requireMember(c.user);
  limit("conv:" + u.id, 30, 3600);
  const b = await c.body();
  let other: string, listingId: string | null = null;
  if (isId(b.listing_id)) {
    const [l] = await sql`select id, owner_id from listings where id = ${b.listing_id} and status = 'approved'`;
    if (!l) fail(404, "Listing not available");
    other = l.owner_id; listingId = l.id;
  } else other = needId(b.user_id);
  if (other === u.id) fail(400, "You cannot message yourself");
  const [target] = await sql`select id, listed from users where id = ${other} and not suspended and email_verified`;
  if (!target) fail(404, "This member is not available");
  if (await blockedBetween(u.id, other)) fail(403, "Messaging is not available between these accounts");
  const [a, z] = [u.id, other].sort();
  let [v] = await sql`select id from conversations where user_a = ${a} and user_b = ${z} and listing_id is not distinct from ${listingId}`;
  if (!v) [v] = await sql`insert into conversations (user_a, user_b, listing_id) values (${a}, ${z}, ${listingId}) returning id`;
  await deliver(u, { id: v.id, other }, text(b.body, "Message", { max: 5000 }), b.files);
  return { id: v.id };
});

route("GET", "/api/conversations", async (c) => {
  const u = requireUser(c.user);
  return sql`select v.id, v.listing_id, l.title as listing_title, o.id as other_id, coalesce(o.company, o.full_name) as other_name,
    o.owner_verified, o.company_verified, v.last_at,
    (select body from messages m where m.conversation_id = v.id order by m.created_at desc limit 1) as preview,
    (select sender_id from messages m where m.conversation_id = v.id order by m.created_at desc limit 1) as last_sender,
    (select sender_id from messages m where m.conversation_id = v.id order by m.created_at limit 1) as started_by,
    (select count(*)::int from messages m where m.conversation_id = v.id and m.sender_id <> ${u.id} and m.read_at is null) as unread
    from conversations v join users o on o.id = case when v.user_a = ${u.id} then v.user_b else v.user_a end
    left join listings l on l.id = v.listing_id
    where v.user_a = ${u.id} or v.user_b = ${u.id} order by v.last_at desc`;
});

route("GET", "/api/conversations/:id", async (c) => {
  const u = requireUser(c.user);
  const v = await thread(c.params[0], u);
  // Lapsed members keep their history, but cannot mark as read or reply.
  if (membership(u).active) {
    const read = await sql`update messages set read_at = now() where conversation_id = ${v.id} and sender_id <> ${u.id} and read_at is null returning id`;
    if (read.length) push(v.other, { type: "read", conversation_id: v.id });
  }
  const messages = await sql`select * from messages where conversation_id = ${v.id} order by created_at desc limit 200`;
  const files = await sql`select f.id, f.name, f.mime, f.message_id from files f join messages m on m.id = f.message_id where m.conversation_id = ${v.id}`;
  const [mine] = await sql`select 1 as x from blocks where blocker = ${u.id} and blocked = ${v.other}`;
  return {
    messages: messages.reverse().map((m: any) => ({ ...m, files: files.filter((f: any) => f.message_id === m.id) })),
    i_blocked: !!mine, blocked: await blockedBetween(u.id, v.other), other_id: v.other,
  };
});

route("POST", "/api/conversations/:id", async (c) => {
  const u = requireMember(c.user);
  limit("msg:" + u.id, 60, 60);
  const v = await thread(c.params[0], u);
  if (await blockedBetween(u.id, v.other)) fail(403, "Messaging is blocked for this conversation");
  const [t] = await sql`select suspended from users where id = ${v.other}`;
  if (t.suspended) fail(403, "This member is not available");
  const b = await c.body();
  return deliver(u, v, text(b.body, "Message", { max: 5000, required: false }), b.files);
});

route("POST", "/api/blocks/:id", async (c) => {
  const u = requireUser(c.user), other = needId(c.params[0]);
  const gone = await sql`delete from blocks where blocker = ${u.id} and blocked = ${other} returning 1`;
  if (!gone.length) await sql`insert into blocks select ${u.id}::uuid, id from users where id = ${other} and id <> ${u.id}`;
  return { blocked: !gone.length };
});
