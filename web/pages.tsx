import { useState } from "react";
import { api, upload, useLoad, useSession, go, here, href, Link, Card, Form, Input, PhoneInput, Note, Badges, Err, COUNTRIES, ACCOUNT_TYPES } from "./ui";
import { PRICE_USD, TRIAL_DAYS } from "../shared/config";
import { DEFAULTS } from "./copy";
import { BundlePicker } from "./extras";
import { Explore, Faq, HowItWorks, WhoFor, Trust, GuideTeasers } from "./growth";

export function Membership() {
  const { me } = useSession();
  const { data: ways } = useLoad("/billing/providers");
  return <section className="member-band"><div className="wrap">
    <p className="eyebrow">Membership</p>
    <h2>ONE MEMBERSHIP. GLOBAL MINING OPPORTUNITIES.</h2>
    <p className="trial-days">{TRIAL_DAYS} DAYS FREE TRIAL</p>
    <p className="then">Then ${PRICE_USD} USD per month.</p>
    <ul><li>List minerals, mines, investment opportunities, mining equipment and logistics services</li><li>Message mine owners and investors privately</li><li>See contact details, assay certificates and reports</li><li>No card needed for the trial. Cancel any time.</li></ul>
    <h3 className="ways-title">Save with a bundle</h3><BundlePicker />
    <Link className="btn gold" to={me.user ? "/dashboard?tab=membership" : "/register"}>{me.user ? "Manage membership" : "Join ONMCONNECT"}</Link>
    {ways?.length > 0 && <><h3 className="ways-title">Ways to pay</h3>
      <div className="ways">{ways.map((p: any) => <div key={p.id}><b>{p.label}</b><span>{p.methods}</span></div>)}</div></>}
  </div></section>;
}

export function Home() {
  const { data } = useLoad("/home");
  const { data: c } = useLoad("/content");
  const Row = ({ title, items, to, empty }: { title: string; items: any[]; to: string; empty: string }) => <section className="wrap section">
    <div className="row between"><h2>{title}</h2><Link to={to}>View all →</Link></div>
    {items?.length ? <div className="grid">{items.map((l) => <Card key={l.id} l={l} />)}</div> : <div className="empty">{empty} <Link to="/register">Be the first to list.</Link></div>}
  </section>;
  return <>
    <section className="hero" style={c?.hero_image ? { backgroundImage: `linear-gradient(90deg,rgba(10,10,11,.93),rgba(10,10,11,.45)),url(/api/files/${c.hero_image})` } : undefined}>
      <div className="wrap">
        <p className="eyebrow">Starting in Africa. Built for the world.</p>
        <h1>{c?.hero_headline || "THE WORLD OF MINING, CONNECTED."}</h1>
        <p className="lead">{c?.hero_sub || "Connecting mine owners, mineral suppliers, investors and buyers through one global marketplace."}</p>
        <div className="row"><Link className="btn gold" to="/minerals">Explore Minerals</Link><Link className="btn" to="/mines">Discover Mines for Sale</Link>
          <Link className="btn" to="/investments">Find Investment Opportunities</Link><Link className="btn line" to="/register">Join ONMCONNECT</Link></div>
      </div>
    </section>
    <HowItWorks />
    <Row title="Featured mineral listings" items={data?.mineral} to="/minerals" empty="No mineral listings yet." />
    <Row title="Recently listed mines" items={data?.mine} to="/mines" empty="No mines listed yet." />
    <Explore />
    <Row title="Mining equipment and machinery" items={data?.equipment} to="/equipment" empty="No equipment listed yet." />
    <Row title="Logistics and transport services" items={data?.logistics} to="/logistics" empty="No logistics services listed yet." />
    <Row title="Investment opportunities" items={data?.opportunity} to="/investments" empty="No opportunities published yet." />
    <WhoFor />
    <Trust />
    <Membership />
    <section className="wrap section"><h2>Verified mining companies</h2>
      {data?.companies.length ? <div className="companies">{data.companies.map((x: any) => <Link key={x.id} to={`/owners/${x.id}`}>
        {x.logo_file ? <img className="logo" src={`/api/files/${x.logo_file}`} alt="" /> : <span className="logo">{x.name[0]}</span>}<b>{x.name}</b><small>{x.country}</small></Link>)}</div>
        : <div className="empty">Companies appear here once ONMCONNECT has checked their business documents.</div>}
    </section>
    <GuideTeasers />
    <Faq />
    <section className="cta"><div className="wrap"><h2>Start your 7-day free trial</h2><p>No card needed. Publish a listing or find your next deal today.</p><Link className="btn gold" to="/register">Join ONMCONNECT free</Link></div></section>
  </>;
}

