// Polymarket 静态产物采集（GitHub Actions 海外 runner 跑；口径真源 modules/polymarket/collect.ts）
// 用法: node scripts/collect-polymarket.mjs [输出文件=polymarket.json]
// 太少事件=上游异常，exit 1 不发布（保留 pm-data 旧产物）。
import { writeFileSync } from "node:fs";
import { fetchGamma } from "../modules/polymarket/collect.ts";

const out = process.argv[2] || "polymarket.json";
try {
  const data = await fetchGamma();
  if (data.events.length < 5) {
    console.error(`too few events: ${data.events.length}`);
    process.exit(1);
  }
  writeFileSync(out, JSON.stringify(data));
  console.log(`ok: ${data.events.length} events -> ${out} (${data.generatedAt})`);
} catch (err) {
  console.error(String(err));
  process.exit(1);
}
