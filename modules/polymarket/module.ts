// Polymarket 预测市场页：服务端拉 gamma-api（24h 成交额排序），页面 /polymarket。
import { defineModule } from "@aihot/contracts/modules";

export default defineModule({
  name: "polymarket",
  pages: [{ path: "polymarket", file: "web/routes/polymarket.tsx" }],
  apiPaths: [/^\/api\/modules\/polymarket\//],
});
