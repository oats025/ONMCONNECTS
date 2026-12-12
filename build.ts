const r = await Bun.build({ entrypoints: ["web/main.tsx"], outdir: "public/assets", minify: true, naming: "[name].[ext]",
  define: { "process.env.NODE_ENV": '"production"' }, external: ["/fonts/*", "/art/*"] });
if (!r.success) { console.error(r.logs); process.exit(1); }
console.log("built", r.outputs.map((o) => `${o.path.split("/").pop()} ${(o.size / 1024).toFixed(0)}kB`).join(", "));
export {};
