"use server";

import { revalidatePath } from "next/cache";
import { requireMessaging } from "@/lib/auth/guards";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marks an open danger alert handled (RLS: own clinic; the trigger stamps who and when). */
export async function markAlertHandled(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireMessaging();
  const id = text(fd, "alert_id");
  const note = text(fd, "note").slice(0, 1000);
  if (!UUID.test(id)) return { error: "Alert not found." };
  if (note.length < 3) return { fieldErrors: { note: "Write what was done, e.g. \"Called her, coming to hospital\"." } };
  const supabase = await createClient();
  const { data, error } = await supabase.from("ai_alerts").update({ status: "handled", handled_note: note }).eq("id", id).select("id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Alert not found." };
  revalidatePath("/dashboard/alerts");
  revalidatePath("/dashboard");
  return { ok: true, message: "Marked as handled." };
}
