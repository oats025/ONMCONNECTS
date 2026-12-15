import { useEffect, useRef, useState } from "react";
import { Security, FeatureButton, BundlePicker } from "./extras";
import { api, upload, useLoad, useSession, go, here, Link, Card, Form, Input, PhoneInput, Note, Err, Empty, Loading, money, date, Badges, COUNTRIES } from "./ui";
import { Editor, Report } from "./market";
import { Alerts, Invite } from "./growth";
import { PRICE_USD, SELLER_TYPES, KINDS, EQUIPMENT_PACK } from "../shared/config";

function MembershipBanner() {
  const { me } = useSession(); const m = me.user.membership;
  const days = (d: string) => Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 864e5));
  const text = m.state === "active" ? `Active member. ${m.auto_renew ? "Renews" : "Paid until"} ${date(m.paid_until)}.`
    : m.state === "trial" ? `Free trial: ${days(m.trial_ends_at)} day(s) left. Expires ${date(m.trial_ends_at)}.`
    : m.state === "unverified" ? "Verify your email to start your free trial." : "Your membership has expired. Your listings are hidden and messaging is paused.";
  return <div className={"status " + m.state}><span><b>Subscription: {me.user.role === "admin" ? "administrator" : m.state}</b> · {text}</span>
    {m.state === "unverified" ? <button className="btn" onClick={async () => { await api("/verify/resend", {}); alert("Verification email sent."); }}>Resend email</button>
      : !m.auto_renew && <Link className="btn gold" to="/dashboard?tab=membership">{m.state === "active" ? "Extend" : "Subscribe"}</Link>}</div>;
}

function Billing() {
  const { me, refresh } = useSession(); const m = me.user.membership;
  const { data: providers } = useLoad("/billing/providers");
  const history = useLoad("/billing/history");
  const [msg, setMsg] = useState(""); const [error, setError] = useState(""); const [months, setMonths] = useState(1);
  useEffect(() => {
    const q = new URLSearchParams(here().search), provider = q.get("provider");
    if (!provider) return;
    if (q.get("status") === "cancelled") { setMsg("Checkout cancelled. You have not been charged."); return; }
    const ref = provider === "dpo" ? q.get("TransactionToken") : q.get("ref");
    setMsg("Confirming your payment…");
    const done = () => { refresh(); history.reload(); setMsg("Thank you. If your membership does not update within a few minutes, contact support."); };
    if (!["stripe", "paypal"].includes(provider)) api("/billing/confirm", { provider, ref: ref || "return" }).then(done).catch((e) => { setMsg(""); setError(e.message); });
    else setTimeout(done, 3000);
  }, []);
  const pay = async (id: string, product?: string) => {
    setError(""); setMsg("");
    try {
      const r = await api("/billing/checkout", { provider: id, months, product });
      location.href = r.url;
    } catch (e: any) { setError(e.message); }
  };
  return <>
    <h2>Membership · US${PRICE_USD} per month</h2>
    {msg && <p className="note pre">{msg}</p>}<Err>{error}</Err>
    {m.auto_renew ? <><p>Auto-renewal is on. Next renewal {date(m.paid_until)}.</p>
      <button className="btn" onClick={async () => { if (!confirm("Cancel auto-renewal?")) return; try { await api("/billing/cancel", {}); await refresh(); setMsg("Auto-renewal cancelled."); } catch (e: any) { setError(e.message); } }}>Cancel membership</button></>
      : providers?.length ? <><h3>Choose your plan</h3><BundlePicker value={months} onChange={setMonths} /><h3>Pay with</h3>
        <div className="methods">{providers.filter((p: any) => months === 1 || p.bundles).map((p: any) => <button key={p.id} className="method" onClick={() => pay(p.id)}>
        <b>{p.label}</b><span>{p.methods}</span><small>{months > 1 ? `One payment for ${months} months, no automatic renewal` : p.recurring ? "Renews automatically" : "One month, renew when you choose"}</small></button>)}</div>
        {months > 1 && providers.some((p: any) => !p.bundles) && <p className="muted small">PayPal sells single months only.</p>}</>
      : <Note>No payment method is switched on yet. The site owner needs to add payment keys.</Note>}
    {SELLER_TYPES.includes(me.user.account_type) && providers?.some((p: any) => p.bundles) && <>
      <h2>Equipment Listing Pack · US${EQUIPMENT_PACK.usd}</h2>
      <p>Sell mining machinery without a monthly membership: {EQUIPMENT_PACK.listings} equipment listings, each public for {EQUIPMENT_PACK.days} days after approval. One payment, no renewal. Contact details of buyers and messaging still need a membership.</p>
      <p><b>Listings left: {me.user.equipment_credits ?? 0}</b></p>
      <div className="methods">{providers.filter((p: any) => p.bundles).map((p: any) => <button key={p.id} className="method" onClick={() => pay(p.id, "equipment_pack")}><b>{p.label}</b><span>US${EQUIPMENT_PACK.usd} for {EQUIPMENT_PACK.listings} listings</span></button>)}</div></>}
    <h2>Payment history</h2>
    {history.data?.length ? <div className="table"><table><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead>
      <tbody>{history.data.map((p: any) => <tr key={p.provider_ref}><td>{date(p.created_at)}</td><td>{p.provider}</td><td className="ref">{p.provider_ref}</td><td>US${p.amount_cents / 100}</td><td>{p.status}</td></tr>)}</tbody></table></div> : <Empty>No payments yet.</Empty>}
  </>;
}

