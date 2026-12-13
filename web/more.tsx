import { useState } from "react";
import { api, useLoad, useSession, go, here, Link, Form, Input, Err, Note, Loading, Empty, date, COUNTRIES } from "./ui";
import { MINERALS, EQUIPMENT_CATEGORIES, LOGISTICS_SERVICES, SELLER_TYPES } from "../shared/config";
import { t } from "./i18n";

const TYPES: Record<string, { label: string; cats: string[] }> = {
  mineral: { label: "Minerals", cats: MINERALS }, equipment: { label: "Equipment and machinery", cats: EQUIPMENT_CATEGORIES }, logistics: { label: "Logistics and transport", cats: LOGISTICS_SERVICES },
};

/* ---------- Requests for quotes ---------- */
export function Requests() {
  const { me } = useSession();
  const [qs, setQs] = useState(""); const [mine, setMine] = useState(false);
  const { data, error } = useLoad(`/rfqs?${qs}${mine ? "&mine=1" : ""}`, [me.user?.id]);
  return <>
    <header className="page-head"><div className="wrap"><p className="eyebrow">ONMCONNECT</p><h1>{t("Requests for Quotes")}</h1>
      <p>Buyers say what they need. Sellers, equipment dealers and transporters respond with an offer.</p>
      <p><Link className="btn gold" to="/requests/new">Post a request</Link></p></div></header>
    <div className="wrap section">
      <form className="filters inline" onSubmit={(e) => { e.preventDefault(); setQs(new URLSearchParams([...new FormData(e.currentTarget).entries()].filter(([, v]) => v) as [string, string][]).toString()); }}>
        <label><span>Search</span><input name="q" /></label>
        <label><span>Type</span><select name="type"><option value="">All</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <label><span>Delivery country</span><select name="country"><option value="">All</option>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <button className="btn gold">Search</button>
        {me.user && <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My requests</label>}
      </form>
      <Err>{error}</Err>
      {data && (data.length ? <div className="grid">{data.map((r: any) => <Link key={r.id} to={`/requests/${r.id}`} className="card"><div className="card-body">
        <p className="eyebrow">{TYPES[r.type].label} · {r.country}</p><h3>{r.title}</h3>
        <p className="muted">{r.category}{r.quantity ? ` · ${r.quantity}` : ""}</p>
        <p className="muted small">{r.requester} · {date(r.created_at)} · {r.replies} response{r.replies === 1 ? "" : "s"}{r.status !== "open" ? ` · ${r.status}` : ""}</p>
      </div></Link>)}</div> : <Empty>No open requests match. <Link to="/requests/new">Post the first one.</Link></Empty>)}
    </div></>;
}

export function NewRequest() {
  const { me } = useSession();
  const [type, setType] = useState("mineral"); const [err, setErr] = useState("");
  if (!me.user) return <div className="wrap section auth"><h1>Post a request</h1><p>Sign in or join free to post what you need.</p><Link className="btn gold" to="/register">Join free</Link> <Link className="btn" to="/login">Sign in</Link></div>;
  return <div className="wrap section auth"><h1>Post a request for quotes</h1>
    <p className="muted">Open for 30 days. Do not include phone numbers or emails: sellers answer through private messages. Never pay anyone in advance before checking them.</p>
    <Form submit="Publish request" onSubmit={async (v) => { setErr(""); try { const r = await api("/rfqs", v); go(`/requests/${r.id}`); } catch (e: any) { setErr(e.message); } }}>
      <label><span>What do you need?</span><select name="type" value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
      <label><span>Category</span><select name="category" key={type} required>{TYPES[type].cats.map((c) => <option key={c}>{c}</option>)}</select></label>
      <Input f={{ key: "title", label: "Title (e.g. 500 tonnes of chrome ore, delivered to Durban)", type: "text", required: true }} />
      <Input f={{ key: "quantity", label: "Quantity or size", type: "text" }} />
      <label><span>Delivery country</span><select name="country" required>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <Input f={{ key: "budget", label: "Budget (optional, shown to members only)", type: "text" }} />
      <Input f={{ key: "details", label: "Details: specification, grade, timing, payment terms (members only)", type: "textarea", required: true }} />
      <Err>{err}</Err>
    </Form></div>;
}

