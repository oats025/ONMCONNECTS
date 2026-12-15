import { DIAL_CODES } from "./dialcodes";
export const PRICE_USD = 50;
/** Prepaid membership bundles: pay for several months at once and save. Prices are in US$. */
export const BUNDLES = [
  { months: 1, usd: 50 },
  { months: 3, usd: 135 },   // 10% off
  { months: 6, usd: 255 },   // 15% off
  { months: 12, usd: 480 },  // 20% off
];
export const bundle = (months: unknown) => BUNDLES.find((b) => b.months === Number(months));
/** Equipment listing pack: sell machinery without a monthly membership. */
export const EQUIPMENT_PACK = { usd: 30, listings: 5, days: 60 };
export type Plan = { product: "membership" | "equipment_pack"; months: number; usd: number; name: string };
/** What is being bought: a membership bundle (default) or the equipment listing pack. */
export function plan(product: unknown, months: unknown = 1): Plan | undefined {
  if (product === "equipment_pack") return { product, months: 0, usd: EQUIPMENT_PACK.usd, name: `ONMCONNECT Equipment Listing Pack, ${EQUIPMENT_PACK.listings} listings` };
  const b = bundle(months ?? 1);
  return b && { product: "membership", months: b.months, usd: b.usd, name: `ONMCONNECT Membership, ${b.months} month${b.months > 1 ? "s" : ""}` };
}
export const TRIAL_DAYS = 7;

export const ACCOUNT_TYPES = {
  mine_owner: "Mine Owner",
  mineral_supplier: "Mineral Supplier",
  investor: "Investor",
  mineral_buyer: "Mineral Buyer",
  mining_company: "Mining Company",
  equipment_provider: "Equipment & Logistics Provider",
} as const;
export const SELLER_TYPES = ["mine_owner", "mineral_supplier", "mining_company", "equipment_provider"];

export const MINERALS = ["Gold","Diamonds","Copper","Platinum","Lithium","Nickel","Cobalt","Chrome",
  "Manganese","Iron Ore","Coal","Tantalum","Rare Earth Minerals","Other minerals"];

export const COUNTRIES = [...DIAL_CODES.map((d) => d.country).filter((v, i, a) => a.indexOf(v) === i), "Other"];

export const OP_STATUS = ["Producing","Care and maintenance","Under development","Exploration","Suspended","Closed"];

export const OPPORTUNITY_TYPES = ["Project seeking investment","Joint venture","Equity partnership","Mine expansion",
  "Exploration project","Equipment financing","New mining operation"];

export const EQUIPMENT_CATEGORIES = ["Excavators","Loaders and dozers","Haul trucks and dump trucks","Drilling rigs","Crushers and screens","Processing plant and mills","Generators and power","Pumps and water equipment","Conveyors","Safety and rescue equipment","Spare parts and tyres","Other equipment"];
export const EQUIPMENT_CONDITION = ["New","Used: excellent","Used: good","Used: needs repair","Refurbished"];
export const LOGISTICS_SERVICES = ["Road haulage (bulk minerals)","Container transport","Rail freight","Sea freight and port handling","Air freight","Customs clearance and export permits","Warehousing and storage","Heavy equipment transport","Security escort","Sampling and inspection","Other logistics"];
export const CATEGORIES: Record<string, string[]> = { equipment: EQUIPMENT_CATEGORIES, logistics: LOGISTICS_SERVICES };

export type Kind = "mineral" | "mine" | "opportunity" | "equipment" | "logistics";
export const KINDS: Record<Kind, { label: string; plural: string; path: string }> = {
  mineral: { label: "Mineral listing", plural: "Mineral Marketplace", path: "/minerals" },
  mine: { label: "Mine for sale", plural: "Mines for Sale", path: "/mines" },
  opportunity: { label: "Investment opportunity", plural: "Investment Opportunities", path: "/investments" },
  equipment: { label: "Equipment listing", plural: "Mining Equipment and Machinery", path: "/equipment" },
  logistics: { label: "Logistics service", plural: "Mining Logistics", path: "/logistics" },
};

export type Field = {
  key: string; label: string; type: "text" | "textarea" | "number" | "select" | "date";
  options?: string[]; required?: boolean; column?: boolean; members?: boolean; help?: string;
};

const common: Field[] = [
  { key: "country", label: "Country", type: "select", options: COUNTRIES, required: true, column: true },
  { key: "location", label: "Mining location / region", type: "text", required: true, column: true },
];
const category: Field = { key: "category", label: "Mineral category", type: "select", options: MINERALS, required: true, column: true };

