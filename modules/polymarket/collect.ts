// Polymarket 采集的纯函数真源：server.ts（在线直连）与 scripts/collect-polymarket.mjs
// （GitHub Actions 海外 runner → pm-data 分支静态 JSON，服务器经 raw.githubusercontent 拉取）
// 共用本文件，改口径只改这里。
//
// 分类/黑名单/政治风险闸门/地名表移植自 OpenFinLens（MIT）polymarket.js + collect-events.mjs：
// 标题必须命中六类之一才入榜（白名单口径），体育/crypto/娱乐黑名单一票否决，
// 涉中国主权/台湾的预测一律不收录。
export type Outcome = { label: string; labelZh?: string; probability: number | null; change24h: number | null };
export type EventOut = {
  id: string;
  title: string;
  titleZh?: string;
  category: string;
  country?: string;
  lat?: number;
  lng?: number;
  endDate: string | null;
  volume24hr: number;
  partition: boolean;
  outcomes: Outcome[];
};

export const CAP = 30;
export const MIN_VOL_24H = 3000;
export const MIN_VOLUME = 50_000;

/* ---- 分类：六类白名单，先后即优先级；判定只看标题（tag 宽标签会误挂） ---- */
export const CAT_META: Record<string, { label: string; color: string }> = {
  central_bank: { label: "央行", color: "#5b8def" },
  macro: { label: "宏观", color: "#e0a83c" },
  trade: { label: "贸易", color: "#D97757" },
  geopolitics: { label: "地缘", color: "#8a93a6" },
  election: { label: "选举", color: "#b06ad4" },
  energy: { label: "能源", color: "#c97b4a" },
};
const CAT_RULES: Array<{ cat: string; re: RegExp }> = [
  { cat: "central_bank", re: /\b(fed|fomc|fed rates|federal reserve|jerome powell|powell|interest rates?|rate cuts?|rate hikes?|rate decision|monetary policy|ecb|european central bank|bank of japan|pboc|people'?s bank of china|central bank|policy rate)\b/i },
  { cat: "macro", re: /\b(economy|economic policy|economics|inflation|cpi|jobs report|recession|gdp|unemployment|government shutdown|debt limit|debt ceiling|us debt|budget|tax cuts?|spending bill|treasury (yield|sector)|bond yields?)\b/i },
  { cat: "trade", re: /\b(tariffs?|trade war|trade policy|trade deal|import dut|exports?|export ban|embargo|sanctions?)\b/i },
  { cat: "geopolitics", re: /\b(geopolitics|geo politics|ukraine|russia|israel|israeli|iran|iranian|gaza|china|taiwan|north korea|korea|middle east|venezuela|nato|nuclear|war|ceasefire|military|defense|strait of hormuz|hormuz)\b/i },
  { cat: "election", re: /\b(politics|us politics|elections?|elect|congress|midterms?|primaries?|senate|house|house of representatives|presidential|president|governor|mayor|prime minister|chancellor|referendum|ballot|primary|coalition|parliament|parliamentary|cabinet|press secretary|supreme court|justice|politician|vote)\b/i },
  { cat: "energy", re: /\b(oil|opec|crude|natural gas|energy|gasoline|brent|wti|pipeline|refinery)\b/i },
];
const BLACKLIST_RE = /\b(nfl|nba|mlb|nhl|ufc|wwe|fifa|uefa|premier league|la liga|serie a|bundesliga|mls|cricket|formula 1|grand prix|nascar|olympics?|olympic|world cup|champions league|europa league|fa cup|copa america|grand slam|boxing|worlds|blast slam|esports?|e-?sports|dota 2?|valorant|counter-?strike|cs2|league of legends|lol|overwatch|rainbow six|rocket league|tennis|wimbledon|french open|australian open|super bowl|netflix show|stranger things|squid game|minecraft|grand theft auto|gta 6|album|box office|met gala|celebrit|kardashian|taylor swift|nobel prize|bitcoin|btc|ethereum|eth price|solana|xrp|dogecoin|memecoin|stablecoin|crypto|bitcoin price|aliens?|alien|ufo|extraterrestrial|tweets?|twitter|truth social|post on|posting on|posts? a (photo|video|statement)|time person of the year|pope|papa|rumor|dating|divorce|grammy|emmy|golden globe|eurovision|oscar|academy award|who will win the ball|ballon d'or)\b/i;
const BLACKLIST_CS_RE = /\bUS Open\b/;
/* 政治风险闸门：涉中国主权/领导人/台湾的预测一律不收录 */
const POLITICAL_RISK_RE = /\b(china.{0,24}invade.{0,16}taiwan|taiwan.{0,16}independ|xi jinping|taiwan strait|chinese invasion)\b/i;

/* ---- 地名表（移植 collect-events.mjs PLACES，顺序有讲究：中国排美国前、朝鲜排韩国前） ---- */
const PLACES: Array<[RegExp, string, number, number]> = [
  [/hong kong/i, "香港", 22.32, 114.17],
  [/taiwan|taipei/i, "台湾", 25.03, 121.57],
  [/ukraine|kyiv|kiev/i, "乌克兰", 50.45, 30.52],
  [/russia|moscow|kremlin|putin/i, "俄罗斯", 55.76, 37.62],
  [/israel|gaza|tel aviv|jerusalem/i, "以色列", 32.08, 34.78],
  [/iran|tehran/i, "伊朗", 35.69, 51.39],
  [/saudi|riyadh/i, "沙特", 24.71, 46.68],
  [/opec|vienna/i, "奥地利", 48.21, 16.37],
  [/china|chinese|beijing|shanghai|shenzhen|pboc|yuan|renminbi/i, "中国", 39.904, 116.407],
  [/united states|u\.s\.|washington|white house|new york|federal reserve|wall street/i, "美国", 38.895, -77.036],
  [/canada|ottawa/i, "加拿大", 45.42, -75.7],
  [/mexico/i, "墨西哥", 19.43, -99.13],
  [/brazil|brasilia/i, "巴西", -15.79, -47.88],
  [/argentina/i, "阿根廷", -34.6, -58.38],
  [/united kingdom|britain|british|london|boe|bank of england/i, "英国", 51.51, -0.13],
  [/france|french|paris/i, "法国", 48.86, 2.35],
  [/germany|berlin|bundesbank/i, "德国", 52.52, 13.4],
  [/european union|eurozone|brussels|ecb|european central bank|frankfurt/i, "欧元区", 50.11, 8.68],
  [/switzerland|swiss|davos/i, "瑞士", 46.94, 7.45],
  [/spain|madrid/i, "西班牙", 40.42, -3.7],
  [/italy|rome/i, "意大利", 41.9, 12.5],
  [/poland|warsaw/i, "波兰", 52.23, 21.01],
  [/turkey|ankara|istanbul/i, "土耳其", 39.93, 32.86],
  [/india|delhi|mumbai|reserve bank of india/i, "印度", 28.61, 77.21],
  [/japan|tokyo|bank of japan|boj/i, "日本", 35.68, 139.69],
  [/north korea|pyongyang/i, "朝鲜", 39.02, 125.75],
  [/south korea|seoul|korea/i, "韩国", 37.57, 126.98],
  [/australia|canberra|reserve bank of australia/i, "澳大利亚", -35.28, 149.13],
  [/singapore/i, "新加坡", 1.35, 103.82],
  [/indonesia|jakarta/i, "印度尼西亚", -6.21, 106.85],
  [/vietnam|hanoi/i, "越南", 21.03, 105.85],
  [/pakistan|islamabad/i, "巴基斯坦", 33.68, 73.05],
  [/nigeria|abuja/i, "尼日利亚", 9.06, 7.49],
  [/egypt|cairo/i, "埃及", 30.04, 31.24],
  [/south africa|pretoria|johannesburg/i, "南非", -25.75, 28.19],
  [/netherlands|amsterdam|dutch/i, "荷兰", 52.37, 4.9],
  [/sweden|stockholm|riksbank/i, "瑞典", 59.33, 18.07],
  [/norway|oslo/i, "挪威", 59.91, 10.75],
  [/denmark|copenhagen/i, "丹麦", 55.68, 12.57],
  [/finland|helsinki/i, "芬兰", 60.17, 24.94],
  [/portugal|lisbon/i, "葡萄牙", 38.72, -9.14],
  [/greece|athens/i, "希腊", 37.98, 23.73],
  [/hungary|budapest/i, "匈牙利", 47.5, 19.04],
  [/czech|prague/i, "捷克", 50.08, 14.44],
  [/romania|bucharest/i, "罗马尼亚", 44.43, 26.1],
  [/kazakhstan|astana/i, "哈萨克斯坦", 51.17, 71.43],
  [/uae|dubai|abu dhabi|emirates/i, "阿联酋", 24.47, 54.37],
  [/qatar|doha/i, "卡塔尔", 25.29, 51.53],
  [/thailand|bangkok/i, "泰国", 13.76, 100.5],
  [/malaysia|kuala lumpur/i, "马来西亚", 3.14, 101.69],
  [/philippines|manila/i, "菲律宾", 14.6, 120.98],
  [/new zealand|wellington/i, "新西兰", -41.29, 174.78],
  [/chile|santiago/i, "智利", -33.45, -70.67],
  [/colombia|bogota/i, "哥伦比亚", 4.71, -74.07],
  [/peru|lima/i, "秘鲁", -12.05, -77.04],
  [/kenya|nairobi/i, "肯尼亚", -1.29, 36.82],
];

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

function catOf(text: string): string | null {
  for (const r of CAT_RULES) if (r.re.test(text)) return r.cat;
  return null;
}

function placeOf(text: string): { country: string; lat: number; lng: number } | null {
  for (const [re, country, lat, lng] of PLACES) if (re.test(text)) return { country, lat, lng };
  return null;
}

/** 免费翻译通道（OpenFinLens 同款 mymemory）；失败返回 null，展示回退英文 */
async function translate(text: string): Promise<string | null> {
  const q = text.slice(0, 480);
  if (!q.trim()) return null;
  try {
    const r = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|zh-CN`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) return null;
    const j = (await r.json()) as { responseData?: { translatedText?: string } };
    const t = j?.responseData?.translatedText;
    return typeof t === "string" && t.trim() && !/MYMEMORY WARNING/i.test(t) ? t : null;
  } catch {
    return null;
  }
}

/** gamma event → 卡片：门槛 → 黑名单/政治风险 → 六类白名单（不命中丢弃）→ 主盘取档 */
export function normalize(ev: Record<string, unknown>): EventOut | null {
  const volume24hr = num(ev.volume24hr);
  if (volume24hr < MIN_VOL_24H && num(ev.volume) < MIN_VOLUME) return null;
  const title = String(ev.title ?? "");
  if (!title) return null;
  if (BLACKLIST_RE.test(title) || BLACKLIST_CS_RE.test(title)) return null;
  if (POLITICAL_RISK_RE.test(title)) return null;
  const category = catOf(title);
  if (!category) return null; // 白名单口径：标题必须命中类别才入榜

  const markets = Array.isArray(ev.markets) ? ev.markets : [];
  const outcomes: Outcome[] = [];
  // 只取第一个有效 market（主问题盘）：体育/衍生盘会灌满卡片；多候选人同在主 market 内
  for (const m of markets as Array<Record<string, unknown>>) {
    const labels = asArray(m.outcomes);
    const prices = asArray(m.outcomePrices);
    if (labels.length < 2 || prices.length !== labels.length) continue;
    const q = String(m.question ?? "");
    for (let i = 0; i < labels.length; i++) {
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

  const place = placeOf(title);
  return {
    id: String(ev.id ?? ev.slug ?? ""),
    title,
    category,
    ...(place ?? {}),
    endDate: typeof ev.endDate === "string" ? ev.endDate.slice(0, 10) : null,
    volume24hr,
    partition: ev.negRisk === true,
    outcomes: outcomes.slice(0, 6),
  };
}

/**
 * raw gamma 数组 → 榜单：过滤 + 分类分组（组内 24h 降序、区按组内最热降序）
 * + 中文翻译（标题/档位名，失败保留英文）。
 */
export async function toEvents(
  raw: Record<string, unknown>[],
): Promise<{ generatedAt: string; events: EventOut[] }> {
  const events = raw
    .map(normalize)
    .filter((e): e is EventOut => e !== null)
    .sort((a, b) => b.volume24hr - a.volume24hr)
    .slice(0, CAP * 2); // 翻译前多留余量，翻译不丢条

  // 翻译：逐条串行太慢 → 并发 6 路；mymemory 免费档限速友好
  const queue = [...events];
  const workers = Array.from({ length: 6 }, async () => {
    for (;;) {
      const e = queue.shift();
      if (!e) return;
      e.titleZh = (await translate(e.title)) ?? undefined;
      for (const o of e.outcomes) o.labelZh = (await translate(o.label)) ?? undefined;
    }
  });
  await Promise.all(workers);

  // 分区排序：区按组内最热 24h 降序（groupByCategory 口径），区内已按 24h 降序
  const groups = new Map<string, EventOut[]>();
  for (const e of events) {
    const g = groups.get(e.category);
    if (g) g.push(e);
    else groups.set(e.category, [e]);
  }
  const ordered = [...groups.entries()]
    .sort((a, b) => Math.max(...b[1].map((x) => x.volume24hr)) - Math.max(...a[1].map((x) => x.volume24hr)))
    .flatMap(([, list]) => list)
    .slice(0, CAP);
  return { generatedAt: new Date().toISOString(), events: ordered };
}

export const GAMMA_URL =
  "https://gamma-api.polymarket.com/events?closed=false&active=true&archived=false" +
  "&limit=200&order=volume24hr&ascending=false";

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
