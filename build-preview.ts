const r = await Bun.build({ entrypoints: ["web/preview.tsx"], minify: true, define: { "process.env.NODE_ENV": '"production"' }, external: ["/fonts/*", "/art/*"] });
if (!r.success) { console.error(r.logs); process.exit(1); }
let js = "", css = "";
for (const o of r.outputs) o.path.endsWith(".css") ? (css += await o.text()) : (js += await o.text());
const data = async (p: string, type: string) => `data:${type};base64,${Buffer.from(await Bun.file(p).arrayBuffer()).toString("base64")}`;
const icon = await data("public/favicon.svg", "image/svg+xml");
css = css.replaceAll("/fonts/montserrat.ttf", await data("public/fonts/montserrat.ttf", "font/ttf")).replaceAll("/art/pit.svg", await data("public/art/pit.svg", "image/svg+xml"));
css += ".preview-bar{position:fixed;left:0;right:0;bottom:0;z-index:50;background:#f4dd8b;color:#141005;display:flex;gap:8px;flex-wrap:wrap;justify-content:center;align-items:center;padding:6px;font-size:.75rem}.preview-bar button{border:1px solid #141005;background:none;color:#141005;cursor:pointer;text-transform:capitalize;font:700 .72rem Mont,sans-serif;padding:3px 9px}.preview-bar button.on{background:#141005;color:#f4dd8b}body{padding-bottom:70px}";
js = js.replaceAll('"/favicon.svg"', JSON.stringify(icon)).replace(/<\/script/gi, "<\\/script");
const html = (flag: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>ONMCONNECT preview</title><link rel="icon" href="${icon}"><style>${css}</style></head><body><div id="root"></div>${flag}<script type="module">${js}</script></body></html>`;
await Bun.write("onmconnect-preview.html", html(""));
await Bun.write("onmconnect-admin-preview.html", html("<script>window.__OWNER_PREVIEW__=true</script>"));
export {};