export function RequestPage({ id }: { id: string }) {
  const { me } = useSession();
  const { data: r, error, reload } = useLoad(`/rfqs/${id}`, [me.user?.id]);
  const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  if (!r) return <Loading error={error} />;
  const member = !!me.user?.membership.active;
  const seller = me.user && (SELLER_TYPES.includes(me.user.account_type) || me.user.role === "admin");
  return <div className="wrap section"><p className="eyebrow"><Link to="/requests">Requests for quotes</Link> · {TYPES[r.type].label} · {r.country}</p>
    <h1>{r.title}</h1>
    {r.status !== "open" && <Note>This request is {r.status}.</Note>}
    <dl><div><dt>Category</dt><dd>{r.category}</dd></div><div><dt>Quantity</dt><dd>{r.quantity || "—"}</dd></div><div><dt>Delivery country</dt><dd>{r.country}</dd></div>
      <div><dt>Budget</dt><dd>{r.budget ?? (r.is_owner ? "—" : "🔒 Members only")}</dd></div><div><dt>Posted by</dt><dd>{r.requester}{r.company_verified ? " ✓" : ""}</dd></div>
      <div><dt>Closes</dt><dd>{date(r.expires_at)}</dd></div><div><dt>Responses</dt><dd>{r.replies}</dd></div></dl>
    <h2>Details</h2>{r.details ? <p className="pre">{r.details}</p> : <p className="muted">🔒 Visible to active members. <Link to={me.user ? "/dashboard?tab=membership" : "/register"}>{me.user ? "Activate membership" : "Join free"}</Link></p>}
    {r.is_owner ? (r.status === "open" && <><p className="muted">Replies arrive in your <Link to="/messages">messages</Link>.</p><button className="btn" onClick={async () => { await api(`/rfqs/${id}/close`, {}); reload(); }}>Close this request</button></>)
      : r.status !== "open" ? null : !me.user ? <Link className="btn gold" to="/login">Sign in to respond</Link>
      : !member ? <Link className="btn gold" to="/dashboard?tab=membership">Activate membership to respond</Link>
      : !seller ? <p className="muted">Only sellers, equipment dealers and logistics providers can respond.</p>
      : open || r.replied ? <Form submit="Send offer" onSubmit={async (v) => { setErr(""); try { const x = await api(`/rfqs/${id}/respond`, {}); const c = await api("/conversations", { user_id: x.user_id, body: v.body }); go("/messages?c=" + c.id); } catch (e: any) { setErr(e.message); } }}>
          <label className="full"><span>Your offer (what you can supply, price, timing)</span><textarea name="body" rows={5} required defaultValue={`Hello, I can help with your request "${r.title}". `} /></label><Err>{err}</Err></Form>
      : <button className="btn gold" onClick={() => setOpen(true)}>Respond with an offer</button>}
    {me.user?.role === "admin" && <p><button className="link danger" onClick={async () => { await api(`/admin/rfqs/${id}/remove`, {}); go("/requests"); }}>Remove request (admin)</button></p>}
  </div>;
}

/* ---------- News ---------- */
export function NewsIndex() {
  const { data, error } = useLoad("/news");
  return <><header className="page-head"><div className="wrap"><p className="eyebrow">ONMCONNECT</p><h1>{t("News")}</h1><p>Updates for mine owners, buyers, investors and providers.</p></div></header>
    <div className="wrap section"><Err>{error}</Err>{data && (data.length ? <div className="grid">{data.map((n: any) => <Link key={n.slug} to={`/news/${n.slug}`} className="card"><div className="card-body">
      <p className="eyebrow">{date(n.published_at)}</p><h3>{n.title}</h3><p className="muted">{n.summary}</p></div></Link>)}</div> : <Empty>No articles yet. Check back soon.</Empty>)}</div></>;
}
export function NewsPage({ slug }: { slug: string }) {
  const { data: n, error } = useLoad(`/news/${slug}`);
  if (!n) return <Loading error={error} />;
  return <><header className="page-head"><div className="wrap"><p className="eyebrow"><Link to="/news">News</Link> · {date(n.published_at)}</p><h1>{n.title}</h1></div></header>
    <article className="wrap section prose">{n.body.split(/\n{2,}/).map((p: string, i: number) => p.startsWith("## ") ? <h2 key={i}>{p.slice(3)}</h2> : <p key={i}>{p}</p>)}
      <p className="muted small">General information only. It is not legal, financial or investment advice.</p></article></>;
}
export function NewsAdmin() {
  const { data, reload, error } = useLoad("/admin/news");
  const [edit, setEdit] = useState<any>(null); const [err, setErr] = useState("");
  return <><h2>News</h2><p className="muted">Write short, useful articles. Start a line with ## for a heading. Published articles appear on /news and in the sitemap.</p>
    <Err>{error}</Err>
    {edit ? <Form submit="Save article" onSubmit={async (v) => { setErr(""); try { await api("/admin/news", { ...v, id: edit.id, published: v.published === "on" || v.published === true }); setEdit(null); reload(); } catch (e: any) { setErr(e.message); } }}>
      <label className="full"><span>Title</span><input name="title" defaultValue={edit.title} required /></label>
      <label className="full"><span>Summary (one or two sentences)</span><input name="summary" defaultValue={edit.summary} required maxLength={300} /></label>
      <label className="full"><span>Article</span><textarea name="body" rows={14} defaultValue={edit.body} required /></label>
      <label className="check"><input type="checkbox" name="published" defaultChecked={edit.published} /> Published</label><Err>{err}</Err>
      <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></Form>
    : <><button className="btn gold" onClick={() => setEdit({})}>Write an article</button>
      <ul className="docs">{(data ?? []).map((n: any) => <li key={n.id}><span>{n.title}<small>{n.published ? "Published " + date(n.published_at) : "Draft"}</small></span>
        <button className="btn" onClick={() => setEdit(n)}>Edit</button>
        <button className="btn" onClick={async () => { if (confirm("Delete this article?")) { await api(`/admin/news/${n.id}/delete`, {}); reload(); } }}>Delete</button></li>)}</ul></>}
  </>;
}
