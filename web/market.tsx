import { useEffect, useState } from "react";
import { getLite } from "./display";
import { Reviews } from "./extras";
import { api, upload, useLoad, useSession, go, here, href, Link, Card, Gem, Badges, Form, Input, Err, Note, Loading, Empty, money, Share, date, COUNTRIES, ACCOUNT_TYPES } from "./ui";
import { SaveSearch, Explore } from "./growth";
import { type Landing } from "../shared/config";
import { FIELDS, KINDS, EQUIPMENT_PACK, CATEGORIES, EQUIPMENT_CONDITION, MINERALS, OP_STATUS, OPPORTUNITY_TYPES, DOC_PURPOSES, type Kind } from "../shared/config";

const INTRO: Record<Kind, string> = {
  mineral: "Produce listed directly by mine owners and mineral suppliers.",
  mine: "Mining operations available for acquisition or investment.",
  opportunity: "Projects, partnerships and expansions looking for capital.",
  equipment: "Machinery, vehicles, spare parts and plant for mines, from verified sellers.",
  logistics: "Haulage, freight, customs clearance, warehousing and inspection services for minerals and equipment.",
};

const Select = ({ name, label, options, value }: { name: string; label: string; options: string[]; value: string }) =>
  <label><span>{label}</span><select name={name} defaultValue={value}><option value="">All</option>{options.map((o) => <option key={o}>{o}</option>)}</select></label>;

export function Browse({ kind, place }: { kind: Kind; place?: Landing }) {
  // A search-friendly page starts with its mineral and country already chosen.
  const start = () => { const p = new URLSearchParams(here().search); if (place?.category && !p.has("category")) p.set("category", place.category); if (place?.country && !p.has("country")) p.set("country", place.country); return p; };
  const [query, setQuery] = useState(start);
  useEffect(() => setQuery(start()), [kind, place?.title]);
  const q = (k: string) => query.get(k) ?? "";
  const params = new URLSearchParams(query); params.set("kind", kind);
  const { data, error } = useLoad("/listings?" + params);
  const apply = (next: URLSearchParams) => { history.replaceState(null, "", href(here().pathname + "?" + next)); setQuery(next); };
  return <>
    <header className="page-head"><div className="wrap"><p className="eyebrow">ONMCONNECT</p><h1>{place?.h1 ?? KINDS[kind].plural}</h1><p>{place?.intro ?? INTRO[kind]}</p>
      {kind === "equipment" && !place && <p><Link className="btn gold" to="/register?type=equipment_provider">Sell equipment: {EQUIPMENT_PACK.listings} listings for US${EQUIPMENT_PACK.usd}</Link></p>}</div></header>
    <div className="wrap section browse">
      <form key={kind + (place?.title ?? "")} className="filters" onSubmit={(e) => {
        e.preventDefault();
        apply(new URLSearchParams([...new FormData(e.currentTarget).entries()].filter(([, v]) => v) as [string, string][]));
      }}>
        <label><span>Search</span><input name="q" defaultValue={q("q")} placeholder="Keyword or location" /></label>
        <Select name="category" label={kind === "equipment" ? "Equipment type" : kind === "logistics" ? "Service type" : "Mineral"} options={CATEGORIES[kind] ?? MINERALS} value={q("category")} />
        <Select name="country" label="Country" options={COUNTRIES} value={q("country")} />
        {kind === "equipment" ? <Select name="op_status" label="Condition" options={EQUIPMENT_CONDITION} value={q("op_status")} />
          : (kind === "mine" || kind === "opportunity") && <Select name="op_status" label={kind === "mine" ? "Operational status" : "Project stage"} options={OP_STATUS} value={q("op_status")} />}
        {kind === "opportunity" && <Select name="type" label="Opportunity type" options={OPPORTUNITY_TYPES} value={q("type")} />}
        <label><span>Min price (US$)</span><input name="min_price" type="number" min="0" defaultValue={q("min_price")} /></label>
        <label><span>Max price (US$)</span><input name="max_price" type="number" min="0" defaultValue={q("max_price")} /></label>
        {kind === "mineral" && <>
          <Select name="unit" label="Quantity unit" options={["tonnes","kg","grams","troy oz","carats","lb"]} value={q("unit")} />
          <label><span>Min quantity</span><input name="min_quantity" type="number" min="0" defaultValue={q("min_quantity")} /></label>
          <label><span>Min purity / grade</span><input name="min_grade" type="number" min="0" step="any" defaultValue={q("min_grade")} /></label>
        </>}
        <label><span>Sort by</span><select name="sort" defaultValue={q("sort")}>
          <option value="">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
          <option value="country">Country</option>{kind === "mineral" && <><option value="quantity">Quantity</option><option value="grade">Quality (grade)</option></>}
        </select></label>
        <button className="btn gold">Apply filters</button>
      </form>
      <div>
        <Err>{error}</Err>
        {data && <><p className="muted">{data.total} result{data.total === 1 ? "" : "s"}</p><SaveSearch kind={kind} query={query} />
          {data.items.length ? <div className="grid">{data.items.map((l: any) => <Card key={l.id} l={l} />)}</div>
            : <Empty>Nothing matches yet. <Link to="/register">List your own</Link> or widen your filters.</Empty>}
          {data.pages > 1 && <div className="pager">{Array.from({ length: data.pages }, (_, i) => <button key={i} className={"btn" + (data.page === i + 1 ? " gold" : "")}
            onClick={() => { const n = new URLSearchParams(query); n.set("page", String(i + 1)); apply(n); }}>{i + 1}</button>)}</div>}
        </>}
      </div>
    </div>
    {place && <Explore />}
  </>;
}

