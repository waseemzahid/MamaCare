"use server";

import { revalidatePath } from "next/cache";
import { requireMessaging } from "@/lib/auth/guards";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";
import { sendAndLog } from "@/lib/wa/send";

/**
 * Staff reply in a WhatsApp conversation. The row is inserted through RLS, so
 * the database itself checks the clinic, the role and the 24-hour window. Then
 * the server sends it (secret key, filtered by this clinic) and stores the status.
 */
export async function sendReply(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireMessaging();
  const phone = text(fd, "phone");
  const body = text(fd, "body").slice(0, 4096);
  if (!/^\+[0-9]{8,15}$/.test(phone)) return { error: "Conversation not found." };
  if (!body) return { fieldErrors: { body: "Write a message." } };

  const supabase = await createClient();
  const { data: last } = await supabase.from("messages").select("person_id")
    .eq("phone", phone).not("person_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: row, error } = await supabase.from("messages")
    .insert({ phone, body, person_id: last?.person_id ?? null, direction: "out", source: "staff", status: "queued" })
    .select("id").single();
  if (error || !row) return { error: ruleErrorMessage(error) };

  const { data: clinic } = await supabase.from("clinics").select("wa_phone_number_id").eq("id", ctx.clinic.id).single();
  const res = await sendAndLog(createAdminClient(), {
    clinicId: ctx.clinic.id, phoneNumberId: clinic?.wa_phone_number_id ?? null, to: phone,
    personId: last?.person_id ?? null, source: "staff", text: body, existingId: row.id,
  });
  revalidatePath("/dashboard/messages");
  if (res.status === "not_configured") return { ok: true, message: "Saved. Not sent: this clinic's WhatsApp number is not connected yet." };
  if (res.status === "blocked") return { ok: true, message: "Saved. Not sent: test mode only sends to approved numbers." };
  if (res.status === "failed") return { error: "WhatsApp did not accept the message. Please try again or call the patient." };
  return { ok: true, message: "Sent." };
}
