import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, Session, Link, go, here, useLoad, Loading, type Me } from "./ui";
import { Browse, Listing, Owners, Owner } from "./market";
import { Home, Prose, ContactPage, Login, Register, Verify, Forgot, Reset, Membership } from "./pages";
import { Dashboard, Messages } from "./account";
import { Admin } from "./admin";
import { OwnerGate } from "./owner";
import { GuidesIndex, GuidePage, Unsubscribe } from "./growth";
import { landing } from "../shared/config";
import "./styles.css";

const NAV: [string, string][] = [["/minerals", "Minerals"], ["/mines", "Mines for Sale"], ["/investments", "Investments"], ["/owners", "Mine Owners"], ["/guides", "Guides"], ["/pricing", "Pricing"]];

// Present only when the server delivered the secret admin address.
const gate = document.querySelector('meta[name="owner-gate"]');
const gatePath = gate ? location.pathname : null;

function App() {
  const [loc, setLoc] = useState(() => here().pathname + here().search);
  const [me, setMe] = useState<Me | null>(null);
  const [menu, setMenu] = useState(false);
  const [tick, setTick] = useState(0);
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
    : path === "/minerals" ? <Browse key="mineral" kind="mineral" /> : path === "/mines" ? <Browse key="mine" kind="mine" /> : path === "/investments" ? <Browse key="opportunity" kind="opportunity" />
    : place ? <Browse key={path} kind={place.kind} place={place} /> : path === "/guides" ? <GuidesIndex /> : a === "guides" ? <GuidePage key={b} id={b} /> : path === "/unsubscribe" ? <Unsubscribe />
    : a === "listing" ? <Listing key={b} id={b} /> : path === "/owners" ? <Owners /> : a === "owners" ? <Owner key={b} id={b} />
    : path === "/pricing" ? <><header className="page-head"><div className="wrap"><h1>Membership and Pricing</h1><p>One plan. Every feature.</p></div></header><Membership /></>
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
        {NAV.map(([to, label]) => <Link key={to} to={to} aria-current={path === to ? "page" : undefined}>{label}</Link>)}
        {user ? <>
          {panel && <Link to={panel}>Admin</Link>}
          <Link to="/messages">Messages{me?.unread ? <em>{me.unread}</em> : null}</Link>
          <Link to="/dashboard" className="btn gold">Dashboard</Link>
          <button className="link" onClick={async () => { await api("/logout", {}); await refresh(); go("/"); }}>Sign out</button>
        </> : <><Link to="/login">Sign in</Link><Link to="/register" className="btn gold">Join free</Link></>}
      </nav>
    </div></header>
    <main>{page}</main>
    <footer><div className="wrap">
      <div><div className="brand">ONM<span>CONNECT</span></div><p className="muted">The world of mining, connected.</p></div>
      <div>{NAV.map(([to, l]) => <Link key={to} to={to}>{l}</Link>)}</div>
      <div><Link to="/about">About ONMCONNECT</Link><Link to="/contact">Contact Us</Link><Link to="/help">Help Centre</Link><Link to="/terms">Terms and Conditions</Link><Link to="/privacy">Privacy Policy</Link></div>
      <p className="muted small">ONMCONNECT introduces members to one another and is not a party to their transactions. Do your own due diligence. © {new Date().getFullYear()}</p>
    </div></footer>
  </Session.Provider>;
}
createRoot(document.getElementById("root")!).render(<App />);
