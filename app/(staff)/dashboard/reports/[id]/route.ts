import { NextResponse } from "next/server";
import { requireClinicalAccess } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

/** Opens a report through a 5-minute signed URL. RLS + storage policies decide access. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireClinicalAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: report } = await supabase.from("reports").select("storage_path").eq("id", id).maybeSingle();
  if (!report) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await supabase.storage.from("reports").createSignedUrl(report.storage_path, 300);
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
