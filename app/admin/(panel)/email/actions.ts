"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { testEmail, trySendEmail } from "@/lib/email";
import type { ActionState } from "@/lib/actions";

/** Sends a test email to the Super Admin's own address (nobody else's). */
export async function sendTestEmail(): Promise<ActionState> {
  const me = await requirePlatformAdmin();
  if (!me.email) return { error: "Your account has no email address." };
  const ok = await trySendEmail(testEmail(me.email));
  revalidatePath("/admin/email");
  return ok
    ? { ok: true, message: `Accepted for ${me.email}. Check the inbox and the spam folder.` }
    : { error: "The test email was not sent. The reason is in the log below." };
}
