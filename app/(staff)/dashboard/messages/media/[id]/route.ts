import { NextResponse } from "next/server";
import { requireMessaging } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

/** Opens a file a patient sent, through a 5-minute signed URL. RLS + storage policies decide access. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireMessaging();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: m } = await supabase.from("message_media").select("storage_path").eq("id", id).maybeSingle();
  const { data } = m ? await supabase.storage.from("wa-media").createSignedUrl(m.storage_path, 300) : { data: null };
  if (!data) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