function Profile() {
  const { me, refresh } = useSession(); const u = me.user;
  const docs = useLoad("/me/documents");
  const [msg, set] = useState(""); const [error, setError] = useState("");
  const send = async (list: FileList | null, purpose: string) => {
    setError("");
    try { for (const f of Array.from(list ?? [])) await upload(f, purpose); set("Uploaded."); docs.reload(); refresh(); } catch (e: any) { setError(e.message); }
  };
  return <>
    <h2>Profile</h2>
    <Form className="form two" submit="Save profile" onSubmit={async (v) => { await api("/me", { ...v, listed: !!v.listed }, "PUT"); await refresh(); set("Profile saved."); }}>
      <Input f={{ key: "full_name", label: "Full name", type: "text", required: true }} value={u.full_name} />
      <Input f={{ key: "company", label: "Company name", type: "text" }} value={u.company} />
      <PhoneInput value={u.phone} />
      <Input f={{ key: "country", label: "Country", type: "select", options: COUNTRIES, required: true }} value={u.country} />
      <Input f={{ key: "website", label: "Website", type: "text" }} value={u.website} />
      <Input f={{ key: "bio", label: "About you or your company", type: "textarea" }} value={u.bio} />
      <label className="check full"><input type="checkbox" name="listed" defaultChecked={u.listed} /> <span>Show my profile in the member directory</span></label>
    </Form>
    {msg && <Note>{msg}</Note>}<Err>{error}</Err>
    <div className="uploads"><label><span>Company logo</span><input type="file" accept="image/*" onChange={(e) => send(e.target.files, "logo")} /></label>
      <label><span>Profile photograph</span><input type="file" accept="image/*" onChange={(e) => send(e.target.files, "avatar")} /></label>
      <label><span>Business verification documents</span><input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.docx" onChange={(e) => send(e.target.files, "verification")} /></label></div>
    <Badges x={u} />
    <ul className="docs">{docs.data?.map((d: any) => <li key={d.id}><span>{d.name}<small>{d.review_note}</small></span><span className="badge">{d.review}</span><a className="btn" href={`/api/files/${d.id}`}>Download</a></li>)}</ul>
  </>;
}

