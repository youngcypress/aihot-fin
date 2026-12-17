// Polymarket 采集的纯函数真源：server.ts（在线直连）与 scripts/collect-polymarket.mjs
// （GitHub Actions 海外 runner → pm-data 分支静态 JSON，服务器经 raw.githubusercontent 拉取）
// 共用本文件，改口径只改这里。
export type Outcome = { label: string; probability: number | null; change24h: number | null };
export type EventOut = {
  id: string;
  title: string;
  category: string;
  endDate: string | null;
  volume24hr: number;
  partition: boolean;
  outcomes: Outcome[];
};

export const CAP = 30;
export const MIN_VOL_24H = 3000;
export const MIN_VOLUME = 50_000;

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** gamma 对大响应（limit 高）会把数组字段 JSON 字符串化：outcomes/outcomePrices 兼容两种形态 */
export const asArray = (v: unknown): unknown[] => {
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

/** gamma event → 页面卡片（任意≥2档位的市场都收；只取第一个有效 market 作主盘；标题保留原文） */
export function normalize(ev: Record<string, unknown>): EventOut | null {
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

/** raw gamma 数组 → 卡片列表：过滤 + 24h 排序 + 非体育优先分层 */
export function toEvents(raw: Record<string, unknown>[]): { generatedAt: string; events: EventOut[] } {
  const events = raw
    .map(normalize)
    .filter((e): e is EventOut => e !== null)
    .sort((a, b) => b.volume24hr - a.volume24hr);
  // 24h 成交排序下体育赛事会霸榜：非体育（宏观/政治/经济）优先，体育截 10 条垫后
  const isSport = (e: EventOut) => e.category === "sports";
  const main = events.filter((e) => !isSport(e)).slice(0, CAP - 10);
  const sports = events.filter(isSport).slice(0, CAP - main.length);
  return { generatedAt: new Date().toISOString(), events: [...main, ...sports] };
}

export const GAMMA_URL =
  "https://gamma-api.polymarket.com/events?closed=false&active=true&archived=false" +
  "&limit=100&order=volume24hr&ascending=false";

/** pm-data 分支上的静态产物（GitHub Actions 每 30 分钟采集；服务器可直连 raw.githubusercontent） */
export const STATIC_URL =
  "https://raw.githubusercontent.com/youngcypress/aihot-fin/pm-data/polymarket.json";

/** 在线拉取 gamma（GitHub Actions / 本地开发；生产被墙，由 fetchRaw 竞速补位） */
export async function fetchGamma(): Promise<{ generatedAt: string; events: EventOut[] }> {
  const res = await fetch(GAMMA_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`gamma-api ${res.status}`);
  return toEvents((await res.json()) as Record<string, unknown>[]);
}

/** 拉静态产物（生产主源；分支未建时 404 抛错，由调用方与 gamma 竞速） */
export async function fetchRaw(): Promise<{ generatedAt: string; events: EventOut[] }> {
  const res = await fetch(STATIC_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`pm-data ${res.status}`);
  const d = (await res.json()) as { generatedAt?: string; events?: EventOut[] };
  if (!Array.isArray(d.events) || !d.events.length) throw new Error("pm-data empty");
  return { generatedAt: d.generatedAt || new Date().toISOString(), events: d.events };
}
