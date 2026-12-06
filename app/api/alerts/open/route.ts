import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Open danger alerts for the signed-in user's clinic (RLS decides; other roles get 0). */

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ red: 0, orange: 0 }, { status: 401 });
  const { data } = await supabase.from("ai_alerts").select("severity").eq("status", "open").limit(200);
  const red = (data ?? []).filter((a) => a.severity === "red").length;
  return NextResponse.json({ red, orange: (data?.length ?? 0) - red }, { headers: { "Cache-Control": "no-store" } });
}