export function Prose({ name, title }: { name: "about" | "help" | "terms" | "privacy"; title: string }) {
  const { data } = useLoad("/content");
  const body: string = data?.[name] || DEFAULTS[name];
  return <><header className="page-head"><div className="wrap"><p className="eyebrow">ONMCONNECT</p><h1>{title}</h1></div></header>
    <article className="wrap section prose">{body.replace(/\r/g, "").replace(/^(## .*)$/gm, "\n$1\n").trim().split(/\n{2,}/).map((p, i) => p.startsWith("## ") ? <h2 key={i}>{p.slice(3)}</h2> : <p key={i} className="pre">{p}</p>)}</article></>;
}

export function ContactPage() {
  const [sent, set] = useState(false);
  const { data } = useLoad("/content");
  return <div className="wrap section narrow"><h1>Contact Us</h1><p className="pre muted">{data?.contact_details || "Send us a message and we will reply by email."}</p>
    {sent ? <Note>Thank you. Your message has been received.</Note> : <Form submit="Send message" onSubmit={async (v) => { await api("/contact", v); set(true); }}>
      <Input f={{ key: "name", label: "Your name", type: "text", required: true }} />
      <label><span>Email *</span><input name="email" type="email" required /></label>
      <Input f={{ key: "subject", label: "Subject", type: "text", required: true }} />
      <Input f={{ key: "message", label: "Message", type: "textarea", required: true }} />
    </Form>}</div>;
}

export function Login() {
  const { refresh } = useSession(); const [needCode, setNeed] = useState(false);
  return <div className="wrap section auth"><h1>Sign in</h1>
    <Form submit="Sign in" onSubmit={async (v) => { const r = await api("/login", v); if (r.need_code) { setNeed(true); return; } await refresh(); go("/dashboard"); }}>
      <label><span>Email</span><input name="email" type="email" autoComplete="email" required /></label>
      <label><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
      {needCode && <label><span>6-digit code from your authenticator app</span><input name="code" inputMode="numeric" maxLength={6} autoComplete="one-time-code" autoFocus required /></label>}
    </Form>
    <p><Link to="/forgot">Forgot your password?</Link> · <Link to="/register">Create an account</Link></p></div>;
}

export function Register() {
  const { refresh } = useSession();
  const q = new URLSearchParams(here().search), invited = q.get("ref") ?? "";
  return <div className="wrap section auth wide"><h1>Join ONMCONNECT</h1>{invited && <Note>You were invited by a member. Welcome.</Note>}<p className="muted">{TRIAL_DAYS} days free, then US${PRICE_USD} per month. No payment details needed today.</p>
    <Form className="form two" submit="Create account" onSubmit={async (v, form) => {
      const el = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
      const { logo, photo, documents, ...fields } = v;
      await api("/register", { ...fields, accept_terms: !!v.accept_terms, ref: invited });
      // Files go up after the account exists; a failed upload can be retried from the dashboard.
      const files: [FileList | null, string][] = [[el("logo").files, "logo"], [el("photo").files, "avatar"], [el("documents").files, "verification"]];
      for (const [list, purpose] of files) for (const f of Array.from(list ?? [])) await upload(f, purpose).catch((e) => alert(e.message));
      await refresh(); go("/dashboard");
    }}>
      <label><span>Account type *</span><select name="account_type" required defaultValue={q.get("type") ?? ""}><option value="">Choose…</option>{Object.entries(ACCOUNT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <Input f={{ key: "full_name", label: "Full name", type: "text", required: true }} />
      <Input f={{ key: "company", label: "Company name (required for suppliers and mining companies)", type: "text" }} />
      <label><span>Email address *</span><input name="email" type="email" autoComplete="email" required /></label>
      <PhoneInput />
      <Input f={{ key: "country", label: "Country", type: "select", options: COUNTRIES, required: true }} />
      <label><span>Password (10+ characters) *</span><input name="password" type="password" minLength={10} autoComplete="new-password" required /></label>
      <label><span>Company website (optional)</span><input name="website" type="url" placeholder="https://" /></label>
      <label><span>Company logo</span><input name="logo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
      <label><span>Profile photograph</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
      <label className="full"><span>Business verification documents (registration certificate, licence, ID)</span><input name="documents" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.docx" /></label>
      <label className="check full"><input type="checkbox" name="accept_terms" required /> <span>I accept the <a href={href("/terms")} target="_blank">Terms</a> and <a href={href("/privacy")} target="_blank">Privacy Policy</a></span></label>
    </Form></div>;
}

export function Verify() {
  const { refresh } = useSession();
  const [done, set] = useState(false);
  return <div className="wrap section auth"><h1>Verify your email</h1>
    {done ? <><Note>Email verified. Your free trial has started.</Note><Link className="btn gold" to="/dashboard">Go to dashboard</Link></>
      : <Form submit="Confirm my email" onSubmit={async () => { await api("/verify", { token: new URLSearchParams(here().search).get("token") }); await refresh(); set(true); }}><p>Confirm to start your free trial.</p></Form>}</div>;
}

export function Forgot() {
  const [sent, set] = useState(false);
  return <div className="wrap section auth"><h1>Reset your password</h1>
    {sent ? <Note>If an account exists for that address, a reset link is on its way.</Note>
      : <Form submit="Send reset link" onSubmit={async (v) => { await api("/forgot", v); set(true); }}><label><span>Email</span><input name="email" type="email" required /></label></Form>}</div>;
}
export function Reset() {
  const [done, set] = useState(false);
  return <div className="wrap section auth"><h1>Choose a new password</h1>
    {done ? <><Note>Password updated.</Note><Link className="btn gold" to="/login">Sign in</Link></>
      : <Form submit="Save password" onSubmit={async (v) => { await api("/reset", { ...v, token: new URLSearchParams(here().search).get("token") }); set(true); }}>
        <label><span>New password (10+ characters)</span><input name="password" type="password" minLength={10} required /></label></Form>}</div>;
}
