import { TrendChart } from "@/components/charts/trend-chart";
import type { IncomeBar } from "@/lib/reports";

/** Income by day or month, split into billing and dispensary. */
export function IncomeChart({ bars, caption }: { bars: IncomeBar[]; caption: string }) {
  return (
    <TrendChart money caption={caption}
      data={bars.map((b) => ({ label: b.label, full: b.key, billing: b.billing, dispensary: b.dispensary }))}
      series={[
        { key: "billing", label: "Billing", color: "#1546b0", stack: "income" },
        { key: "dispensary", label: "Dispensary", color: "#0aa58f", stack: "income" },
      ]} />
  );
}
