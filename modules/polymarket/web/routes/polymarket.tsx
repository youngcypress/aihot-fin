// /polymarket 预测市场：24h 成交额排序的事件卡片 + 概率条。
// 数据由本模块 server.ts 从 gamma-api 采集（服务端，浏览器不直连）。
import { useLoaderData } from "react-router";
import { loadOr404, pageHeaders } from "@aihot/web/lib/api.server";
import { pageReuse } from "@aihot/web/lib/page-reuse";
import { pageMeta } from "@aihot/web/lib/seo";
import { monthDayTime } from "@aihot/web/lib/format";
import type { Screen } from "@aihot/web/components/shell/screens";
import { EmptyState } from "@aihot/web/components/ui/Page";

export const handle: Screen = { name: "预测市场" };
export { pageHeaders as headers };
export const { clientLoader, shouldRevalidate } = pageReuse<typeof loader>();

type Outcome = { label: string; probability: number | null; change24h: number | null };
type PmEvent = {
  id: string;
  title: string;
  category: string;
  endDate: string | null;
  volume24hr: number;
  partition: boolean;
  outcomes: Outcome[];
};
type PmData = { generatedAt: string; events: PmEvent[] };

export async function loader({ request }: { request: Request }) {
  return loadOr404<PmData>("/api/modules/polymarket/events", { signal: request.signal });
}

export function meta({ loaderData }: { loaderData?: PmData }) {
  const events = loaderData?.events ?? [];
  const lead = events.length ? `24 小时成交最高的市场：${events.slice(0, 3).map((e) => e.title).join("；")}。` : "";
  return pageMeta({
    title: "预测市场",
    description: `Polymarket 预测市场隐含概率，按 24 小时成交额排序。${lead}`,
    path: "/polymarket",
  });
}

const usd = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`;

function EventCard({ ev }: { ev: PmEvent }) {
  return (
    <article className="card flex flex-col gap-3 p-4">
      <header className="flex items-start justify-between gap-2">
        <h2 className="text-[14px] font-semibold leading-5 text-ink">{ev.title}</h2>
        <span className="shrink-0 rounded-full bg-bg-sunk px-2 py-0.5 text-[11px] font-medium text-ink-3">
          24h {usd(ev.volume24hr)}
        </span>
      </header>
      {ev.partition ? (
        <span className="w-fit rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-700">
          互斥档位 · 概率不可相加
        </span>
      ) : null}
      <div className="flex flex-col gap-2.5">
        {ev.outcomes.map((o, i) => (
          <div key={i}>
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="truncate text-ink-2">{o.label}</span>
              <span className="num shrink-0 font-semibold text-ink">
                {o.probability == null ? "--" : `${(o.probability * 100).toFixed(1)}%`}
                {o.change24h != null && Math.abs(o.change24h) >= 0.1 ? (
                  <span className={o.change24h >= 0 ? "ml-1 text-red-600" : "ml-1 text-emerald-600"}>
                    {o.change24h >= 0 ? "+" : ""}
                    {o.change24h.toFixed(1)}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-sunk">
              <div
                className="h-full rounded-full bg-blue-500/80 transition-all"
                style={{ width: `${Math.max(0, Math.min(100, (o.probability ?? 0) * 100))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      {ev.endDate ? <footer className="text-[11px] text-ink-4">到期 {ev.endDate}</footer> : null}
    </article>
  );
}

export default function PolymarketPage() {
  const pm = useLoaderData() as PmData | undefined;
  const events = pm?.events ?? [];
  const main = events.filter((e) => e.category !== "sports");
  const sports = events.filter((e) => e.category === "sports");

  const section = (title: string, list: PmEvent[]) =>
    list.length ? (
      <section className="mt-5">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink-3">{title}</h2>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {list.map((ev) => (
            <EventCard key={ev.id} ev={ev} />
          ))}
        </div>
      </section>
    ) : null;

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 py-6">
      <h1 className="text-[24px] font-black tracking-tight text-ink">预测市场</h1>
      <p className="mt-1 text-[13px] leading-5 text-ink-3">
        Polymarket 隐含概率，按 24 小时成交额排序 · 互斥事件标「不可相加」 · 数据仅描述市场定价，不构成建议
        {pm?.generatedAt ? ` · 采集于 ${monthDayTime(pm.generatedAt)}` : ""}
      </p>

      {events.length === 0 ? (
        <div className="mt-8">
          <EmptyState title="暂无数据">预测市场数据暂时不可用，稍后刷新重试。</EmptyState>
        </div>
      ) : (
        <>
          {section("宏观 · 政治 · 经济", main)}
          {section("体育及其他", sports)}
        </>
      )}
    </div>
  );
}
