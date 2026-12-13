import { route, sql, fail, requireUser, membership, storage, needId, isId, limit, type User } from "./lib";
import { DOC_PURPOSES } from "../shared/config";

const MB = 1024 * 1024;
/** Identify the type from the file's own bytes; the browser's claim is ignored. */
export function sniff(b: Uint8Array, name: string): string | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && at(1, "PNG")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(0, "%PDF-")) return "application/pdf";
  if (at(4, "ftyp")) return "video/mp4";
  if (at(0, "PK\x03\x04") && /\.docx$/i.test(name)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (at(0, "PK\x03\x04") && /\.xlsx$/i.test(name)) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return null;
}
const IMAGES = ["image/jpeg", "image/png", "image/webp"];

route("POST", "/api/files", async (c) => {
  const u = requireUser(c.user);
  limit("upload:" + u.id, 100, 3600);
  const form = await c.req.formData().catch(() => fail(400, "Invalid upload"));
  const file = form.get("file") as File | null;
  const purpose = String(form.get("purpose"));
  const listingId = form.get("listing_id") ? String(form.get("listing_id")) : null;
  if (!file || typeof file === "string") fail(400, "Choose a file");
  const f = file as File;
  if (!(purpose in DOC_PURPOSES) && !["avatar", "logo", "verification", "attachment", "site"].includes(purpose)) fail(400, "Unknown document type");
  if (f.size > (purpose === "video" ? 100 : 15) * MB) fail(413, "File is too large (15 MB, videos 100 MB)");
  const data = new Uint8Array(await f.arrayBuffer());
  const mime = sniff(data, f.name) ?? fail(415, "Allowed: JPG, PNG, WEBP, PDF, DOCX, XLSX, MP4");
  if (["photo", "avatar", "logo", "site"].includes(purpose) && !IMAGES.includes(mime)) fail(415, "This must be a JPG, PNG or WEBP image");
  if (purpose === "video" && mime !== "video/mp4") fail(415, "Videos must be MP4");
  if (purpose === "site" && u.role !== "admin") fail(403, "Administrators only");

  if (purpose in DOC_PURPOSES) {
    if (!membership(u).active) fail(402, "An active membership is required for this");
    const [l] = await sql`select * from listings where id = ${needId(listingId)} and owner_id = ${u.id}`;
    if (!l) fail(404, "Listing not found");
    const [n] = await sql`select count(*)::int as n from files where listing_id = ${l.id}`;
    if (n.n >= 30) fail(400, "A listing can hold up to 30 files");
    // New material must be reviewed before it appears.
    await sql`update listings set status = case when status = 'removed' then status else 'pending' end,
      licence_verified = case when ${purpose} = 'licence' then false else licence_verified end, updated_at = now() where id = ${l.id}`;
  }
  if (purpose === "attachment" && !membership(u).active) fail(402, "An active membership is required for this");

  const key = crypto.randomUUID();
  await storage.put(key, data, mime);
  const [row] = await sql`insert into files ${sql({
    owner_id: u.id, listing_id: purpose in DOC_PURPOSES ? listingId : null, purpose,
    name: f.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(-120), mime, size: f.size, storage_key: key,
    expires_on: /^\d{4}-\d{2}-\d{2}$/.test(String(form.get("expires_on") ?? "")) && purpose in DOC_PURPOSES ? String(form.get("expires_on")) : null,
  })} returning id, name, purpose, mime, size, review`;
  if (purpose === "avatar") await sql`update users set avatar_file = ${row.id} where id = ${u.id}`;
  if (purpose === "logo") await sql`update users set logo_file = ${row.id} where id = ${u.id}`;
  if (purpose === "site") await sql`insert into content values ('hero_image', ${row.id}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  return row;
});

async function canRead(f: any, u: User | null): Promise<boolean> {
  if (u && (u.id === f.owner_id || u.role === "admin")) return true;
  if (["avatar", "logo", "site"].includes(f.purpose)) return true;
  if (f.purpose === "attachment") {
    if (!u || !f.message_id) return false;
    return (await sql`select 1 from messages m join conversations v on v.id = m.conversation_id
      where m.id = ${f.message_id} and (v.user_a = ${u.id} or v.user_b = ${u.id})`).length > 0;
  }
  const access = DOC_PURPOSES[f.purpose]?.access;
  if (!access || access === "admin") return false;
  const [l] = await sql`select status from listings where id = ${f.listing_id}`;
  if (l?.status !== "approved" || f.review === "rejected") return false;
  return access === "public" || (!!u && membership(u).active);
}

route("GET", "/api/files/:id", async (c) => {
  const [f] = isId(c.params[0]) ? await sql`select * from files where id = ${c.params[0]}` : [];
  if (!f || !(await canRead(f, c.user))) fail(404, "File not available");
  const inline = IMAGES.includes(f.mime) || f.mime === "video/mp4";
  const blob = storage.get(f.storage_key);
  const headers: Record<string, string> = {
    "content-type": f.mime, "x-content-type-options": "nosniff", "accept-ranges": "bytes",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    "cache-control": ["avatar", "logo", "site"].includes(f.purpose) ? "public, max-age=3600" : "private, no-store",
    "content-security-policy": "default-src 'none'; sandbox",
  };
  const range = c.req.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/);
  if (range && f.mime === "video/mp4") {
    const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : f.size - 1, f.size - 1);
    if (start <= end) return new Response(blob.slice(start, end + 1), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${f.size}` } });
  }
  return new Response(blob, { headers });
});

route("DELETE", "/api/files/:id", async (c) => {
  const u = requireUser(c.user);
  const [f] = await sql`delete from files where id = ${needId(c.params[0])} and owner_id = ${u.id} and purpose <> 'attachment' returning *`;
  if (!f) fail(404, "Not found");
  await storage.remove(f.storage_key);
  return { ok: true };
});
route("GET", "/api/me/documents", async (c) =>
  sql`select id, name, purpose, review, review_note, created_at from files where owner_id = ${requireUser(c.user).id} and purpose = 'verification' order by created_at desc`);
