"use server";

import { revalidatePath } from "next/cache";
import { requirePatientAccess } from "@/lib/auth/guards";
import { dbErrorMessage, type ActionState } from "@/lib/actions";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Runs the reminder engine now for the caller's own clinic (it also runs daily at 8:00 AM). */
export async function generateReminders(): Promise<ActionState> {
  await requirePatientAccess();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_my_reminders");
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/dashboard/reminders");
  const n = Number(data ?? 0);
  return { ok: true, message: n ? `${n} new reminder${n === 1 ? "" : "s"}.` : "No new reminders. You are up to date." };
}

export async function setReminderStatus(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePatientAccess();
  const id = text(fd, "reminder_id");
  const status = text(fd, "status");
  if (!UUID.test(id) || !["pending", "sent", "skipped"].includes(status)) return { error: "Reminder not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("reminders").update({ status }).eq("id", id).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Reminder not found." };
  revalidatePath("/dashboard/reminders");
  return { ok: true };
}
