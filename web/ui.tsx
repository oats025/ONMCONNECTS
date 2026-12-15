import { createContext, useContext, useEffect, useState, type ReactNode, type FormEvent } from "react";
import { COUNTRIES, ACCOUNT_TYPES, CURRENCIES, type Field } from "../shared/config";
import { getLite } from "./display";
import { DIAL_CODES, splitPhone } from "../shared/dialcodes";

export { ACCOUNT_TYPES, COUNTRIES };
export async function api<T = any>(path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  const r = await fetch("/api" + path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Request failed");
  return data;
}
export async function upload(file: File, purpose: string, listingId?: string, expires?: string) {
  const f = new FormData();
  f.set("file", file); f.set("purpose", purpose);
  if (listingId) f.set("listing_id", listingId);
  if (expires) f.set("expires_on", expires);
  const r = await fetch("/api/files", { method: "POST", body: f });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${file.name}: ${data.error || "upload failed"}`);
  return data;
}
export function useLoad<T = any>(path: string | null, deps: unknown[] = []) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [n, bump] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    set((s) => ({ ...s, loading: true }));
    api<T>(path).then((data) => live && set({ data, loading: false })).catch((e) => live && set({ error: e.message, loading: false }));
    return () => { live = false; };
  }, [path, n, ...deps]);
  return { ...state, reload: () => bump((x) => x + 1) };
}

// The single-file preview has no server, so it keeps the address after "#".
const hashed = () => !!(window as any).__PREVIEW__;
export const here = () => hashed() ? new URL(location.hash.slice(1) || "/", "https://preview.local") : new URL(location.href);
export const href = (to: string) => (hashed() ? "#" + to : to);
export function go(to: string) { history.pushState(null, "", href(to)); dispatchEvent(new PopStateEvent("popstate")); window.scrollTo(0, 0); }
export function Link({ to, children, ...rest }: { to: string; children: ReactNode; className?: string; onClick?: () => void; "aria-current"?: "page" }) {
  return <a href={href(to)} {...rest} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); rest.onClick?.(); go(to); }}>{children}</a>;
}

export type Me = { user: any; unread?: number; notifications?: any[] };
export const Session = createContext<{ me: Me; refresh: () => Promise<void> }>({ me: { user: null }, refresh: async () => {} });
export const useSession = () => useContext(Session);

let currency = "USD";
try { const s = localStorage.getItem("currency"); if (s && CURRENCIES[s]) currency = s; } catch {}
export const getCurrency = () => currency;
export function setCurrency(c: string) { currency = c; try { localStorage.setItem("currency", c); } catch {} }
/** Prices are stored in US dollars; the visitor may view them converted (indicative). */
export const money = (v: any, unit?: string) => {
  if (v == null || v === "") return "Price on application";
  const n = Number(v) * CURRENCIES[currency];
  const text = currency === "USD" ? "US$" + Number(v).toLocaleString("en-US")
    : "≈ " + new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: n < 100 ? 2 : 0 }).format(n);
  return text + (unit ? ` / ${unit}` : "");
};
/** Always US dollars (billing, wallet). */
export const usd = (v: any) => "US$" + Number(v).toLocaleString("en-US");
export function CurrencyPicker({ onChange }: { onChange: () => void }) {
  return <select className="cur" aria-label="Display currency" title="Prices are set in US$; other currencies are approximate" value={currency}
    onChange={(e) => { setCurrency(e.target.value); onChange(); }}>{Object.keys(CURRENCIES).map((c) => <option key={c}>{c}</option>)}</select>;
}
/** WhatsApp and copy-link buttons. */
export function Share({ title }: { title: string }) {
  const [done, set] = useState(false);
  const url = typeof location !== "undefined" ? location.href.split("#")[0] + (location.hash || "") : "";
  return <p className="row share">
    <a className="btn" target="_blank" rel="noopener" href={`https://wa.me/?text=${encodeURIComponent(title + " " + url)}`}>Share on WhatsApp</a>
    <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(url); set(true); setTimeout(() => set(false), 2000); } catch {} }}>{done ? "Copied ✓" : "Copy link"}</button>
  </p>;
}
export const date = (v: any) => v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

export const Err = ({ children }: { children?: ReactNode }) => children ? <p className="err" role="alert">{children}</p> : null;
export const Note = ({ children }: { children: ReactNode }) => <p className="note" role="status">{children}</p>;
export const Loading = ({ error }: { error?: string }) => <div className="wrap section">{error ? <Err>{error}</Err> : <p className="muted">Loading…</p>}</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

export function Badges({ x }: { x: any }) {
  return <span className="badges">
    {x.owner_verified && <span className="badge ok">✓ Verified Mine Owner</span>}
    {x.company_verified && <span className="badge ok">✓ Verified Company</span>}
    {x.licence_verified && <span className="badge ok">✓ Licence checked</span>}
    {x.featured && <span className="badge">★ Featured</span>}
  </span>;
}

/** Form wrapper: collects named inputs, shows errors, blocks double submits. */
export function Form({ onSubmit, children, submit, className }: { onSubmit: (v: Record<string, any>, form: HTMLFormElement) => Promise<unknown>; children: ReactNode; submit: string; className?: string }) {
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const handle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget;
    const values: Record<string, any> = Object.fromEntries(new FormData(form).entries());
    setBusy(true); setError("");
    try { await onSubmit(values, form); } catch (x: any) { setError(x.message); }
    setBusy(false);
  };
  return <form onSubmit={handle} className={className ?? "form"}>{children}<Err>{error}</Err><button className="btn gold" disabled={busy}>{busy ? "Please wait…" : submit}</button></form>;
}

