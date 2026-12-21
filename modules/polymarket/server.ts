// Polymarket 数据侧：生产服务器被墙连不上 gamma-api，读 Actions 采集的静态 JSON
// （pm-data 分支 → 服务器 cron 拉到 $AIHOT_DATA_DIR/polymarket.json）；本地开发无该文件时直连。
// 5 分钟内存缓存，失败回退旧缓存（stale）。口径见 collect.ts。
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { defineServerModule } from "@aihot/backend/modules";
import { fetchGamma, fetchRaw, type EventOut } from "./collect.ts";

const TTL_MS = 90_000; // 12-21：pm-data 循环采集，服务端 90s 缓存（Contents API 未鉴权 60次/h 限流内）
const STATIC_FILE = path.join(process.env.AIHOT_DATA_DIR || "/data", "polymarket.json");

type PmData = { generatedAt: string; events: EventOut[] };
type Cache = { at: number; data: PmData };
let cache: Cache | null = null;

async function loadStatic(): Promise<PmData | null> {
  try {
    const raw: unknown = JSON.parse(await readFile(STATIC_FILE, "utf8"));
    const d = raw as PmData;
    if (d && Array.isArray(d.events) && d.events.length) return d;
  } catch {
    /* 文件不存在/损坏 → 走直连 */
  }
  return null;
}

async function loadEvents(): Promise<PmData> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
  const stat = await loadStatic();
  if (stat) {
    cache = { at: Date.now(), data: stat };
    return stat;
  }
  // 竞速：本地 gamma 快先赢，生产 gamma 被墙由 raw.githubusercontent（pm-data 静态产物）赢
  const data = await Promise.any([fetchGamma(), fetchRaw()]);
  cache = { at: Date.now(), data };
  return data;
}

export default defineServerModule({
  name: "polymarket",
  http: (app: FastifyInstance) => {
    app.get("/api/modules/polymarket/events", async (_req, reply) => {
      try {
        const data = await loadEvents();
        reply.header("Cache-Control", "public, max-age=60");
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
