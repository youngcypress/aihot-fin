// 临时诊断：探 gamma-api 的分页上限、tag 过滤、搜索端点，产出 diag.json
import { writeFileSync } from "node:fs";
const G = "https://gamma-api.polymarket.com";
const get = async (u) => {
  try {
    const r = await fetch(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { err: r.status };
    return await r.json();
  } catch (e) { return { err: String(e) }; }
};
const out = {};
const top = await get(`${G}/events?closed=false&active=true&archived=false&limit=500&order=volume24hr&ascending=false`);
out.top500 = Array.isArray(top) ? top.length : top;
out.top_titles = Array.isArray(top) ? top.map((e) => ({
  t: String(e.title || "").slice(0, 90), v: Math.round(e.volume24hr || 0),
  tags: (e.tags || []).map((x) => x.slug).slice(0, 6),
})).slice(0, 500) : [];
out.tags_counter = {};
if (Array.isArray(top)) for (const e of top) for (const t of e.tags || []) out.tags_counter[t.slug] = (out.tags_counter[t.slug] || 0) + 1;
for (const slug of ["economy", "economics", "macro", "trade", "tariffs", "energy", "oil", "fed", "inflation", "geopolitics", "politics", "world"]) {
  const r = await get(`${G}/events?closed=false&active=true&archived=false&limit=50&order=volume24hr&ascending=false&tag_slug=${slug}`);
  out["tag_" + slug] = Array.isArray(r) ? { len: r.length, titles: r.slice(0, 12).map((e) => [String(e.title || "").slice(0, 80), Math.round(e.volume24hr || 0)]) } : r;
}
const ps = await get(`${G}/public-search?q=tariff&limit_per_type=5`);
out.search_tariff = JSON.stringify(ps).slice(0, 1200);
const off = await get(`${G}/events?closed=false&active=true&archived=false&limit=500&offset=500&order=volume24hr&ascending=false`);
out.offset500 = Array.isArray(off) ? { len: off.length, first: off[0]?.title, last: off[off.length - 1]?.title, lastVol: off[off.length - 1]?.volume24hr } : off;
writeFileSync("diag.json", JSON.stringify(out));
console.log("diag written", Object.keys(out).length);
