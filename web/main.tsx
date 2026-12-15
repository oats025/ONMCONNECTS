import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, Session, Link, go, here, useLoad, Loading, CurrencyPicker, getCurrency, type Me } from "./ui";
import { Browse, Listing, Owners, Owner } from "./market";
import { Home, Prose, ContactPage, Login, Register, Verify, Forgot, Reset, Membership } from "./pages";
import { Dashboard, Messages } from "./account";
import { Admin } from "./admin";
import { OwnerGate } from "./owner";
import { GuidesIndex, GuidePage, Unsubscribe } from "./growth";
import { landing } from "../shared/config";
import { Requests, NewRequest, RequestPage, NewsIndex, NewsPage } from "./more";
import { getTheme, getLite, toggleTheme, toggleLite } from "./display";
import { t, getLang, setLang, LANGS } from "./i18n";
import "./styles.css";

const NAV: [string, string][] = [["/minerals", "Minerals"], ["/mines", "Mines for Sale"], ["/investments", "Investments"], ["/equipment", "Equipment"], ["/logistics", "Logistics"], ["/owners", "Mine Owners"], ["/requests", "Requests"], ["/pricing", "Pricing"]];

// Present only when the server delivered the secret admin address.
const gate = document.querySelector('meta[name="owner-gate"]');
const gatePath = gate ? location.pathname : null;