export function Input({ f, value }: { f: Pick<Field, "key" | "label" | "type" | "options" | "required">; value?: any }) {
  const common = { name: f.key, defaultValue: value ?? "", required: f.required };
  return <label className={f.type === "textarea" ? "full" : ""}><span>{f.label}{f.required ? " *" : ""}</span>
    {f.type === "textarea" ? <textarea {...common} rows={4} maxLength={5000} />
      : f.type === "select" ? <select {...common}><option value="">Choose…</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
      : <input {...common} type={f.type} step={f.type === "number" ? "any" : undefined} min={f.type === "number" ? 0 : undefined} />}
  </label>;
}

const HUES: Record<string, string> = { Gold: "#d4af37", Diamonds: "#bfe3f5", Copper: "#c87941", Platinum: "#d9d9de", Lithium: "#d8b4e2", Nickel: "#a9b5a0", Cobalt: "#3f66b0", Chrome: "#8f9aa6", Manganese: "#a86b84", "Iron Ore": "#9a4a38", Coal: "#55555c", Tantalum: "#6f7f95", "Rare Earth Minerals": "#5fae98" };
/** Faceted-crystal artwork used when a seller has not uploaded a photograph. */
export function Gem({ category }: { category: string }) {
  const c = HUES[category] ?? "#b9a46a";
  return <svg className="gem" viewBox="0 0 320 200" role="img" aria-label={`${category} illustration`}>
    <rect width="320" height="200" fill="#121214" />
    <g fill={c} stroke="#0a0a0b" strokeWidth="1.5">
      <path d="M160 28 214 78 160 98Z" opacity=".95" /><path d="M160 28 106 78 160 98Z" opacity=".65" />
      <path d="M106 78 160 98 160 178Z" opacity=".45" /><path d="M214 78 160 98 160 178Z" opacity=".75" />
      <path d="M62 118 100 98 118 150 90 180Z" opacity=".35" /><path d="M222 108 262 128 236 180 204 152Z" opacity=".3" />
    </g>
    <path d="M20 181h280" stroke={c} opacity=".35" />
  </svg>;
}

export function Card({ l }: { l: any }) {
  return <Link to={`/listing/${l.id}`} className="card">
    {l.photo && !getLite() ? <img src={`/api/files/${l.photo}`} alt={l.title} loading="lazy" decoding="async" /> : <Gem category={l.category} />}
    <div className="card-body">
      <p className="eyebrow">{l.opportunity_type || l.category} · {l.country}</p>
      <h3>{l.title}</h3>
      <p className="price">{l.kind === "opportunity" ? (l.price == null ? "Terms to be discussed" : "Seeking " + money(l.price)) : l.kind === "logistics" ? (l.price == null ? "Quote on request" : "From " + money(l.price, l.price_unit)) : money(l.price, l.price_unit)}</p>
      <p className="muted">{l.kind === "mineral" ? `${Number(l.quantity).toLocaleString()} ${l.unit} · grade ${l.grade} ${l.grade_unit}` : l.kind === "logistics" ? l.location : l.kind === "equipment" ? `${l.op_status} · ${Number(l.quantity).toLocaleString()} unit(s) · ${l.location}` : `${l.op_status} · ${l.location}`}</p>
      <p className="muted small">{l.seller}</p>
      <Badges x={l} />
    </div>
  </Link>;
}

/** Phone field with a country dialling-code picker; submits one value like "+27 821234567". */
export function PhoneInput({ value }: { value?: string }) {
  const init = splitPhone(value ?? "");
  const [code, setCode] = useState(init.code); const [num, setNum] = useState(init.number); const [touched, setTouched] = useState(!!init.code);
  const [box, setBox] = useState<HTMLLabelElement | null>(null);
  // Picking a country in the same form pre-selects its dialling code until the person chooses one themselves.
  useEffect(() => {
    const sel = box?.closest("form")?.querySelector<HTMLSelectElement>("select[name=country]"); if (!sel) return;
    const pick = () => { if (touched) return; const d = DIAL_CODES.find((x) => x.country === sel.value); if (d) setCode(d.code); };
    sel.addEventListener("change", pick); return () => sel.removeEventListener("change", pick);
  }, [box, touched]);
  const full = code && num.replace(/\D/g, "") ? `+${code} ${num.replace(/\D/g, "").replace(/^0+/, "")}` : num;
  return <label ref={setBox}><span>Phone number *</span>
    <span className="phone">
      <select aria-label="Country dialling code" value={code} onChange={(e) => { setCode(e.target.value); setTouched(true); }} required>
        <option value="">Code</option>
        {DIAL_CODES.map((d) => <option key={d.country} value={d.code}>{d.country} (+{d.code})</option>)}
      </select>
      <input type="tel" inputMode="tel" autoComplete="tel-national" placeholder="Number" value={num} onChange={(e) => setNum(e.target.value)} required />
    </span>
    <input type="hidden" name="phone" value={full} />
  </label>;
}
