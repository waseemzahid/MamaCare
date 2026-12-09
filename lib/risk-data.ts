import "server-only";
import { gestationalAge, pkToday } from "@/lib/pregnancy";
import { donorsNeeded, riskFlags, suggestedLevel, type Flag, type RiskRow } from "@/lib/risk";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export type RiskListRow = RiskRow & {
  flags: Flag[];
  suggestion: "low" | "medium" | "high";
  ga: ReturnType<typeof gestationalAge> | null;
  donorsNeed: number;
  /** Doctor marked high, or a high flag: shown on the high-risk list. */
  isHigh: boolean;
};

/** Active pregnancies with their flags (RLS: clinical roles of this clinic only). */
export async function loadRiskRows(supabase: Client): Promise<{ rows: RiskListRow[]; error: boolean }> {
  const { data, error } = await supabase.rpc("risk_overview");
  const today = pkToday();
  const rows = ((data ?? []) as RiskRow[]).map((r) => {
    const flags = riskFlags(r, today);
    const suggestion = suggestedLevel(flags);
    const isHigh = r.risk_level === "high" || suggestion === "high";
    return {
      ...r, flags, suggestion, isHigh,
      ga: r.edd ? gestationalAge(r.edd, today) : null,
      donorsNeed: donorsNeeded(isHigh || r.c_sections > 0),
    };
  });
  return { rows, error: !!error };
}