/** One definition drives the create form, the server validation and the detail page.
 *  column = stored as its own searchable column; members = only shown to active members. */
export const FIELDS: Record<Kind, Field[]> = {
  mineral: [
    { key: "title", label: "Mineral name", type: "text", required: true, column: true },
    category, ...common,
    { key: "quantity", label: "Available quantity", type: "number", required: true, column: true },
    { key: "unit", label: "Quantity unit", type: "select", options: ["tonnes","kg","grams","troy oz","carats","lb"], required: true, column: true },
    { key: "price", label: "Price in USD (leave blank for price on application)", type: "number", column: true },
    { key: "price_unit", label: "Price is per", type: "select", options: ["tonne","kg","gram","troy oz","carat","lb","lot"], column: true },
    { key: "grade", label: "Purity or grade (number)", type: "number", required: true, column: true },
    { key: "grade_unit", label: "Grade unit", type: "select", options: ["%","g/t","ppm","carat (K)","other"], required: true, column: true },
    { key: "capacity", label: "Production capacity (e.g. 500 t per month)", type: "text", required: true },
    { key: "min_order", label: "Minimum order quantity", type: "text", required: true },
    { key: "export", label: "Export availability", type: "select", options: ["Available for export","Domestic sales only","Subject to permit"], required: true },
    { key: "description", label: "Description", type: "textarea", required: true, column: true },
  ],
  mine: [
    { key: "title", label: "Mine name", type: "text", required: true, column: true },
    category, ...common,
    { key: "price", label: "Asking price in USD (blank = on application)", type: "number", column: true },
    { key: "op_status", label: "Operational status", type: "select", options: OP_STATUS, required: true, column: true },
    { key: "ownership", label: "Ownership details and your authority to sell", type: "textarea", required: true, members: true },
    { key: "licence_number", label: "Mining licence number and type", type: "text", required: true, members: true },
    { key: "licence_authority", label: "Issuing authority", type: "text", required: true },
    { key: "licence_expiry", label: "Licence expiration date", type: "date", required: true },
    { key: "reserves", label: "Estimated reserves (state the reporting standard, e.g. JORC, SAMREC, NI 43-101)", type: "textarea", required: true },
    { key: "capacity", label: "Annual production capacity", type: "text", required: true },
    { key: "infrastructure", label: "Infrastructure and equipment", type: "textarea", required: true },
    { key: "description", label: "Investment opportunity description", type: "textarea", required: true, column: true },
    { key: "seller_contact", label: "Seller contact information", type: "textarea", required: true, members: true },
  ],
  opportunity: [
    { key: "title", label: "Project title", type: "text", required: true, column: true },
    { key: "opportunity_type", label: "Opportunity type", type: "select", options: OPPORTUNITY_TYPES, required: true },
    category, ...common,
    { key: "price", label: "Investment sought in USD (blank = to be discussed)", type: "number", column: true },
    { key: "op_status", label: "Project stage", type: "select", options: OP_STATUS, required: true, column: true },
    { key: "offer", label: "What the investor receives (equity, offtake, repayment terms)", type: "textarea", required: true },
    { key: "use_of_funds", label: "Use of funds", type: "textarea", required: true },
    { key: "description", label: "Project description", type: "textarea", required: true, column: true },
  ],
  equipment: [
    { key: "title", label: "Equipment name (e.g. Caterpillar 336 excavator)", type: "text", required: true, column: true },
    { key: "category", label: "Equipment category", type: "select", options: EQUIPMENT_CATEGORIES, required: true, column: true },
    ...common,
    { key: "op_status", label: "Condition", type: "select", options: EQUIPMENT_CONDITION, required: true, column: true },
    { key: "brand", label: "Make / manufacturer", type: "text", required: true },
    { key: "model", label: "Model", type: "text", required: true },
    { key: "year", label: "Year of manufacture", type: "number" },
    { key: "hours", label: "Hours or kilometres used", type: "text" },
    { key: "quantity", label: "Number of units available", type: "number", required: true, column: true },
    { key: "price", label: "Price per unit in USD (blank = price on application)", type: "number", column: true },
    { key: "offer", label: "Offer", type: "select", options: ["For sale","For hire or lease","For sale or hire"], required: true },
    { key: "delivery", label: "Where it can be inspected and delivered", type: "text", required: true },
    { key: "description", label: "Description, specifications and service history", type: "textarea", required: true, column: true },
  ],
  logistics: [
    { key: "title", label: "Service name (e.g. Bulk copper haulage Lusaka to Dar es Salaam)", type: "text", required: true, column: true },
    { key: "category", label: "Service type", type: "select", options: LOGISTICS_SERVICES, required: true, column: true },
    ...common,
    { key: "coverage", label: "Routes, ports and countries you cover", type: "textarea", required: true },
    { key: "capacity", label: "Fleet or capacity (e.g. 40 trucks, 1,200 tonnes a week)", type: "text", required: true },
    { key: "price", label: "Starting price in USD (blank = quote on request)", type: "number", column: true },
    { key: "price_unit", label: "Price is per", type: "select", options: ["tonne","km","container","shipment","month","day"], column: true },
    { key: "operator_licence", label: "Operator or transport licence number", type: "text", required: true, members: true },
    { key: "description", label: "About the service (insurance, tracking, experience)", type: "textarea", required: true, column: true },
  ],
};

