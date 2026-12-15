import { useState } from "react";
import { api, useLoad, useSession, Form, Note, Err, Empty, date } from "./ui";

/** Two-step sign-in set-up (authenticator app). */
export function Security() {
  const { me, refresh } = useSession();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null); const [msg, set] = useState("");
  const on = me.user.totp_on;
  return <><h2>Security</h2>
    <p className="muted">Two-step sign-in asks for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) as well as your password. {me.user.role === "admin" ? "Strongly recommended for the administrator account." : ""}</p>
    {msg && <Note>{msg}</Note>}
    {on ? <Form submit="Turn off two-step sign-in" onSubmit={async (v) => { await api("/2fa/disable", v); await refresh(); set("Two-step sign-in is off."); }}>
        <p className="ok">✓ Two-step sign-in is on.</p>
        <label><span>Password</span><input name="password" type="password" required /></label>
        <label><span>Current 6-digit code</span><input name="code" inputMode="numeric" maxLength={6} required /></label>
      </Form>
      : setup ? <Form submit="Confirm and turn on" onSubmit={async (v) => { await api("/2fa/enable", v); setSetup(null); await refresh(); set("Two-step sign-in is on."); }}>
        <p>1. In your authenticator app choose <b>Enter a setup key</b> and type this key (account name: ONMCONNECT):</p>
        <p><code className="key">{setup.secret.match(/.{1,4}/g)!.join(" ")}</code></p>
        <p>2. Enter the 6-digit code the app shows:</p>
        <label><span>Code</span><input name="code" inputMode="numeric" maxLength={6} required autoComplete="one-time-code" /></label>
      </Form>
      : <button className="btn gold" onClick={async () => setSetup(await api("/2fa/start", {}))}>Set up two-step sign-in</button>}
  </>;
}

const stars = (n: number) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));
/** Ratings shown on a member's page; reviews can only be written after a real conversation. */
export function Reviews({ id }: { id: string }) {
  const { me } = useSession();
  const { data, reload } = useLoad(`/reviews/${id}`, [me.user?.id]);
  const [err, setErr] = useState("");
  if (!data) return null;
  return <section><h2>Reviews {data.count > 0 && <small className="gold">{stars(data.average)} {data.average} ({data.count})</small>}</h2>
    {data.reviews.length ? <ul className="docs">{data.reviews.map((r: any) => <li key={r.id}><span><b className="gold">{stars(r.rating)}</b> {r.body}<small>{r.reviewer_name} · {date(r.created_at)}</small></span>
      {me.user?.role === "admin" && <button className="btn" onClick={async () => { await api(`/admin/reviews/${r.id}`, {}); reload(); }}>Hide</button>}</li>)}</ul>
      : <Empty>No reviews yet. Reviews come only from members who have spoken with this member.</Empty>}
    {data.can_review && <Form submit="Post review" onSubmit={async (v) => { setErr(""); try { await api(`/reviews/${id}`, v); reload(); } catch (e: any) { setErr(e.message); } }}>
      <label><span>Rating</span><select name="rating" defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n > 1 ? "s" : ""}</option>)}</select></label>
      <label className="full"><span>Your experience (honest, factual, no personal details)</span><textarea name="body" rows={3} required maxLength={1000} /></label>
      <Err>{err}</Err></Form>}
  </section>;
}

export function Broadcast() {
  const [msg, set] = useState("");
  return <><h2>Email all members</h2><p className="muted">Sent to every verified member who has not switched emails off. Maximum 3 a day. Keep it useful: new minerals, news, offers.</p>
    {msg && <Note>{msg}</Note>}
    <Form submit="Send to all members" onSubmit={async (v) => { if (!confirm("Send this to ALL members?")) return; const r = await api("/admin/broadcast", v); set(`Sent to ${r.sent} members.`); }}>
      <label className="full"><span>Subject</span><input name="subject" required maxLength={150} /></label>
      <label className="full"><span>Message</span><textarea name="body" rows={6} required maxLength={5000} /></label>
    </Form></>;
}

export function FeatureButton({ id }: { id: string }) {
  const [done, set] = useState(false);
  return <button className="btn" disabled={done} onClick={async () => { await api(`/listings/${id}/feature-request`, {}); set(true); }}>{done ? "Requested ✓" : "★ Feature"}</button>;
}

import { BUNDLES, PRICE_USD } from "../shared/config";
/** Membership bundles: pay for more months at once and save. */
export function BundlePicker({ value, onChange }: { value?: number; onChange?: (months: number) => void }) {
  return <div className="bundles" role={onChange ? "radiogroup" : undefined}>{BUNDLES.map((b) => {
    const save = Math.round((1 - b.usd / (b.months * PRICE_USD)) * 100), on = value === b.months;
    const inner = <><b>{b.months === 1 ? "1 month" : `${b.months} months`}</b><span className="price">US${b.usd}</span>
      <small>{save > 0 ? `Save ${save}% (US$${(b.usd / b.months).toFixed(2)} a month)` : "Renews automatically where available"}</small></>;
    return onChange ? <button key={b.months} type="button" role="radio" aria-checked={on} className={"bundle" + (on ? " on" : "")} onClick={() => onChange(b.months)}>{inner}</button>
      : <div key={b.months} className="bundle">{inner}</div>;
  })}</div>;
}
