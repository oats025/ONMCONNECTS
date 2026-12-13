export const PRICE_USD = 50;
export const TRIAL_DAYS = 7;

export const ACCOUNT_TYPES = {
  mine_owner: "Mine Owner",
  mineral_supplier: "Mineral Supplier",
  investor: "Investor",
  mineral_buyer: "Mineral Buyer",
  mining_company: "Mining Company",
} as const;
export const SELLER_TYPES = ["mine_owner", "mineral_supplier", "mining_company"];

export const MINERALS = ["Gold","Diamonds","Copper","Platinum","Lithium","Nickel","Cobalt","Chrome",
  "Manganese","Iron Ore","Coal","Tantalum","Rare Earth Minerals","Other minerals"];

export const COUNTRIES = ["South Africa","Namibia","Zimbabwe","Zambia","Mozambique","Angola","DR Congo",
  "Tanzania","Kenya","Uganda","Rwanda","Burundi","Malawi","Lesotho","Eswatini","Madagascar","Ghana","Nigeria","Mali",
  "Burkina Faso","Guinea","Sierra Leone","Liberia","Côte d'Ivoire","Senegal","Niger","Cameroon","Gabon",
  "Republic of the Congo","Central African Republic","Chad","Sudan","South Sudan","Ethiopia","Eritrea","Egypt",
  "Morocco","Algeria","Tunisia","Libya","Mauritania","Mauritius","Australia","Brazil","Canada","Chile","China",
  "Colombia","France","Germany","India","Indonesia","Italy","Japan","Kazakhstan","Mexico","Mongolia","Netherlands",
  "Papua New Guinea","Peru","Philippines","Russia","Saudi Arabia","Singapore","South Korea","Spain","Switzerland",
  "Türkiye","United Arab Emirates","United Kingdom","United States","Other"];

export const OP_STATUS = ["Producing","Care and maintenance","Under development","Exploration","Suspended","Closed"];

export const OPPORTUNITY_TYPES = ["Project seeking investment","Joint venture","Equity partnership","Mine expansion",
  "Exploration project","Equipment financing","New mining operation"];

export type Kind = "mineral" | "mine" | "opportunity";
export const KINDS: Record<Kind, { label: string; plural: string; path: string }> = {
  mineral: { label: "Mineral listing", plural: "Mineral Marketplace", path: "/minerals" },
  mine: { label: "Mine for sale", plural: "Mines for Sale", path: "/mines" },
  opportunity: { label: "Investment opportunity", plural: "Investment Opportunities", path: "/investments" },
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
};

export const DOC_PURPOSES: Record<string, { label: string; access: "public" | "members" | "admin"; kinds: Kind[] }> = {
  photo: { label: "Photograph", access: "public", kinds: ["mineral","mine","opportunity"] },
  video: { label: "Video (MP4)", access: "public", kinds: ["mine","opportunity"] },
  assay: { label: "Laboratory report / assay certificate", access: "members", kinds: ["mineral","mine"] },
  geological: { label: "Geological report", access: "members", kinds: ["mine","opportunity"] },
  environmental: { label: "Environmental compliance document", access: "members", kinds: ["mine","opportunity"] },
  licence: { label: "Mining licence (seen only by ONMCONNECT reviewers)", access: "admin", kinds: ["mine","mineral","opportunity"] },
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
