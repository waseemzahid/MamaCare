import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { connectionFor } from "@/lib/wa/connection";
import { sendAndLog, TEMPLATES } from "@/lib/wa/send";

/**
 * Daily (Vercel Cron, 9:00 AM Pakistan time): sends today's pending reminders
 * through each clinic's WhatsApp provider (Meta or WasenderAPI), only to
 * patients who opted in. Others stay on the free "Send on WhatsApp" button.
 * Authorization: Bearer CRON_SECRET (Vercel adds it).
 */
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const db = createAdminClient();
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10); // Asia/Karachi (UTC+5, no DST)
  const { data: clinics } = await db.from("clinics").select("id")
    .eq("status", "active").eq("wa_connected", true);

  let sent = 0, skipped = 0;
  for (const c of clinics ?? []) {
    const connection = await connectionFor(db, c.id);
    if (!connection) continue;
    const { data: due } = await db.from("reminders")
      .select("id, person_id, recipient_phone, message, persons!inner(whatsapp_opt_in)")
      .eq("clinic_id", c.id).eq("status", "pending").eq("remind_on", today)
      .not("recipient_phone", "is", null).eq("persons.whatsapp_opt_in", true).limit(500);
    for (const r of due ?? []) {
      const { count } = await db.from("messages").select("id", { count: "exact", head: true })
        .eq("clinic_id", c.id).eq("reminder_id", r.id);
      if (count) { skipped++; continue; } // already tried today
      const res = await sendAndLog(db, {
        clinicId: c.id, connection, to: r.recipient_phone!, personId: r.person_id,
        source: "reminder", reminderId: r.id, template: { name: TEMPLATES.reminder(), params: [r.message] },
      });
      if (res.status === "sent") {
        await db.from("reminders").update({ status: "sent" }).eq("id", r.id).eq("clinic_id", c.id);
        sent++;
      } else skipped++;
    }
  }
  return NextResponse.json({ ok: true, sent, skipped });
}