function MyListings() {
  const { data, reload } = useLoad("/me/listings");
  if (!data) return <Loading />;
  const sum = (k: string) => data.reduce((n: number, l: any) => n + l[k], 0);
  return <>
    <div className="row between"><h2>My listings</h2><Link className="btn gold" to="/dashboard?tab=new">+ New listing</Link></div>
    <div className="stats"><div><b>{data.length}</b>Listings</div><div><b>{sum("views")}</b>Views</div><div><b>{sum("saves")}</b>Saves</div><div><b>{sum("inquiries")}</b>Inquiries</div></div>
    {data.length ? <div className="table"><table><thead><tr><th>Listing</th><th>Type</th><th>Status</th><th>Views</th><th>Saves</th><th>Inquiries</th><th /></tr></thead>
      <tbody>{data.map((l: any) => <tr key={l.id}><td><Link to={`/listing/${l.id}`}>{l.title}</Link>{l.reject_reason && <small className="err">{l.reject_reason}</small>}</td>
        <td>{(KINDS as any)[l.kind].label}</td><td><span className={"badge " + (l.status === "approved" ? "ok" : "")}>{l.status}</span></td><td>{l.views}</td><td>{l.saves}</td><td>{l.inquiries}</td>
        <td className="row"><Link className="btn" to={`/dashboard?tab=edit&id=${l.id}`}>Edit</Link>{l.status === "approved" && !l.featured && <FeatureButton id={l.id} />}<button className="btn" onClick={async () => { if (confirm(`Delete "${l.title}"?`)) { await api(`/listings/${l.id}`, undefined, "DELETE"); reload(); } }}>Delete</button></td></tr>)}</tbody></table></div>
      : <Empty>You have not listed anything yet.</Empty>}
  </>;
}

function Inquiries() {
  const { me } = useSession();
  const { data } = useLoad("/conversations");
  const rows = data?.filter((c: any) => c.listing_id) ?? [];
  return <><h2>Inquiries</h2>{rows.length ? <div className="table"><table><thead><tr><th>Listing</th><th>With</th><th>Direction</th><th>Status</th><th /></tr></thead><tbody>
    {rows.map((c: any) => <tr key={c.id}><td>{c.listing_title}</td><td>{c.other_name}</td><td>{c.started_by === me.user.id ? "Sent" : "Received"}</td>
      <td>{c.last_sender === me.user.id ? "Awaiting their reply" : "Awaiting your reply"}</td><td><Link className="btn" to={`/messages?c=${c.id}`}>Open</Link></td></tr>)}</tbody></table></div> : <Empty>No inquiries yet.</Empty>}</>;
}

function Saved() {
  const { data } = useLoad("/me/saved");
  return <><h2>Saved listings</h2>{data?.length ? <div className="grid">{data.map((l: any) => <Card key={l.id} l={l} />)}</div> : <Empty>Tap ☆ Save on any listing to keep it here.</Empty>}</>;
}

export function Dashboard({ query }: { query: URLSearchParams }) {
  const { me } = useSession(); const u = me.user;
  const seller = SELLER_TYPES.includes(u.account_type) || u.role === "admin";
  const tab = query.get("tab") || "overview";
  const tabs: [string, string][] = [["overview", "Overview"], ...(seller ? [["listings", "My listings"], ["new", "New listing"]] as [string, string][] : []),
    ["saved", "Saved"], ["alerts", "Alerts"], ["invite", "Invite & earn"], ["inquiries", "Inquiries"], ["membership", "Membership"], ["profile", "Profile & verification"], ["security", "Security"]];
  return <div className="wrap section">
    <p className="eyebrow">Dashboard</p><h1>Welcome, {u.full_name.split(" ")[0]}</h1>
    <MembershipBanner />
    <nav className="tabs">{tabs.map(([k, v]) => <Link key={k} to={`/dashboard?tab=${k}`} className={tab === k ? "on" : ""}>{v}</Link>)}<Link to="/messages">Messages{me.unread ? ` (${me.unread})` : ""}</Link></nav>
    {tab === "listings" ? <MyListings /> : tab === "new" ? <Editor key="new" /> : tab === "edit" ? <Editor key={query.get("id")!} id={query.get("id")!} />
      : tab === "saved" ? <Saved /> : tab === "alerts" ? <Alerts /> : tab === "invite" ? <Invite /> : tab === "inquiries" ? <Inquiries /> : tab === "membership" ? <Billing /> : tab === "profile" ? <Profile /> : tab === "security" ? <Security /> : <>
      <div className="grid tiles">
        {seller && <Link className="tile" to="/dashboard?tab=new"><h3>Publish</h3><p>Minerals, a mine for sale or an investment opportunity.</p></Link>}
        <Link className="tile" to="/minerals"><h3>Browse minerals</h3><p>Find supply by mineral, country and grade.</p></Link>
        <Link className="tile" to="/mines"><h3>Discover mines</h3><p>Operations open to acquisition.</p></Link>
        <Link className="tile" to="/investments"><h3>Investments</h3><p>Projects looking for partners.</p></Link>
        <Link className="tile" to="/messages"><h3>Conversations</h3><p>{me.unread || 0} unread.</p></Link>
      </div>
      {!!me.notifications?.length && <><h2>Notifications</h2><ul className="docs">{me.notifications.map((n) => <li key={n.id}><Link to={n.link}>{n.body}</Link><small>{date(n.created_at)}</small></li>)}</ul></>}
    </>}
  </div>;
}

