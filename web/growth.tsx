import { useState } from "react";
import { api, useLoad, useSession, here, Link, Form, Err, Note, Empty, date } from "./ui";
import { ACCOUNT_TYPES, slug, LANDING_MINERALS, LANDING_COUNTRIES } from "../shared/config";
import { GUIDES, FAQ } from "../shared/guides";

/** Links to the search-friendly pages, shown only for minerals and countries that have listings. */
export function Explore() {
  const { data } = useLoad("/explore");
  if (!data || (!data.minerals.length && !data.mines.length)) return null;
  const ok = (list: any[], allowed: string[]) => list.filter((x) => allowed.includes(x.name));
  const minerals = ok(data.minerals, LANDING_MINERALS), mines = ok(data.mines, LANDING_COUNTRIES);
  return <section className="wrap section explore">
    {minerals.length > 0 && <div><h2>Browse minerals</h2><p className="chips">{minerals.map((x) => <Link key={x.name} to={`/minerals/${slug(x.name)}`}>{x.name} <small>{x.n}</small></Link>)}</p></div>}
    {mines.length > 0 && <div><h2>Mines for sale by country</h2><p className="chips">{mines.map((x) => <Link key={x.name} to={`/mines-for-sale/${slug(x.name)}`}>{x.name} <small>{x.n}</small></Link>)}</p></div>}
  </section>;
}

export function Faq() {
  return <section className="wrap section narrow"><h2>Frequently asked questions</h2>
    {FAQ.map((f) => <details key={f.q} className="faq"><summary>{f.q}</summary><p>{f.a}</p></details>)}</section>;
}

export function HowItWorks() {
  const steps: [string, string][] = [["Join free", "Create an account and confirm your email. Your 7-day trial starts, with no card needed."], ["Publish or search", "List minerals, a mine or a project, or filter the marketplace by mineral, country, price and grade."], ["Connect privately", "Message mine owners, suppliers and investors, share documents, and do your own checks before any deal."]];
  return <section className="wrap section"><h2>How it works</h2>
    <ol className="steps">{steps.map(([t, d], i) => <li key={t}><span>{i + 1}</span><h3>{t}</h3><p>{d}</p></li>)}</ol></section>;
}

const WHO: Record<string, string> = {
  mine_owner: "Show your mine to buyers and investors who are looking right now.", mineral_supplier: "Reach buyers with listings that show quantity, grade and documents.",
  mining_company: "Present your company and projects, with verified documents behind them.", investor: "Find mines and projects that match your appetite and talk to the owners.",
  equipment_provider: "Sell machinery and offer haulage, freight or customs services to mines and traders.",
  mineral_buyer: "Compare supply by mineral, country and grade, then contact sellers directly.",
};
export function WhoFor() {
  return <section className="wrap section"><h2>Built for the whole mining chain</h2>
    <div className="grid who">{Object.entries(ACCOUNT_TYPES).map(([k, label]) => <Link key={k} to={`/register?type=${k}`} className="tile"><h3>{label}</h3><p className="muted">{WHO[k]}</p></Link>)}</div></section>;
}

export function Trust() {
  const items: [string, string][] = [["Documents checked", "Our team reviews registration and licence documents and shows a badge with the date of review."], ["We never hold your money", "ONMCONNECT introduces members. Deals and payments stay between you and the other party."], ["Report anything", "Every listing and conversation has a report button, and our team reviews each report."]];
  return <section className="wrap section"><h2>Trust and safety</h2><div className="grid who">{items.map(([t, d]) => <div className="tile" key={t}><h3>{t}</h3><p className="muted">{d}</p></div>)}</div>
    <p><Link to="/guides/how-to-avoid-mineral-trading-scams">Read how to avoid mineral trading scams →</Link></p></section>;
}

export function GuideTeasers() {
  return <section className="wrap section"><div className="row between"><h2>Mining guides</h2><Link to="/guides">All guides →</Link></div>
    <div className="grid">{GUIDES.slice(0, 3).map((g) => <Link key={g.slug} to={`/guides/${g.slug}`} className="tile"><h3>{g.title}</h3><p className="muted">{g.desc}</p></Link>)}</div></section>;
}