export const DOC_PURPOSES: Record<string, { label: string; access: "public" | "members" | "admin"; kinds: Kind[] }> = {
  photo: { label: "Photograph", access: "public", kinds: ["mineral","mine","opportunity","equipment","logistics"] },
  video: { label: "Video (MP4)", access: "public", kinds: ["mine","opportunity","equipment"] },
  spec: { label: "Specification sheet, inspection or service report", access: "members", kinds: ["equipment","logistics"] },
  assay: { label: "Laboratory report / assay certificate", access: "members", kinds: ["mineral","mine"] },
  geological: { label: "Geological report", access: "members", kinds: ["mine","opportunity"] },
  environmental: { label: "Environmental compliance document", access: "members", kinds: ["mine","opportunity"] },
  licence: { label: "Mining or operator licence (seen only by ONMCONNECT reviewers)", access: "admin", kinds: ["mine","mineral","opportunity","logistics"] },
};

// ---- Search-friendly pages: /minerals/copper/zambia, /mines-for-sale/zambia, /investments/zambia
export const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const LANDING_MINERALS = MINERALS.filter((m) => m !== "Other minerals");
export const LANDING_COUNTRIES = COUNTRIES.filter((c) => c !== "Other");
const named = (list: string[], s?: string) => (s ? list.find((x) => slug(x) === s) : undefined);
export type Landing = { kind: Kind; category?: string; country?: string; title: string; h1: string; intro: string };
/** The page a path stands for, or null. Only real minerals and countries from our lists exist. */
export function landing(path: string): Landing | null {
  const [, root, a, b, extra] = path.split("/");
  if (extra !== undefined) return null;
  if (root === "minerals" && a) {
    const category = named(LANDING_MINERALS, a), country = b ? named(LANDING_COUNTRIES, b) : undefined;
    if (!category || (b && !country)) return null;
    return { kind: "mineral", category, country, title: country ? `${category} for sale in ${country}` : `${category} for sale`,
      h1: country ? `${category} for sale in ${country}` : `${category} for sale`,
      intro: `${category} offered by mine owners and suppliers${country ? ` in ${country}` : ""}. Ask for assay certificates and check licences before you buy.` };
  }
  if (b) return null;
  const country = named(LANDING_COUNTRIES, a);
  if (!country) return null;
  if (root === "mines-for-sale") return { kind: "mine", country, title: `Mines for sale in ${country}`, h1: `Mines for sale in ${country}`, intro: `Mining operations in ${country} that are open to acquisition or investment.` };
  if (root === "investments") return { kind: "opportunity", country, title: `Mining investment opportunities in ${country}`, h1: `Mining investment opportunities in ${country}`, intro: `Joint ventures, equity partnerships and projects in ${country} that are looking for capital.` };
  return null;
}

/** Display currencies. Prices are always set and charged in US dollars; other currencies are indicative only.
 *  Rates are approximate: update them from time to time (units of currency per US$1). */
export const CURRENCIES: Record<string, number> = {
  USD: 1, EUR: 0.92, GBP: 0.78, ZAR: 18, AUD: 1.52, CAD: 1.37, CNY: 7.2, INR: 84, AED: 3.67, SAR: 3.75,
  NGN: 1500, KES: 129, GHS: 15, ZMW: 27, TZS: 2600, UGX: 3700, MZN: 64, NAD: 18, AOA: 920, XOF: 605, EGP: 49,
  MAD: 10, BRL: 5.5, CLP: 950, PEN: 3.75, MXN: 18, JPY: 150, KRW: 1380, TRY: 34, RUB: 95, CHF: 0.88,
};