export function Messages({ query, tick }: { query: URLSearchParams; tick: number }) {
  const { me, refresh } = useSession();
  const id = query.get("c");
  const list = useLoad("/conversations", [tick, id]);
  const t = useLoad(id ? `/conversations/${id}` : null, [tick, id]);
  const end = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState("");
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); if (t.data) refresh(); }, [t.data]);
  useEffect(() => setFiles([]), [id]);
  const current = list.data?.find((c: any) => c.id === id);
  const active = me.user.membership.active;
  return <div className={"wrap section messages" + (id ? " open" : "")}><h1>Private Messages</h1>
    <p className="disclaimer">Never pay a deposit or fee on the strength of a chat. Verify the person, the licence and the goods first.</p>
    <div className={"chat" + (id ? " open" : "")}>
      <aside>{list.data?.length ? list.data.map((c: any) => <Link key={c.id} to={`/messages?c=${c.id}`} className={c.id === id ? "on" : ""}>
        <b>{c.other_name}{c.unread > 0 && <em>{c.unread}</em>}</b><small>{c.listing_title}</small><span>{c.preview}</span></Link>) : <p className="muted pad">No conversations yet. Open a listing and press Contact.</p>}</aside>
      <section>{!id ? <p className="muted pad">Choose a conversation.</p> : !t.data ? <p className="pad">{t.error || "Loading…"}</p> : <>
        <header><Link to="/messages" className="back">← </Link><div><b>{current?.other_name}</b>{current?.listing_id && <Link to={`/listing/${current.listing_id}`}>{current.listing_title}</Link>}</div>
          <button className="link" onClick={async () => { await api(`/blocks/${t.data.other_id}`, {}); t.reload(); }}>{t.data.i_blocked ? "Unblock" : "Block"}</button></header>
        <Report target={{ conversation_id: id }} />
        <div className="bubbles">{t.data.messages.map((m: any) => <div key={m.id} className={"bubble" + (m.sender_id === me.user.id ? " me" : "")}>
          {m.body && <p className="pre">{m.body}</p>}
          {m.files.map((f: any) => f.mime.startsWith("image/") ? <a key={f.id} href={`/api/files/${f.id}`} target="_blank"><img src={`/api/files/${f.id}`} alt={f.name} /></a> : <a key={f.id} href={`/api/files/${f.id}`}>📎 {f.name}</a>)}
          <small>{new Date(m.created_at).toLocaleString()} {m.sender_id === me.user.id && (m.read_at ? "· Read" : "· Sent")}</small></div>)}<div ref={end} /></div>
        {t.data.blocked ? <p className="muted pad">Messaging is blocked.</p> : !active ? <p className="pad"><Link to="/dashboard?tab=membership">Activate your membership</Link> to reply.</p>
          : <Form className="composer" submit="Send" onSubmit={async (v, form) => { await api(`/conversations/${id}`, { body: v.body, files: files.map((f) => f.id) }); form.reset(); setFiles([]); t.reload(); list.reload(); }}>
            <textarea name="body" rows={2} placeholder="Write a message" maxLength={5000} />
            <label className="attach">📎<input type="file" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setError(""); try { const r = await upload(f, "attachment"); setFiles((x) => [...x, r]); } catch (x: any) { setError(x.message); } }} /></label>
            {files.length > 0 && <small>{files.map((f) => f.name).join(", ")}</small>}<Err>{error}</Err>
          </Form>}
      </>}</section>
    </div>
  </div>;
}