export function GuidesIndex() {
  return <><header className="page-head"><div className="wrap"><p className="eyebrow">ONMCONNECT</p><h1>Mining guides</h1><p>Plain-language help for buying, selling and investing safely.</p></div></header>
    <div className="wrap section"><div className="grid">{GUIDES.map((g) => <Link key={g.slug} to={`/guides/${g.slug}`} className="tile"><h3>{g.title}</h3><p className="muted">{g.desc}</p></Link>)}</div></div></>;
}
export function GuidePage({ id }: { id: string }) {
  const g = GUIDES.find((x) => x.slug === id);
  if (!g) return <div className="wrap section"><h1>Guide not found</h1><Link to="/guides">All guides</Link></div>;
  return <><header className="page-head"><div className="wrap"><p className="eyebrow"><Link to="/guides">Guides</Link></p><h1>{g.title}</h1></div></header>
    <article className="wrap section prose">{g.body.split(/\n{2,}/).map((p, i) => p.startsWith("## ") ? <h2 key={i}>{p.slice(3)}</h2> : <p key={i}>{p}</p>)}
      <p className="muted small">General information only. It is not legal, financial or investment advice.</p>
      <div className="panel"><b>Ready to start?</b> <Link className="btn gold" to="/register">Join ONMCONNECT free</Link></div></article></>;
}

export function Unsubscribe() {
  const [done, set] = useState(false);
  return <div className="wrap section auth"><h1>Stop alert emails</h1>
    {done ? <Note>Done. You will not get any more alert emails. You can turn them back on in your dashboard.</Note>
      : <Form submit="Stop alert emails" onSubmit={async () => { await api("/alerts/unsubscribe", { token: new URLSearchParams(here().search).get("token") }); set(true); }}><p>Stop all saved-search emails from ONMCONNECT?</p></Form>}</div>;
}

export function Invite() {
  const { data, error } = useLoad("/referrals");
  const [copied, setCopied] = useState(false);
  if (!data) return <Err>{error}</Err>;
  return <><h2>Invite members, earn free months</h2>
    <p>When someone you invite subscribes, you get <b>{data.reward_days} free days</b> added to your membership. Up to {data.max} rewards.</p>
    <div className="panel"><label><span>Your invite link</span><input readOnly value={data.link} onFocus={(e) => e.currentTarget.select()} /></label>
      <button className="btn gold" onClick={async () => { await navigator.clipboard?.writeText(data.link).catch(() => {}); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button></div>
    <div className="grid tiles"><div className="tile"><h3>{data.invited}</h3><p className="muted">Members joined with your link</p></div>
      <div className="tile"><h3>{data.rewarded}</h3><p className="muted">Subscribed so far</p></div><div className="tile"><h3>{data.days_earned}</h3><p className="muted">Free days earned</p></div></div>
    <p className="muted small">Rewards are given once per invited member, after their first full payment. Self-invites and duplicate accounts do not count.</p></>;
}

export function Alerts() {
  const { data, error, reload } = useLoad("/searches");
  if (!data) return <Err>{error}</Err>;
  return <><h2>Email alerts</h2>
    <p className="muted">We email you once a day when new listings match a saved search. Save a search with the “Email me new matches” button on any marketplace page.</p>
    <label className="check"><input type="checkbox" checked={!data.alerts_off} onChange={async (e) => { await api("/alerts/toggle", { on: e.target.checked }); reload(); }} /> <span>Send me alert emails</span></label>
    {data.items.length ? <ul className="docs">{data.items.map((s: any) => <li key={s.id}><span>{s.label}</span><small>{date(s.created_at)}</small>
      <button className="link danger" onClick={async () => { await api(`/searches/remove/${s.id}`, {}); reload(); }}>Remove</button></li>)}</ul>
      : <Empty>No saved searches yet. <Link to="/minerals">Browse minerals</Link>, choose some filters and save the search.</Empty>}</>;
}

export function SaveSearch({ kind, query }: { kind: string; query: URLSearchParams }) {
  const { me } = useSession();
  const [state, set] = useState<"idle" | "saved">("idle"); const [error, setError] = useState("");
  const params = Object.fromEntries([...query.entries()].filter(([k, v]) => v && !["page", "sort"].includes(k)));
  if (!me.user) return <p className="muted small"><Link to="/register">Join free</Link> to get emails when new listings match your search.</p>;
  return <p>{state === "saved" ? <Note>Saved. We will email you about new matches. <Link to="/dashboard?tab=alerts">Manage alerts</Link></Note>
    : <button className="btn" onClick={async () => { setError(""); try { await api("/searches", { kind, params }); set("saved"); } catch (e: any) { setError(e.message); } }}>🔔 Email me new matches</button>}<Err>{error}</Err></p>;
}
