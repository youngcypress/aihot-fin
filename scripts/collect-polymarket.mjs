// Polymarket 静态产物采集（GitHub Actions 海外 runner 跑；口径真源 modules/polymarket/collect.ts）
// 用法: node scripts/collect-polymarket.mjs [输出文件=polymarket.json]
// 上一版输出文件若存在 → 复用其中文翻译（titleZh/labelZh）省免费接口配额。
// 太少事件=上游异常，exit 1 不发布（保留 pm-data 旧产物）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cacheFrom, fetchGamma } from "../modules/polymarket/collect.ts";

const out = process.argv[2] || "polymarket.json";
let prev = null;
try {
  if (existsSync(out)) prev = JSON.parse(readFileSync(out, "utf8"));
} catch {
  /* 旧产物损坏当无缓存 */
}
try {
  const data = await fetchGamma(cacheFrom(prev));
  if (data.events.length < 5) {
    console.error(`too few events: ${data.events.length}`);
    process.exit(1);
  }
  const cats = {};
  for (const e of data.events) cats[e.category] = (cats[e.category] || 0) + 1;
  writeFileSync(out, JSON.stringify(data));
  console.log(`ok: ${data.events.length} events ${JSON.stringify(cats)} -> ${out} (${data.generatedAt})`);
} catch (err) {
  console.error(String(err));
  process.exit(1);
}
