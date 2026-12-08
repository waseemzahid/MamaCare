"use client";

import { useActionState } from "react";
import { Plus } from "lucide-react";
import { addExpense, voidExpense } from "@/app/(staff)/dashboard/expenses/actions";
import { Field, SelectField } from "@/components/app/field";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";
import { EXPENSE_OPTIONS } from "@/lib/analytics";

export function AddExpenseForm({ today }: { today: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(addExpense, undefined);
  const e = state?.fieldErrors ?? {};
  const err = (k: string) => (e[k] ? t(e[k]) : undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <SelectField label="Category" name="category" options={EXPENSE_OPTIONS} defaultValue="salaries" error={err("category")} />
      <Field label="Amount (Rs)" name="amount" inputMode="numeric" required placeholder="12000" error={err("amount")} />
      <Field label="Date" name="spent_on" type="date" required defaultValue={today} max={today} error={err("spent_on")} />
      <Field label="Note (optional)" name="note" maxLength={300} error={err("note")} />
      <Button type="submit" disabled={pending} className="h-11 rounded-full text-base"><Plus className="size-4" /> {t(pending ? "Saving…" : "Add expense")}</Button>
      <p role="status" className={state?.error ? "text-sm font-medium text-danger" : "text-sm font-medium text-teal"}>
        {state?.error ? t(state.error) : state?.message ? t(state.message) : ""}
      </p>
    </form>
  );
}

export function VoidExpenseForm({ id }: { id: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(voidExpense, undefined);
  return (
    <details className="text-sm">
      <summary className="list-none rounded-full px-3 py-1 text-end font-medium text-ink-soft hover:text-danger">{t("Void")}</summary>
      <form action={action} className="mt-2 flex flex-wrap items-center justify-end gap-2">
        <input type="hidden" name="expense_id" value={id} />
        <input name="reason" required minLength={3} maxLength={300} aria-label={t("Reason")} placeholder={t("Reason")}
          className="h-9 w-40 rounded-lg border border-input bg-white px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
        <Button type="submit" variant="destructive" disabled={pending} className="h-9 rounded-full px-3">{t(pending ? "Saving…" : "Void expense")}</Button>
        {state?.error && <p className="w-full text-end text-xs text-danger">{t(state.error)}</p>}
      </form>
    </details>
  );
}
