/** Menus and buttons in English, French and Portuguese. Listings and guides stay in the language they were written in. */
export const LANGS: Record<string, string> = { en: "English", fr: "Français", pt: "Português" };
const T: Record<string, Record<string, string>> = {
  fr: { "Minerals": "Minerais", "Mines for Sale": "Mines à vendre", "Investments": "Investissements", "Equipment": "Équipement", "Logistics": "Logistique", "Mine Owners": "Propriétaires de mines", "Guides": "Guides", "Pricing": "Tarifs",
    "Sign in": "Se connecter", "Join free": "S'inscrire", "Sign out": "Se déconnecter", "Dashboard": "Tableau de bord", "Messages": "Messages", "Admin": "Admin",
    "About ONMCONNECT": "À propos d'ONMCONNECT", "Contact Us": "Nous contacter", "Help Centre": "Centre d'aide", "Terms and Conditions": "Conditions générales", "Privacy Policy": "Politique de confidentialité",
    "The world of mining, connected.": "Le monde minier, connecté.", "Chat on WhatsApp": "Discuter sur WhatsApp" },
  pt: { "Minerals": "Minerais", "Mines for Sale": "Minas à venda", "Investments": "Investimentos", "Equipment": "Equipamento", "Logistics": "Logística", "Mine Owners": "Donos de minas", "Guides": "Guias", "Pricing": "Preços",
    "Sign in": "Entrar", "Join free": "Registar grátis", "Sign out": "Sair", "Dashboard": "Painel", "Messages": "Mensagens", "Admin": "Admin",
    "About ONMCONNECT": "Sobre a ONMCONNECT", "Contact Us": "Contacte-nos", "Help Centre": "Centro de ajuda", "Terms and Conditions": "Termos e condições", "Privacy Policy": "Política de privacidade",
    "The world of mining, connected.": "O mundo da mineração, ligado.", "Chat on WhatsApp": "Conversar no WhatsApp" },
};
let lang = "en";
try { const s = localStorage.getItem("lang"); if (s && LANGS[s]) lang = s; } catch {}
export const getLang = () => lang;
export const setLang = (l: string) => { lang = l; try { localStorage.setItem("lang", l); } catch {} document.documentElement.lang = l; };
export const t = (s: string) => T[lang]?.[s] ?? s;
document.documentElement.lang = lang;
