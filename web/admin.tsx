import { useState } from "react";
import { api, upload, useLoad, Link, Form, Note, Err, Empty, date } from "./ui";
import { DEFAULTS } from "./copy";
import { Broadcast } from "./extras";
import { NewsAdmin } from "./more";
import { Columns, Bars } from "./charts";

const act = async (fn: () => Promise<unknown>, reload: () => void) => { try { await fn(); reload(); } catch (e: any) { alert(e.message); } };
const Table = ({ head, children }: { head: string[]; children: React.ReactNode }) => <div className="table"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
const Decide = ({ f, reload }: { f: any; reload: () => void }) => <span className="row tight"><a href={`/api/files/${f.id}`} target="_blank">{f.purpose}: {f.name}</a><span className={"badge " + (f.review === "verified" ? "ok" : "")}>{f.review}</span>
  <button className="btn" onClick={() => act(() => api(`/admin/files/${f.id}`, { review: "verified" }), reload)}>Verify</button><button className="btn" onClick={() => act(() => api(`/admin/files/${f.id}`, { review: "rejected" }), reload)}>Reject</button></span>;

function Stats() {
  const { data: s } = useLoad("/admin/stats");
  if (!s) return null;
  const tiles: [string, string][] = [["mrr", "Monthly recurring revenue (US$)"], ["revenue_month", "Received this month (US$)"], ["revenue_total", "Received all time (US$)"], ["users", "Users"], ["paying", "Active paid members"], ["trials", "Free trials"], ["expired", "Expired"], ["unverified", "Unverified email"], ["suspended", "Suspended"], ["pending_listings", "Listings to review"], ["documents", "Documents to check"], ["reports", "Open reports"], ["contact", "Contact messages"], ["conversations", "Conversations"]];
  return <><div className="stats">{tiles.map(([k, l]) => <div key={k}><b>{s[k].toLocaleString()}</b>{l}</div>)}</div>
    <h2>Marketplace</h2><Table head={["Type", "Status", "Count"]}>{s.listings.map((l: any) => <tr key={l.kind + l.status}><td>{l.kind}</td><td>{l.status}</td><td>{l.n}</td></tr>)}</Table></>;
}

const usd = (n: number) => "US$" + n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const day = (s: string) => new Date(s + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
const month = (s: string) => new Date(s + "-01T00:00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" });
const words = (s: string) => s.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const METHOD: Record<string, string> = { stripe: "Bank card (Stripe)", paypal: "PayPal", dpo: "Bank card (DPO Pay)", nowpayments: "Cryptocurrency" };

function Analytics() {
  const { data: a, error } = useLoad("/admin/analytics");
  if (!a) return <><Stats /><Err>{error}</Err></>;
  const series = (list: any[], key: string, scale = 1) => list.map((d) => ({ label: d.label, value: d[key] / scale }));
  const group = (list: any[], name: (s: string) => string = (s) => s) => list.map((d) => ({ label: name(d.label), value: d.n }));
  const rate = a.verified ? Math.round((a.ever_paid / a.verified) * 100) : 0;
  return <><Stats />
    <h2>Visitors, last 30 days</h2>
    <div className="charts"><Columns title="Visitors per day" data={series(a.daily, "visitors")} name={day} /><Columns title="Page views per day" data={series(a.daily, "views")} name={day} /></div>
    <h2>Growth, last 12 months</h2>
    <div className="charts"><Columns title="Money received" data={series(a.monthly, "revenue_cents", 100)} name={month} format={usd} /><Columns title="New members" data={series(a.monthly, "signups")} name={month} /></div>
    <h2>Engagement</h2>
    <div className="stats"><div><b>{a.inquiries.toLocaleString()}</b>New inquiries, 30 days</div><div><b>{a.messages.toLocaleString()}</b>Messages, 30 days</div><div><b>{a.saves.toLocaleString()}</b>Saved listings</div><div><b>{rate}%</b>Verified members who have paid ({a.ever_paid} of {a.verified})</div></div>
    <div className="charts"><Bars title="Most visited pages, 30 days" data={group(a.pages)} /><Bars title="Money by payment method, all time" data={group(a.methods, (s) => METHOD[s] ?? s)} format={usd} />
      <Bars title="Members by account type" data={group(a.types, words)} /><Bars title="Members by country" data={group(a.countries)} /></div>
    <h2>Top listings</h2>{a.top.length ? <Table head={["Listing", "Views", "Saves", "Inquiries"]}>{a.top.map((l: any) => <tr key={l.id}><td><Link to={`/listing/${l.id}`}>{l.title}</Link></td><td>{l.views}</td><td>{l.saves}</td><td>{l.inquiries}</td></tr>)}</Table> : <Empty>No approved listings yet.</Empty>}</>;
}