export function Report({ target }: { target: Record<string, string> }) {
  const { me } = useSession();
  const [state, set] = useState<"closed" | "open" | "done">("closed");
  if (state === "done") return <Note>Thank you. Our team will review this report.</Note>;
  if (state === "closed") return <button className="link danger" onClick={() => me.user ? set("open") : go("/login")}>Report suspected fraud or a problem</button>;
  return <Form submit="Send report" onSubmit={async (v) => { await api("/reports", { ...target, ...v }); set("done"); }}>
    <Input f={{ key: "reason", label: "Reason", type: "select", required: true, options: ["Suspected fraud or scam", "False or misleading information", "Not the owner or no authority", "Request for advance payment", "Abusive behaviour", "Other"] }} />
    <Input f={{ key: "details", label: "Details", type: "textarea" }} />
  </Form>;
}

export function Contact({ target, title }: { target: { listing_id?: string; user_id?: string }; title: string }) {
  const { me } = useSession();
  const [open, set] = useState("");
  if (!me.user?.membership.active) return <div className="locked">
    <p>Contacting members is part of ONMCONNECT membership.</p>
    <Link className="btn gold" to={me.user ? "/dashboard?tab=membership" : "/register"}>{me.user ? "Activate membership" : "Start 7-day free trial"}</Link>
  </div>;
  if (!open) return <div className="row">
    <button className="btn gold" onClick={() => set(`Hello, I am interested in "${title}". `)}>Contact Seller</button>
    <button className="btn" onClick={() => set(`Please send me more information about "${title}": `)}>Request More Information</button>
  </div>;
  return <Form submit="Send private message" onSubmit={async (v) => { const r = await api("/conversations", { ...target, body: v.body }); go("/messages?c=" + r.id); }}>
    <label className="full"><span>Your message</span><textarea name="body" rows={4} required defaultValue={open} /></label>
  </Form>;
}