function App() {
  const [loc, setLoc] = useState(() => here().pathname + here().search);
  const [me, setMe] = useState<Me | null>(null);
  const [menu, setMenu] = useState(false);
  const [tick, setTick] = useState(0);
  const [, setCur] = useState(0);
  const content = useLoad("/content");
  const refresh = useCallback(async () => setMe(await api("/me").catch(() => ({ user: null }))), []);
  useEffect(() => { refresh(); const on = () => { setLoc(here().pathname + here().search); setMenu(false); }; addEventListener("popstate", on); addEventListener("preview-role", () => refresh()); return () => removeEventListener("popstate", on); }, []);
  // Live updates: new messages, read receipts and notifications.
  useEffect(() => {
    if (!me?.user?.id || (window as any).__PREVIEW__) return;
    let ws: WebSocket, timer: any, closed = false;
    const connect = () => {
      ws = new WebSocket(location.origin.replace(/^http/, "ws") + "/ws");
      ws.onmessage = () => { setTick((t) => t + 1); refresh(); };
      ws.onclose = () => { if (!closed) timer = setTimeout(() => { setTick((t) => t + 1); connect(); }, 4000); };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws.close(); };
  }, [me?.user?.id]);

  const url = new URL(loc, "https://app.local"), path = url.pathname, [, a, b] = path.split("/");
  const user = me?.user;
  const panel: string | null = user?.role === "admin" ? "/" + user.admin_path : null;
  useEffect(() => { if (me) api("/visit", { path }).catch(() => {}); }, [path, !!me]);
  useEffect(() => { const t = document.querySelector("#root h2, #root h1")?.textContent; if (path !== "/" && t) document.title = `${document.querySelector("#root h1")?.textContent ?? t} | ONMCONNECT`; });
  const guarded = (el: React.ReactNode) => {
    if (!me) return <Loading />;
    if (!user) return <div className="wrap section auth"><h1>Please sign in</h1><Link className="btn gold" to="/login">Sign in</Link></div>;
    return el;
  };
  const missing = <div className="wrap section"><h1>Page not found</h1><Link to="/">Go home</Link></div>;
  const place = landing(path);
  const page = path === "/" ? <Home /> : path === "/about" ? <Prose name="about" title="About ONMCONNECT" />
    : path === "/minerals" ? <Browse key="mineral" kind="mineral" /> : path === "/mines" ? <Browse key="mine" kind="mine" /> : path === "/investments" ? <Browse key="opportunity" kind="opportunity" /> : path === "/requests" ? <Requests /> : path === "/requests/new" ? <NewRequest /> : a === "requests" ? <RequestPage key={b} id={b} /> : path === "/news" ? <NewsIndex /> : a === "news" ? <NewsPage key={b} slug={b} /> : path === "/equipment" ? <Browse key="equipment" kind="equipment" /> : path === "/logistics" ? <Browse key="logistics" kind="logistics" />
    : place ? <Browse key={path} kind={place.kind} place={place} /> : path === "/guides" ? <GuidesIndex /> : a === "guides" ? <GuidePage key={b} id={b} /> : path === "/unsubscribe" ? <Unsubscribe />
    : a === "listing" ? <Listing key={b} id={b} /> : path === "/owners" ? <Owners /> : a === "owners" ? <Owner key={b} id={b} />
    : path === "/pricing" ? <><header className="page-head"><div className="wrap"><h1>Membership and Pricing</h1><p>One plan. Every feature. Save with a bundle.</p></div></header><Membership /></>
    : path === "/login" ? <Login /> : path === "/register" ? <Register /> : path === "/verify" ? <Verify /> : path === "/forgot" ? <Forgot /> : path === "/reset" ? <Reset />
    : path === "/dashboard" ? guarded(user && <Dashboard query={url.searchParams} />) : path === "/messages" ? guarded(user && <Messages query={url.searchParams} tick={tick} />)
    : path === panel ? <Admin base={panel} query={url.searchParams} /> : path === gatePath ? (!me ? <Loading /> : user ? missing : <OwnerGate setup={gate!.getAttribute("content") === "setup"} />) : path === "/contact" ? <ContactPage />
    : path === "/help" ? <Prose name="help" title="Help Centre" /> : path === "/terms" ? <Prose name="terms" title="Terms and Conditions" /> : path === "/privacy" ? <Prose name="privacy" title="Privacy Policy" />
    : missing;

  return <Session.Provider value={{ me: me ?? { user: null }, refresh }}>
    {content.data?.announcement && <div className="announce">{content.data.announcement}</div>}
    <header className="top"><div className="wrap">
      <Link to="/" className="brand"><img src="/favicon.svg" alt="" />ONM<span>CONNECT</span></Link>
      <button className="burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>☰</button>
      <nav className={menu ? "open" : ""}>
        {NAV.map(([to, label]) => <Link key={to} to={to} aria-current={path === to ? "page" : undefined}>{t(label)}</Link>)}
        <CurrencyPicker onChange={() => setCur((n) => n + 1)} />
        <button className="themebtn" aria-label={getTheme() === "dark" ? "Switch to light theme" : "Switch to dark theme"} title={getTheme() === "dark" ? "Light theme" : "Dark theme"} onClick={() => { toggleTheme(); setCur((n) => n + 1); }}>{getTheme() === "dark" ? "☀" : "☾"}</button>
        <select className="cur" aria-label="Language" value={getLang()} onChange={(e) => { setLang(e.target.value); setCur((n) => n + 1); }}>{Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        {user ? <>
          {panel && <Link to={panel}>{t("Admin")}</Link>}
          <Link to="/messages">{t("Messages")}{me?.unread ? <em>{me.unread}</em> : null}</Link>
          <Link to="/dashboard" className="btn gold">{t("Dashboard")}</Link>
          <button className="link" onClick={async () => { await api("/logout", {}); await refresh(); go("/"); }}>{t("Sign out")}</button>
        </> : <><Link to="/login">{t("Sign in")}</Link><Link to="/register" className="btn gold">{t("Join free")}</Link></>}
      </nav>
    </div></header>
    <main key={getCurrency() + getLang() + getTheme() + getLite()}>{page}</main>
    <footer><div className="wrap">
      <div><div className="brand">ONM<span>CONNECT</span></div><p className="muted">{t("The world of mining, connected.")}</p></div>
      <div>{NAV.map(([to, l]) => <Link key={to} to={to}>{t(l)}</Link>)}<Link to="/guides">{t("Guides")}</Link><Link to="/news">{t("News")}</Link></div>
      <div><Link to="/about">{t("About ONMCONNECT")}</Link><Link to="/contact">{t("Contact Us")}</Link><Link to="/help">{t("Help Centre")}</Link><Link to="/terms">{t("Terms and Conditions")}</Link><Link to="/privacy">{t("Privacy Policy")}</Link></div>
      {(content.data?.contact_email || content.data?.contact_phone || content.data?.contact_address) && <p className="muted small">{[content.data.contact_address, content.data.contact_phone, content.data.contact_email].filter(Boolean).join(" · ")}</p>}
      <div className="display muted small"><span>Display:</span><button className="themebtn" onClick={() => { toggleTheme(); setCur((n) => n + 1); }}>{getTheme() === "dark" ? "Switch to light theme" : "Switch to dark theme"}</button>
        <button className="themebtn" aria-pressed={getLite()} onClick={() => { toggleLite(); setCur((n) => n + 1); }}>Lite mode: {getLite() ? "on" : "off"}</button><span>Lite mode uses less data: no photos until you ask, no animations, system fonts.</span></div>
      <p className="muted small">ONMCONNECT introduces members to one another and is not a party to their transactions. Do your own due diligence. © {new Date().getFullYear()}</p>
    </div></footer>
  {content.data?.contact_whatsapp && <a className="wa-float" target="_blank" rel="noopener" href={`https://wa.me/${content.data.contact_whatsapp}`} aria-label={t("Chat on WhatsApp")}>💬 <span>{t("Chat on WhatsApp")}</span></a>}
  </Session.Provider>;
}
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});
createRoot(document.getElementById("root")!).render(<App />);