function Wallet() {
  const { data: w, error, reload } = useLoad("/admin/wallet");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [msg, setMsg] = useState(""); const [failed, setFailed] = useState("");
  if (!w) return <Err>{error}</Err>;
  const money = (c: number) => usd(c / 100);
  const kept = w.accounts.reduce((s: number, x: any) => s + x.collected_cents - x.withdrawn_cents, 0);
  const total = (k: string) => w.accounts.reduce((s: number, x: any) => s + x[k], 0);
  return <>
    <div className="stats">
      <div><b>{w.stripe ? money(w.stripe.available_cents) : "—"}</b>Ready to withdraw from Stripe</div>
      <div><b>{w.stripe ? money(w.stripe.pending_cents) : "—"}</b>On its way into Stripe</div>
      <div><b>{money(total("collected_cents"))}</b>Collected from members, all time</div>
      <div><b>{money(total("withdrawn_cents"))}</b>Withdrawn, all time</div>
      <div><b>{money(kept)}</b>Not yet marked withdrawn</div>
    </div>
    <p className="muted">Your money is held by the payment companies, not by this website. Collected amounts are what members paid, before the companies take their fees.</p>

    <h2>Withdraw to your bank</h2>
    {w.stripe_error && <Err>{w.stripe_error}</Err>}
    {!w.stripe ? !w.stripe_error && <Note>Add your Stripe keys on the server to turn this on.</Note>
      : <Form className="panel form" submit="Withdraw" onSubmit={async (v, form) => {
        setMsg(""); setFailed("");
        if (!confirm(`Send US$${v.amount} to the bank account saved in Stripe?`)) return;
        try { await api("/admin/wallet/withdraw", { amount: v.amount, password: v.password, request_id: requestId }); setMsg("Sent. Stripe usually takes a few business days to reach your bank."); form.reset(); }
        catch (e: any) { setFailed(e.message); }
        setRequestId(crypto.randomUUID()); reload();
      }}>
        <label><span>Amount (US$) *</span><input name="amount" inputMode="decimal" required placeholder={(w.stripe.available_cents / 100).toFixed(2)} /></label>
        <label><span>Your password, to confirm *</span><input name="password" type="password" autoComplete="current-password" required /></label>
      </Form>}
    {msg && <Note>{msg}</Note>}<Err>{failed}</Err>
    {w.stripe?.other.length > 0 && <p>Stripe also holds {w.stripe.other.map((x: any) => `${(x.cents / 100).toFixed(2)} ${x.currency.toUpperCase()}`).join(", ")}. Withdraw that in Stripe's dashboard.</p>}
    <p className="small">To choose when money leaves, set payouts to Manual in your Stripe dashboard. On automatic payouts, Stripe sends it by itself.</p>

    <h2>Your accounts</h2>
    <Table head={["Method", "Connected", "Collected", "Withdrawn", "Difference", "Where to withdraw"]}>{w.accounts.map((x: any) => <tr key={x.id}><td>{x.label}</td><td><span className={"badge " + (x.connected ? "ok" : "")}>{x.connected ? "Yes" : "No"}</span></td>
      <td>{money(x.collected_cents)}</td><td>{money(x.withdrawn_cents)}</td><td>{money(x.collected_cents - x.withdrawn_cents)}</td>
      <td>{x.id === "stripe" ? "The form above" : x.id === "paypal" ? "Your PayPal account" : x.id === "dpo" ? "Your DPO Pay merchant account" : "Your NOWPayments account or crypto wallet"}</td></tr>)}</Table>

    <h2>Note a PayPal, DPO or crypto withdrawal</h2>
    <p className="muted">This only keeps your records straight. It does not move any money.</p>
    <Form className="panel form" submit="Save note" onSubmit={async (v, form) => { await api("/admin/wallet/record", v); form.reset(); reload(); }}>
      <label><span>Method</span><select name="provider"><option value="paypal">PayPal</option><option value="dpo">Bank card (DPO Pay)</option><option value="nowpayments">Cryptocurrency</option></select></label>
      <label><span>Amount (US$) *</span><input name="amount" inputMode="decimal" required /></label>
      <label><span>Note (optional)</span><input name="note" maxLength={300} /></label>
    </Form>

    <h2>Withdrawal history</h2>
    {w.history.length ? <Table head={["Date", "Method", "US$", "How", "Status", "Reference or note", ""]}>{w.history.map((h: any) => <tr key={h.id}><td>{date(h.created_at)}</td><td>{METHOD[h.provider]}</td><td>{h.amount_cents / 100}</td><td>{h.method}</td>
      <td>{h.status === "sending" ? "check Stripe" : h.status}</td><td className="ref">{h.reference || h.note}</td>
      <td>{h.method === "recorded by you" && <button className="link danger" onClick={() => confirm("Remove this note?") && act(() => api(`/admin/wallet/remove/${h.id}`, {}), reload)}>Remove</button>}</td></tr>)}</Table> : <Empty>No withdrawals yet.</Empty>}
  </>;
}

function Users() {
  const [q, setQ] = useState(""); const { data, reload } = useLoad("/admin/users?q=" + encodeURIComponent(q));
  const [docs, setDocs] = useState<{ id: string; list: any[] } | null>(null);
  const open = async (id: string) => setDocs({ id, list: await api(`/admin/users/${id}/documents`) });
  const doIt = (id: string, action: string) => act(() => api(`/admin/users/${id}`, { action }), reload);
  return <><input className="search" placeholder="Search name, company or email" onChange={(e) => setQ(e.target.value)} />
    <Table head={["Member", "Type", "Membership", "Actions"]}>{data?.map((u: any) => <tr key={u.id}><td><b>{u.company || u.full_name}</b><small>{u.email} · {u.phone} · {u.country}</small>{u.same_phone > 0 && <span className="badge warn">Phone shared with {u.same_phone} other account(s)</span>}</td>
      <td>{u.account_type}</td><td>{u.suspended ? "SUSPENDED" : u.membership.state}<small>{u.membership.state === "trial" ? "ends " + date(u.trial_ends_at) : u.paid_until ? "until " + date(u.paid_until) : ""}</small></td>
      <td><div className="row tight">
        <button className="btn" onClick={() => doIt(u.id, u.suspended ? "unsuspend" : "suspend")}>{u.suspended ? "Unsuspend" : "Suspend"}</button>
        <button className="btn" onClick={() => doIt(u.id, u.owner_verified ? "unverify_owner" : "verify_owner")}>{u.owner_verified ? "Remove owner badge" : "Verify owner"}</button>
        <button className="btn" onClick={() => doIt(u.id, u.company_verified ? "unverify_company" : "verify_company")}>{u.company_verified ? "Remove company badge" : "Verify company"}</button>
        <button className="btn" onClick={() => confirm("Give one free month?") && doIt(u.id, "grant_month")}>Grant month</button>
        <button className="btn" onClick={() => open(u.id)}>Documents</button></div>
        {docs?.id === u.id && (docs!.list.length ? docs!.list.map((f) => <Decide key={f.id} f={f} reload={() => open(u.id)} />) : <small>No documents uploaded.</small>)}</td></tr>)}</Table></>;
}

function Listings() {
  const [status, setStatus] = useState("pending"); const { data, reload } = useLoad("/admin/listings?status=" + status);
  const doIt = (id: string, action: string) => {
    const reason = ["reject", "remove"].includes(action) ? prompt("Reason (the seller will see this)") : "";
    if (reason !== null) act(() => api(`/admin/listings/${id}`, { action, reason }), reload);
  };
  return <><div className="tabs">{["pending", "approved", "rejected", "removed"].map((s) => <button key={s} className={s === status ? "on" : ""} onClick={() => setStatus(s)}>{s}</button>)}</div>
    {data?.length === 0 && <Empty>Nothing here.</Empty>}
    {data?.map((l: any) => <div key={l.id} className="panel"><h3><Link to={`/listing/${l.id}`}>{l.title}</Link></h3><p className="muted">{l.kind} · {l.country} · {l.seller} ({l.email})</p>
      {l.licence_number && <p>Licence: {l.licence_number} {l.duplicate_licence > 0 && <span className="badge warn">Same number used by another seller</span>} {l.licence_verified && <span className="badge ok">✓ checked</span>}</p>}
      {l.files.filter((f: any) => !["photo", "video"].includes(f.purpose)).map((f: any) => <Decide key={f.id} f={f} reload={reload} />)}
      <div className="row tight"><button className="btn gold" onClick={() => doIt(l.id, "approve")}>Approve</button><button className="btn" onClick={() => doIt(l.id, "reject")}>Reject</button><button className="btn" onClick={() => doIt(l.id, "remove")}>Remove as fraudulent</button>
        <button className="btn" onClick={() => doIt(l.id, l.licence_verified ? "unverify_licence" : "verify_licence")}>{l.licence_verified ? "Unmark licence" : "Mark licence verified"}</button>
        <button className="btn" onClick={() => doIt(l.id, l.featured ? "unfeature" : "feature")}>{l.featured ? "Unfeature" : "Feature"}</button></div></div>)}</>;
}

function Payments() {
  const p = useLoad("/admin/payments"), s = useLoad("/admin/subscriptions");
  const g = useLoad("/admin/gateways");
  return <><h2>Payment gateways</h2><Table head={["Gateway", "Status", "Settings still needed", "Webhook address"]}>{g.data?.map((x: any) => <tr key={x.id}><td>{x.label}</td><td><span className={"badge " + (x.enabled ? "ok" : "")}>{x.enabled ? "On" : "Off"}</span></td><td className="ref">{x.missing.join(", ") || "None"}</td><td className="ref">{x.webhook ?? "Not used"}</td></tr>)}</Table>
    <h2>Payments</h2><Table head={["Date", "Member", "Method", "Reference", "US$", "Status"]}>{p.data?.map((x: any) => <tr key={x.id}><td>{date(x.created_at)}</td><td>{x.email}</td><td>{x.provider}</td><td className="ref">{x.provider_ref}</td><td>{x.amount_cents / 100}</td>
    <td>{x.status}</td></tr>)}</Table>
    <h2>Subscriptions</h2><Table head={["Member", "Provider", "Status", "Paid until"]}>{s.data?.map((x: any) => <tr key={x.id}><td>{x.email}</td><td>{x.provider}</td><td>{x.status}</td><td>{date(x.paid_until)}</td></tr>)}</Table></>;
}

function Reports() {
  const { data, reload } = useLoad("/admin/reports"); const contact = useLoad("/admin/contact");
  const [chat, setChat] = useState<Record<string, any[]>>({});
  return <><h2>Reports and complaints</h2>{data?.length === 0 && <Empty>No reports.</Empty>}{data?.map((r: any) => <div key={r.id} className="panel"><h3>{r.reason} <span className="badge">{r.status}</span></h3>
    <p className="muted">From {r.reporter} about {r.reported}{r.listing_id && <> · <Link to={`/listing/${r.listing_id}`}>{r.listing_title}</Link></>}</p><p className="pre">{r.details}</p>{r.resolution && <p>Outcome: {r.resolution}</p>}
    {r.conversation_id && <button className="btn" onClick={async () => setChat({ ...chat, [r.id]: await api(`/admin/reports/${r.id}/messages`) })}>Read reported conversation (logged)</button>}
    {chat[r.id]?.map((m, i) => <p key={i} className="small"><b>{m.email}:</b> {m.body}</p>)}
    {r.status === "open" && <div className="row tight">{["resolved", "dismissed"].map((s) => <button key={s} className="btn" onClick={() => { const resolution = prompt("Note on what you did"); if (resolution !== null) act(() => api(`/admin/reports/${r.id}`, { status: s, resolution }), reload); }}>{s === "resolved" ? "Resolve" : "Dismiss"}</button>)}</div>}</div>)}
    <h2>Contact messages</h2>{contact.data?.map((m: any) => <div key={m.id} className="panel"><h3>{m.subject}</h3><p className="muted">{m.name} · <a href={`mailto:${m.email}`}>{m.email}</a> · {date(m.created_at)}</p><p className="pre">{m.message}</p>{!m.handled && <button className="btn" onClick={() => act(() => api(`/admin/contact/${m.id}`, {}), contact.reload)}>Mark handled</button>}</div>)}</>;
}

function Content() {
  const { data } = useLoad("/content"); const [key, setKey] = useState("hero_headline"); const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  if (!data) return null;
  const keys: [string, string][] = [["hero_headline", "Home headline"], ["hero_sub", "Home subheadline"], ["announcement", "Announcement bar"], ["about", "About page"], ["help", "Help Centre"], ["terms", "Terms"], ["privacy", "Privacy"], ["contact_details", "Contact details"]];
  return <><label><span>Section</span><select value={key} onChange={(e) => { setKey(e.target.value); setMsg(""); }}>{keys.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <textarea id="content-text" key={key} rows={14} defaultValue={data[key] ?? (DEFAULTS as any)[key] ?? ""} />
    <button className="btn gold" onClick={async () => { await api("/admin/content", { key, value: (document.getElementById("content-text") as HTMLTextAreaElement).value }, "PUT"); data[key] = (document.getElementById("content-text") as HTMLTextAreaElement).value; setMsg("Published."); }}>Publish</button>
    {msg && <Note>{msg}</Note>}<h2>Homepage photograph</h2><p className="muted">Upload a wide mining photograph you have the right to use.</p><Err>{error}</Err>
    <input type="file" accept="image/*" onChange={async (e) => { try { await upload(e.target.files![0], "site"); setMsg("Photograph updated."); } catch (x: any) { setError(x.message); } }} /></>;
}

const TABS = { analytics: Analytics, wallet: Wallet, listings: Listings, users: Users, payments: Payments, reports: Reports, email: Broadcast, news: NewsAdmin, content: Content };
export function Admin({ query, base }: { query: URLSearchParams; base: string }) {
  const tab = (query.get("tab") || "analytics") as keyof typeof TABS; const View = TABS[tab] ?? Analytics;
  return <div className="wrap section"><p className="eyebrow">Administration</p><h1>Control panel</h1>
    <nav className="tabs">{Object.keys(TABS).map((k) => <Link key={k} to={`${base}?tab=${k}`} className={k === tab ? "on" : ""}>{k}</Link>)}</nav><View /></div>;
}
