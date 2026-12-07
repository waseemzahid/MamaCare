import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

/** Plays a doctor's recording, through a 5-minute signed URL. RLS + storage policies decide access. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: c } = await supabase.from("voice_clips").select("storage_path").eq("id", id).maybeSingle();
  const { data } = c ? await supabase.storage.from("voice-clips").createSignedUrl(c.storage_path, 300) : { data: null };
  if (!data) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