export function Listing({ id }: { id: string }) {
  const { me } = useSession();
  const { data: l, error, reload } = useLoad(`/listings/${id}`, [me.user?.id]);
  const [shot, setShot] = useState(0); const [loadPhotos, setLoadPhotos] = useState(false);
  if (!l) return <Loading error={error} />;
  const kind = l.kind as Kind;
  const photos = l.files.filter((f: any) => f.purpose === "photo"), videos = l.files.filter((f: any) => f.purpose === "video");
  const docs = l.files.filter((f: any) => !["photo", "video"].includes(f.purpose));
  const value = (k: string) => l[k] ?? l.details[k];
  const long = FIELDS[kind].filter((f) => f.type === "textarea");
  const facts = FIELDS[kind].filter((f) => f.type !== "textarea" && !["title", "price", "price_unit", "unit", "grade_unit"].includes(f.key));
  const show = (f: (typeof facts)[number]) => f.key === "quantity" ? `${Number(l.quantity).toLocaleString()} ${l.unit}` : f.key === "grade" ? `${l.grade} ${l.grade_unit}` : f.type === "date" ? date(value(f.key)) : value(f.key);
  return <div className="wrap section">
    <p className="eyebrow"><Link to={KINDS[kind].path}>{KINDS[kind].plural}</Link> · {l.category} · {l.country}</p>
    <h1>{l.title}</h1>
    <Badges x={l} />
    {l.status !== "approved" && <Note>Status: {l.status}{l.reject_reason ? `. Reason: ${l.reject_reason}` : ". It is visible only to you until approved."}</Note>}
    <div className="detail">
      <div>
        <div className="hero-shot">{photos[shot] && (!getLite() || loadPhotos) ? <img src={`/api/files/${photos[shot].id}`} alt={l.title} decoding="async" /> : <Gem category={l.category} />}{photos[shot] && getLite() && !loadPhotos && <button className="btn" onClick={() => setLoadPhotos(true)}>Load photos (uses data)</button>}</div>
        {photos.length > 1 && <div className="thumbs">{photos.map((p: any, i: number) => <button key={p.id} onClick={() => setShot(i)} aria-label={`Photo ${i + 1}`}><img src={`/api/files/${p.id}`} alt="" /></button>)}</div>}
        {videos.map((v: any) => <video key={v.id} controls preload="metadata" src={`/api/files/${v.id}`} />)}
        <div className="disclaimer">All details below are <b>supplied by the seller and not independently verified</b> unless marked ✓. Visit the site, check the licence with the issuing authority and use independent professional advice before paying anything.</div>
        {long.map((f) => value(f.key) ? <section key={f.key}><h2>{f.label.replace(/ \(.*\)/, "")}</h2><p className="pre">{value(f.key)}</p></section>
          : f.members ? <section key={f.key}><h2>{f.label}</h2><p className="muted">🔒 Visible to active members.</p></section> : null)}
        <h2>Details</h2>
        <dl>{facts.map((f) => <div key={f.key}><dt>{f.label.replace(/ \(.*\)/, "")}</dt><dd>{show(f) || (f.members ? "🔒 Members only" : "—")}</dd></div>)}</dl>
        {docs.length > 0 && <><h2>Documents</h2><ul className="docs">{docs.map((d: any) => <li key={d.id}>
          <span>{DOC_PURPOSES[d.purpose]?.label}<small>{d.name}</small></span>
          <span className={"badge " + (d.review === "verified" ? "ok" : "")}>{d.review === "verified" ? "✓ Reviewed by ONMCONNECT" : "Unverified"}</span>
          {d.locked ? <span className="muted">🔒 Members</span> : <a className="btn" href={`/api/files/${d.id}`}>Download</a>}
        </li>)}</ul></>}
      </div>
      <aside>
        <div className="panel">
          <p className="eyebrow">{kind === "mine" ? "Asking price" : kind === "opportunity" ? "Investment sought" : kind === "logistics" ? "Starting price" : kind === "equipment" ? "Price per unit" : "Price"}</p>
          <p className="big">{kind === "logistics" && l.price == null ? "Quote on request" : money(l.price, kind === "mineral" || kind === "logistics" ? l.price_unit : undefined)}</p>
          <Share title={l.title} />
          {l.is_owner ? <Link className="btn gold" to={`/dashboard?tab=edit&id=${l.id}`}>Edit listing</Link> : <>
            <Contact target={{ listing_id: l.id }} title={l.title} />
            {me.user && <button className="btn" onClick={async () => { await api(`/saved/${l.id}`, {}); reload(); }}>{l.saved ? "★ Saved" : "☆ Save"}</button>}
          </>}
        </div>
        <div className="panel">
          <p className="eyebrow">Seller</p>
          <h3><Link to={`/owners/${l.owner_id}`}>{l.seller}</Link></h3>
          <p className="muted">{l.seller_country}</p>
          <Badges x={{ owner_verified: l.owner_verified, company_verified: l.company_verified }} />
          {l.contact ? <p className="small">{l.contact.name}<br />{l.contact.email}<br />{l.contact.phone}<br />{l.contact.website}</p> : <p className="muted small">🔒 Contact details are shown to active members.</p>}
          {!l.is_owner && <Report target={{ listing_id: l.id }} />}
        </div>
      </aside>
    </div>
  </div>;
}

export function Owners() {
  const [qs, set] = useState("");
  const { data, error } = useLoad("/owners?" + qs);
  return <>
    <header className="page-head"><div className="wrap"><p className="eyebrow">Directory</p><h1>Find Mine Owners</h1><p>Owners, suppliers and mining companies on ONMCONNECT.</p></div></header>
    <div className="wrap section">
      <form className="filters inline" onSubmit={(e) => { e.preventDefault(); set(new URLSearchParams([...new FormData(e.currentTarget).entries()] as [string, string][]).toString()); }}>
        <label><span>Name or company</span><input name="q" /></label>
        <Select name="country" label="Country" options={COUNTRIES} value="" />
        <label className="check"><input type="checkbox" name="verified" value="1" /> Verified only</label>
        <button className="btn gold">Search</button>
      </form>
      <Err>{error}</Err>
      {data && (data.length ? <div className="grid">{data.map((o: any) => <Link key={o.id} to={`/owners/${o.id}`} className="card owner">
        <div className="card-body">{o.logo_file ? <img className="logo" src={`/api/files/${o.logo_file}`} alt="" /> : <span className="logo">{o.name[0]}</span>}
          <h3>{o.name}</h3><p className="eyebrow">{(ACCOUNT_TYPES as any)[o.account_type]} · {o.country}</p><p className="muted small">{o.bio?.slice(0, 140)}</p><Badges x={o} /></div>
      </Link>)}</div> : <Empty>No members match yet.</Empty>)}
    </div>
  </>;
}

