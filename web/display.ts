/** Display preferences: dark or light theme, and lite mode for slow or expensive connections. */
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
const slow = () => { const c = (navigator as any).connection; return !!c && (c.saveData || ["slow-2g", "2g"].includes(c.effectiveType)); };
let theme: "dark" | "light" = get("theme") === "light" ? "light" : "dark";
let lite = get("lite") === null ? slow() : get("lite") === "1"; // slow connections start in lite mode until the person chooses
const apply = () => {
  const h = document.documentElement;
  h.dataset.theme = theme; if (lite) h.dataset.lite = "1"; else delete h.dataset.lite;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#faf8f3" : "#0a0a0a");
};
export const getTheme = () => theme, getLite = () => lite;
export const toggleTheme = () => { theme = theme === "dark" ? "light" : "dark"; put("theme", theme); apply(); };
export const toggleLite = () => { lite = !lite; put("lite", lite ? "1" : "0"); apply(); };
apply();
