// Polymarket 数据侧：服务端拉 gamma-api，5 分钟内存缓存，失败回退旧缓存（stale）。
// 口径借鉴 OpenFinLens collect-polymarket：24h成交≥$3000 或总量≥$50k 才收录，
// 按 volume24hr 降序取 30；互斥事件 = negRisk（概率不可相加的档位组合）。
import type { FastifyInstance } from "fastify";
import { defineServerModule } from "@aihot/backend/modules";

const TTL_MS = 5 * 60_000;
const CAP = 30;
const MIN_VOL_24H = 3000;
const MIN_VOLUME = 50_000;

type Outcome = { label: string; probability: number | null; change24h: number | null };
type EventOut = {
  id: string;
  title: string;
  category: string;
  endDate: string | null;
  volume24hr: number;
  partition: boolean;
  outcomes: Outcome[];
};

type Cache = { at: number; data: { generatedAt: string; events: EventOut[] } };
let cache: Cache | null = null;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** gamma 对大响应（limit 高）会把数组字段 JSON 字符串化：outcomes/outcomePrices 兼容两种形态 */
const asArray = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const p: unknown = JSON.parse(v);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** gamma event → 页面卡片（任意≥2档位的市场都收；头部多为体育赛事，不限 Yes/No；标题保留原文） */
function normalize(ev: Record<string, unknown>): EventOut | null {
  const volume24hr = num(ev.volume24hr);
  if (volume24hr < MIN_VOL_24H && num(ev.volume) < MIN_VOLUME) return null;
  const markets = Array.isArray(ev.markets) ? ev.markets : [];
  const outcomes: Outcome[] = [];
  // 只取第一个有效 market（主问题盘）：体育事件常有数百个衍生盘（让分/比分），
  // 平铺会把卡片灌满同类盘口；政治类多候选人的多档位同在主 market 内，不受影响。
  for (const m of markets as Array<Record<string, unknown>>) {
    const labels = asArray(m.outcomes);
    const prices = asArray(m.outcomePrices);
    if (labels.length < 2 || prices.length !== labels.length) continue;
    const q = String(m.question ?? "");
    for (let i = 0; i < labels.length; i++) {
      // oneDayPriceChange 是 market 级单值（主档位），只标在首个档位上
      const change = i === 0 && m.oneDayPriceChange != null ? num(m.oneDayPriceChange) * 100 : null;
      outcomes.push({
        label: labels.length > 2 && q ? `${q}: ${labels[i]}` : String(labels[i]),
        probability: prices[i] == null ? null : num(prices[i]),
        change24h: change,
      });
    }
    break;
  }
  if (!outcomes.length) return null;
  // 分类无 category 字段：体育看 tags[].slug==="sports" 或 teams 字段（gamma 实测 2026-12）
  const tags = asArray(ev.tags) as Array<{ slug?: unknown }>;
  const isSport = ev.teams != null || tags.some((t) => String(t?.slug) === "sports");
  return {
    id: String(ev.id ?? ev.slug ?? ""),
    title: String(ev.title ?? ""),
    category: isSport ? "sports" : "other",
    endDate: typeof ev.endDate === "string" ? ev.endDate.slice(0, 10) : null,
    volume24hr,
    partition: ev.negRisk === true,
    outcomes: outcomes.slice(0, 8),
  };
}

async function loadEvents() {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
  const url =
    "https://gamma-api.polymarket.com/events?closed=false&active=true&archived=false" +
    "&limit=100&order=volume24hr&ascending=false";
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`gamma-api ${res.status}`);
  const raw = (await res.json()) as Record<string, unknown>[];
  const events = raw
    .map(normalize)
    .filter((e): e is EventOut => e !== null)
    .sort((a, b) => b.volume24hr - a.volume24hr);
  // 24h 成交排序下体育赛事会霸榜：非体育（宏观/政治/经济）优先，体育截 10 条垫后
  const isSport = (e: EventOut) => e.category === "sports";
  const main = events.filter((e) => !isSport(e)).slice(0, CAP - 10);
  const sports = events.filter(isSport).slice(0, CAP - main.length);
  const data = { generatedAt: new Date().toISOString(), events: [...main, ...sports] };
  cache = { at: Date.now(), data };
  return data;
}

export default defineServerModule({
  name: "polymarket",
  http: (app: FastifyInstance) => {
    app.get("/api/modules/polymarket/events", async (_req, reply) => {
      try {
        const data = await loadEvents();
        reply.header("Cache-Control", "public, max-age=300");
        return data;
      } catch (err) {
        // 上游间歇不可达：回退旧缓存（不刷新时间戳，下次仍重试）；无缓存才 502
        if (cache) {
          reply.header("Cache-Control", "no-store");
          reply.header("X-Stale", "1");
          return cache.data;
        }
        app.log.warn({ err }, "polymarket fetch failed");
        return reply.code(502).send({ error: "polymarket unavailable" });
      }
    });
  },
});
