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

export const CAP = 72;          // 六类 × PER_CAT 上限
export const PER_CAT = 12;      // 每类最多条数（12-21：原来全局截断会被 election/geopolitics 占满）
export const MIN_VOL_24H = 3000;
export const MIN_VOLUME = 50_000;

/* ---- 分类：六类白名单，先后即优先级；标题正则优先，未命中再看 gamma 的细分 tag ----
 * 12-21：原来只拉 volume24hr top100 且只看标题 → 宏观/贸易/能源三类 0 条；
 * 现在多页 top500 + 按细分 tag 查询，tag 仅作标题未命中时的兜底（避免宽标签误挂）。 */
export const CAT_META: Record<string, { label: string; color: string }> = {
  central_bank: { label: "央行", color: "#5b8def" },
  macro: { label: "宏观", color: "#e0a83c" },
  trade: { label: "贸易", color: "#D97757" },
  geopolitics: { label: "地缘", color: "#8a93a6" },
  election: { label: "选举", color: "#b06ad4" },
  energy: { label: "能源", color: "#c97b4a" },
};
const CAT_RULES: Array<{ cat: string; re: RegExp }> = [
  { cat: "central_bank", re: /\b(fed|fomc|fed rates|federal reserve|jerome powell|powell|interest rates?|rate cuts?|rate hikes?|rate decision|monetary policy|ecb|european central bank|bank of japan|boj|boe|bank of england|pboc|people'?s bank of china|central bank|policy rate|reserve bank)\b/i },
  { cat: "macro", re: /\b(economy|economic policy|economics|economic growth|inflation|cpi|ppi|pce|jobs report|payrolls?|recession|gdp|unemployment|government shutdown|debt limit|debt ceiling|us debt|budget|tax cuts?|spending bill|treasury (yield|sector)|bond yields?|retail sales|industrial production|wage growth|housing starts|sovereign default|debt default)\b/i },
  { cat: "trade", re: /\b(tariffs?|tariff rate|trade war|trade policy|trade deal|trade agreement|trade talks|import dut|export ban|export dut|embargo|sanctions?|section 232|section 338|duty rate)\b/i },
  { cat: "geopolitics", re: /\b(geopolitics|geo politics|ukraine|russia|israel|israeli|iran|iranian|gaza|china|taiwan|north korea|korea|middle east|venezuela|cuba|cuban|nato|nuclear|war|ceasefire|military|defense|strait of hormuz|hormuz|blockade|invade|invasion)\b/i },
  { cat: "election", re: /\b(politics|us politics|elections?|elect|congress|midterms?|primaries?|senate|house|house of representatives|presidential|president|governor|mayor|prime minister|chancellor|referendum|ballot|primary|coalition|parliament|parliamentary|cabinet|press secretary|supreme court|justice|politician|vote)\b/i },
  { cat: "energy", re: /\b(oil|opec|crude|natural gas|energy|gasoline|brent|wti|pipeline|refinery|diesel|heating oil|iea|lng|spr|strategic petroleum|gas prices)\b/i },
];
const TAG_CAT: Array<{ cat: string; slugs: string[] }> = [
  { cat: "central_bank", slugs: ["fed", "fomc", "fed-rates", "federal-reserve", "central-bank", "ecb", "boj", "pboc", "interest-rates", "rate-cuts", "rate-hikes", "bank-of-japan", "bank-of-england"] },
  { cat: "macro", slugs: ["economy", "economics", "macro", "inflation", "cpi", "gdp", "unemployment", "recession", "jobs-report", "economic-policy", "pce"] },
  { cat: "trade", slugs: ["tariffs", "trade-war", "trade-deal", "trade-policy", "exports", "imports", "sanctions"] },
  { cat: "geopolitics", slugs: ["geopolitics", "ukraine", "russia", "israel", "iran", "china", "venezuela", "cuba", "middle-east", "nato", "ceasefire"] },
  { cat: "election", slugs: ["elections", "politics", "trump", "us-presidential-election", "global-elections", "world-elections", "main-election"] },
  { cat: "energy", slugs: ["oil", "energy", "crude-oil", "opec", "natural-gas", "gasoline", "wti", "brent"] },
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
  [/greenland/i, "格陵兰", 72.0, -40.0],
  [/venezuela|caracas|maduro|machado/i, "委内瑞拉", 10.48, -66.9],
  [/cuba|cuban|havana/i, "古巴", 23.11, -82.37],
  [/united states|u\.s\.|\bUS\b|usa|washington|white house|new york|california|texas|federal reserve|fomc|wall street|trump|republican|democrat|american|congress|senate/i, "美国", 38.895, -77.036],
  [/canada|ottawa|ontario|quebec/i, "加拿大", 45.42, -75.7],
  [/mexico/i, "墨西哥", 19.43, -99.13],
  [/brazil|brasilia/i, "巴西", -15.79, -47.88],
  [/argentina/i, "阿根廷", -34.6, -58.38],
  [/bolivia/i, "玻利维亚", -16.5, -68.15],
  [/ecuador/i, "厄瓜多尔", -0.18, -78.47],
  [/paraguay/i, "巴拉圭", -25.26, -57.58],
  [/uruguay/i, "乌拉圭", -34.9, -56.16],
  [/panama canal|panama/i, "巴拿马", 8.98, -79.52],
  [/guatemala/i, "危地马拉", 14.63, -90.51],
  [/honduras/i, "洪都拉斯", 14.07, -87.19],
  [/el salvador/i, "萨尔瓦多", 13.69, -89.22],
  [/nicaragua/i, "尼加拉瓜", 12.13, -86.25],
  [/costa rica/i, "哥斯达黎加", 9.93, -84.08],
  [/haiti/i, "海地", 18.59, -72.3],
  [/dominican republic/i, "多米尼加", 18.47, -69.9],
  [/jamaica/i, "牙买加", 18.0, -76.8],
  [/guyana/i, "圭亚那", 6.8, -58.16],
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

/** gamma event 的 tag：slug 集合 + 全部 slug/label 拼成的文本（地名/分类兜底用） */
function tagsOf(ev: Record<string, unknown>): { slugs: Set<string>; text: string } {
  const arr = Array.isArray(ev.tags) ? (ev.tags as Array<Record<string, unknown>>) : [];
  const slugs = new Set<string>();
  const parts: string[] = [];
  for (const t of arr) {
    const slug = String(t?.slug ?? "").toLowerCase();
    if (slug) slugs.add(slug);
    parts.push(slug, String(t?.label ?? ""));
  }
  return { slugs, text: parts.join(" ") };
}

function catOf(title: string, slugs: Set<string>): string | null {
  for (const r of CAT_RULES) if (r.re.test(title)) return r.cat;
  for (const tc of TAG_CAT) if (tc.slugs.some((s) => slugs.has(s))) return tc.cat;
  return null;
}

function placeOf(text: string): { country: string; lat: number; lng: number } | null {
  for (const [re, country, lat, lng] of PLACES) if (re.test(text)) return { country, lat, lng };
  return null;
}

/** 人名词组（首字母大写词组，如 "Marine Le Pen"）：按用户口径保留英文不翻 */
function isPersonName(s: string): boolean {
  const words = s.trim().split(/\s+/);
  return words.length >= 1 && words.length <= 5 &&
    words.every((w) => /^[A-ZÀ-Þ]/.test(w)) &&
    words.every((w) => w.length <= 24);
}

/** google 免费端点（OpenFinLens 同款备用通道；gtx client 无 key） */
async function translateGoogle(q: string): Promise<string | null> {
  try {
    const r = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) return null;
    const j = (await r.json()) as unknown;
    const parts =
      Array.isArray(j) && Array.isArray(j[0])
        ? (j[0] as Array<[string]>).map((x) => x?.[0] ?? "").join("")
        : "";
    return parts.trim() || null;
  } catch {
    return null;
  }
}

/** 免费翻译：mymemory 主 → google 备（OpenFinLens 同款双通道），各重试后仍失败返回 null 回退英文 */
async function translate(text: string): Promise<string | null> {
  const q = text.slice(0, 480);
  if (!q.trim() || isPersonName(q)) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|zh-CN`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (r.ok) {
        const j = (await r.json()) as { responseData?: { translatedText?: string } };
        const t = j?.responseData?.translatedText;
        if (typeof t === "string" && t.trim() && !/MYMEMORY WARNING/i.test(t)) return t;
      }
    } catch {
      /* 网络抖动重试 */
    }
    const g = await translateGoogle(q);
    if (g) return g;
    await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
  }
  return null;
}

/* 占位档位：Polymarket 给"还没人填的槽位"自动建市场（Person A…、Candidate N…），
   零成交零流动性或默认价 0.5，不是真实报价（原作者口径，防 rest 概率被撑爆） */
const PLACEHOLDER_RE =
  /^(person|list|candidate|option|field|group|slot|choice|name|tbd|n\/a|other|field a)\s*([a-z0-9]{1,3})?$/i;

/** gamma event → 卡片（原作者 parseEvent 口径）：
 *  遍历全部 markets，只认 Yes/No 二元盘，label=groupItemTitle（negRisk 子市场=候选人名），
 *  占位/零成交剔除，档位按概率降序截 6。 */
export function normalize(ev: Record<string, unknown>): EventOut | null {
  const volume24hr = num(ev.volume24hr);
  if (volume24hr < MIN_VOL_24H && num(ev.volume) < MIN_VOLUME) return null;
  const title = String(ev.title ?? "");
  if (!title) return null;
  if (BLACKLIST_RE.test(title) || BLACKLIST_CS_RE.test(title)) return null;
  if (POLITICAL_RISK_RE.test(title)) return null;
  const { slugs, text: tagText } = tagsOf(ev);
  const category = catOf(title, slugs);
  if (!category) return null; // 白名单口径：标题或细分 tag 命中类别才入榜

  const markets = Array.isArray(ev.markets) ? ev.markets : [];
  const outcomes: Outcome[] = [];
  for (const m of markets as Array<Record<string, unknown>>) {
    if (m.closed === true) continue;
    const labels = asArray(m.outcomes).map((x) => String(x).toLowerCase());
    if (labels.length !== 2 || labels[0] !== "yes" || labels[1] !== "no") continue;
    const prices = asArray(m.outcomePrices);
    const p = prices[0] == null ? NaN : num(prices[0]);
    if (!(p >= 0 && p <= 1)) continue; // 无报价=占位市场
    const label = String(m.groupItemTitle ?? "").trim() || "Yes";
    const mVol = num(m.volume24hr);
    const mLiq = num(m.liquidity);
    // 零成交零流动性的槽位即便有报价也是噪声（Polymarket 默认挂 0.5）
    if (!(mVol || mLiq) && (PLACEHOLDER_RE.test(label) || p === 0.5)) continue;
    outcomes.push({
      label,
      probability: p,
      change24h: m.oneDayPriceChange == null ? null : num(m.oneDayPriceChange) * 100,
    });
  }
  if (!outcomes.length) return null;
  outcomes.sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));

  const place = placeOf(title + " " + tagText);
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

/** 翻译缓存（上一轮产物里的 titleZh/labelZh 复用，避免 2 分钟一轮反复打免费翻译接口） */
export type TransCache = Map<string, string>;

export function cacheFrom(prev: { events?: EventOut[] } | null | undefined): TransCache {
  const m: TransCache = new Map();
  for (const e of prev?.events ?? []) {
    if (e.titleZh) m.set("t:" + e.title, e.titleZh);
    for (const o of e.outcomes ?? []) if (o.labelZh) m.set("l:" + o.label, o.labelZh);
  }
  return m;
}

/**
 * raw gamma 数组 → 榜单：过滤 + 分类分组（组内 24h 降序、区按组内最热降序）
 * + 中文翻译（标题/档位名，失败保留英文；cache 命中直接复用）。
 */
export async function toEvents(
  raw: Record<string, unknown>[],
  cache: TransCache = new Map(),
): Promise<{ generatedAt: string; events: EventOut[] }> {
  const events = raw
    .map(normalize)
    .filter((e): e is EventOut => e !== null)
    .sort((a, b) => b.volume24hr - a.volume24hr);

  // 先按类别分组、每类取成交量前 PER_CAT 条，再翻译（省翻译调用，且各类都不会被挤掉）
  const groups = new Map<string, EventOut[]>();
  for (const e of events) {
    const g = groups.get(e.category);
    if (g) g.push(e);
    else groups.set(e.category, [e]);
  }
  const ordered = [...groups.entries()]
    .sort((a, b) => Math.max(...b[1].map((x) => x.volume24hr)) - Math.max(...a[1].map((x) => x.volume24hr)))
    .flatMap(([, list]) => list.slice(0, PER_CAT));

  const tr = async (prefix: string, text: string): Promise<string | null> => {
    const key = prefix + text;
    const hit = cache.get(key);
    if (hit) return hit;
    const t = await translate(text);
    if (t) cache.set(key, t);
    return t;
  };

  // 翻译：逐条串行太慢 → 并发 6 路；mymemory 免费档限速友好
  const queue = [...ordered];
  const workers = Array.from({ length: 6 }, async () => {
    for (;;) {
      const e = queue.shift();
      if (!e) return;
      e.titleZh = (await tr("t:", e.title)) ?? undefined;
      for (const o of e.outcomes) o.labelZh = (await tr("l:", o.label)) ?? undefined;
    }
  });
  await Promise.all(workers);

  return { generatedAt: new Date().toISOString(), events: ordered };
}

export const GAMMA_BASE = "https://gamma-api.polymarket.com";
const GAMMA_FILTER = "closed=false&active=true&archived=false&order=volume24hr&ascending=false";
/** 细分 tag 查询（12-21）：top 榜被体育/crypto 占满，宏观/贸易/能源要单独按 tag 捞 */
const TAG_QUERIES = ["economy", "economics", "macro", "tariffs", "trade", "oil", "energy", "fed", "inflation", "geopolitics", "politics", "elections"];
const TOP_PAGES = 5;

/** gamma 候选查询集合：成交量前 500（每页100×5）+ 12 个细分 tag 各前 50 */
export function gammaUrls(): string[] {
  const urls: string[] = [];
  for (let p = 0; p < TOP_PAGES; p++) urls.push(`${GAMMA_BASE}/events?${GAMMA_FILTER}&limit=100&offset=${p * 100}`);
  for (const slug of TAG_QUERIES) urls.push(`${GAMMA_BASE}/events?${GAMMA_FILTER}&limit=50&tag_slug=${slug}`);
  return urls;
}

/** 并发拉全部候选查询并按 event id 去重；全部失败才抛错 */
export async function fetchGammaRaw(): Promise<Record<string, unknown>[]> {
  const rs = await Promise.allSettled(
    gammaUrls().map(async (u) => {
      const res = await fetch(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`gamma-api ${res.status}`);
      return (await res.json()) as Record<string, unknown>[];
    }),
  );
  const seen = new Map<string, Record<string, unknown>>();
  let ok = 0;
  for (const r of rs) {
    if (r.status !== "fulfilled" || !Array.isArray(r.value)) continue;
    ok++;
    for (const ev of r.value) {
      const id = String(ev?.id ?? ev?.slug ?? "");
      if (id && !seen.has(id)) seen.set(id, ev);
    }
  }
  if (!ok) throw new Error("gamma-api 全部查询失败");
  return [...seen.values()];
}

/** pm-data 分支上的静态产物（GitHub Actions 循环采集；服务器可直连 raw.githubusercontent） */
export const STATIC_URL =
  "https://raw.githubusercontent.com/youngcypress/aihot-fin/pm-data/polymarket.json";

/** 在线拉取 gamma（GitHub Actions / 本地开发；生产被墙，由 fetchRaw 竞速补位） */
export async function fetchGamma(cache: TransCache = new Map()): Promise<{ generatedAt: string; events: EventOut[] }> {
  return toEvents(await fetchGammaRaw(), cache);
}

/** 拉静态产物（生产主源；raw 在国内服务器时通时断 → 与 GitHub Contents API 竞速，任一成功即用） */
export async function fetchRaw(): Promise<{ generatedAt: string; events: EventOut[] }> {
  const parse = async (u: string, headers: Record<string, string>): Promise<{ generatedAt: string; events: EventOut[] }> => {
    const res = await fetch(u, { headers, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`pm-data ${res.status}`);
    const d = (await res.json()) as { generatedAt?: string; events?: EventOut[] };
    if (!Array.isArray(d.events) || !d.events.length) throw new Error("pm-data empty");
    return { generatedAt: d.generatedAt || new Date().toISOString(), events: d.events };
  };
  const apiHeaders: Record<string, string> = { accept: "application/vnd.github.raw" };
  if (process.env.GITHUB_TOKEN) apiHeaders.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return Promise.any([
    parse(STATIC_URL, { accept: "application/json" }),
    parse(API_URL, apiHeaders),
  ]);
}

/** GitHub Contents API 同文件（raw.githubusercontent 被墙/抖动时的兜底，60次/h 未鉴权） */
export const API_URL =
  "https://api.github.com/repos/youngcypress/aihot-fin/contents/polymarket.json?ref=pm-data";
