"use server";

import { revalidatePath } from "next/cache";
import { EXPENSE_LABEL } from "@/lib/analytics";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { requireClinicAdmin } from "@/lib/auth/guards";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const refresh = () => ["/dashboard/expenses", "/dashboard/analytics", "/dashboard"].forEach((p) => revalidatePath(p));

export async function addExpense(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const category = text(fd, "category");
  const amount = Number(text(fd, "amount").replace(/[,\s]/g, ""));
  const spentOn = text(fd, "spent_on");
  const note = text(fd, "note");
  const errors: Record<string, string> = {};
  if (!Object.hasOwn(EXPENSE_LABEL, category)) errors.category = "Choose a category.";
  if (!Number.isInteger(amount) || amount < 1 || amount > 100_000_000) errors.amount = "Whole rupees, e.g. 12000.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spentOn) || spentOn > pkToday()) errors.spent_on = "Choose today or an earlier date.";
  if (note.length > 300) errors.note = "Keep it under 300 characters.";
  if (Object.keys(errors).length) return { fieldErrors: errors };
  // RLS: Clinic Admin of a Pro clinic, own clinic only (clinic_id comes from the database).
  const { error } = await (await createClient()).from("expenses").insert({ category, amount, spent_on: spentOn, note: note || null });
  if (error) return { error: ruleErrorMessage(error) };
  refresh();
  return { ok: true, message: "Expense saved." };
}

export async function voidExpense(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const reason = text(fd, "reason");
  if (reason.length < 3 || reason.length > 300) return { error: "Write a short reason." };
  const { data, error } = await (await createClient()).from("expenses")
    .update({ voided: true, voided_reason: reason }).eq("id", text(fd, "expense_id")).select("id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Expense not found." };
  refresh();
  return { ok: true, message: "Expense voided." };
}
