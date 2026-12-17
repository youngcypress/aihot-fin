// 预测市场的侧栏入口（内容组末尾）。页面在 web/routes/polymarket.tsx。
import { defineWebModule } from "@aihot/web/modules";
import { IconTrendUp } from "@aihot/web/components/icons";

export default defineWebModule({
  name: "polymarket",
  sidebar: {
    section: "内容",
    items: [{ to: "/polymarket", label: "预测市场", icon: IconTrendUp }],
  },
});