export function Owner({ id }: { id: string }) {
  const { me } = useSession();
  const { data: o, error } = useLoad(`/owners/${id}`, [me.user?.id]);
  if (!o) return <Loading error={error} />;
  return <div className="wrap section">
    <p className="eyebrow">{(ACCOUNT_TYPES as any)[o.account_type]} · {o.country}</p>
    <h1>{o.name}</h1><Badges x={o} />
    <p className="pre">{o.bio}</p>
    {o.contact && <p>{o.contact.name} · {o.contact.email} · {o.contact.phone} {o.contact.website}</p>}
    {me.user?.id !== o.id && <div className="panel narrow"><Contact target={{ user_id: o.id }} title={o.name} /><Report target={{ user_id: o.id }} /></div>}
    <Reviews id={o.id} />
    <h2>Listings</h2>
    {o.listings.length ? <div className="grid">{o.listings.map((l: any) => <Card key={l.id} l={l} />)}</div> : <Empty>No live listings.</Empty>}
  </div>;
}

export function Editor({ id }: { id?: string }) {
  const { me } = useSession();
  const { data: l, error, reload } = useLoad(id ? `/listings/${id}` : null);
  const [kind, setKind] = useState<Kind>((new URLSearchParams(location.search).get("kind") as Kind) || "mineral");
  const [saved, setSaved] = useState(""); const [problem, setProblem] = useState(""); const [expires, setExpires] = useState("");
  if (id && !l) return <Loading error={error} />;
  const k: Kind = l?.kind ?? kind;
  const value = (key: string) => l?.[key] ?? l?.details?.[key];
  const addFiles = async (files: FileList | null, purpose: string) => {
    setProblem("");
    try { for (const f of Array.from(files ?? [])) await upload(f, purpose, id, expires); } catch (e: any) { setProblem(e.message); }
    reload();
  };
  return <>
    <h2>{id ? "Edit" : "New"} {KINDS[k].label.toLowerCase()}</h2>
    {!id && !me.user.membership.active && me.user.role !== "admin" && <Note>{kind === "equipment"
      ? (me.user.equipment_credits > 0 ? `Without a membership, this uses 1 of your ${me.user.equipment_credits} equipment pack listings.` : <>No membership or pack listings left. <Link to="/dashboard?tab=membership">Buy an Equipment Listing Pack</Link> (US${EQUIPMENT_PACK.usd} for {EQUIPMENT_PACK.listings} listings).</>)
      : <>Publishing this type needs an active membership. <Link to="/dashboard?tab=membership">Activate membership</Link>.</>}</Note>}
    {!id && <div className="tabs">{(Object.keys(KINDS) as Kind[]).map((x) => <button key={x} className={x === kind ? "on" : ""} onClick={() => setKind(x)}>{KINDS[x].label}</button>)}</div>}
    <Note>Every new or edited listing is reviewed by ONMCONNECT before it goes live.</Note>
    <Form key={k + (l?.updated_at ?? "")} className="form two" submit={id ? "Save and resubmit" : "Submit for review"} onSubmit={async (v) => {
      if (id) { await api(`/listings/${id}`, v, "PUT"); setSaved("Saved and sent for review."); reload(); }
      else { const r = await api("/listings", { ...v, kind: k }); go(`/dashboard?tab=edit&id=${r.id}`); }
    }}>{FIELDS[k].map((f) => <Input key={f.key} f={f} value={value(f.key)} />)}</Form>
    {saved && <Note>{saved}</Note>}
    <h2>Photographs and documents</h2>
    {!id ? <p className="muted">Submit the listing first, then add photographs, assay certificates, licences and reports here.</p> : <>
      <Err>{problem}</Err>
      <label className="inline-date"><span>Expiry date of the document you are about to upload (licences, permits; optional)</span><input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></label>
      <p className="muted small">We remind you 30 days before it expires. After that date its verified badge is removed.</p>
      <div className="uploads">{Object.entries(DOC_PURPOSES).filter(([, d]) => d.kinds.includes(k)).map(([p, d]) => <label key={p}><span>{d.label}</span>
        <input type="file" multiple accept={p === "photo" ? "image/jpeg,image/png,image/webp" : p === "video" ? "video/mp4" : ".pdf,.jpg,.jpeg,.png,.docx,.xlsx"}
          onChange={(e) => { addFiles(e.target.files, p); e.target.value = ""; }} /></label>)}</div>
      <ul className="docs">{l.files.map((f: any) => <li key={f.id}><span>{DOC_PURPOSES[f.purpose]?.label}<small>{f.name}</small></span><span className="badge">{f.review}</span>
        <button className="btn" onClick={async () => { await api(`/files/${f.id}`, undefined, "DELETE"); reload(); }}>Remove</button></li>)}</ul>
    </>}
  </>;
}
