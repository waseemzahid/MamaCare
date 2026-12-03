"use client";

import { useActionState } from "react";
import { Field } from "@/components/app/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { updateClinicContact } from "@/app/(staff)/dashboard/staff/actions";

export function ClinicContactForm({ phone, whatsapp }: { phone: string; whatsapp: string }) {
  const [state, action, pending] = useActionState(updateClinicContact, undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {state?.ok && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Clinic phone" name="phone" defaultValue={phone} inputMode="tel" placeholder="042 35550000" error={e.phone} />
        <Field label="WhatsApp number" name="whatsapp_number" defaultValue={whatsapp} inputMode="tel" placeholder="0300 1234567" error={e.whatsapp_number}
          hint="Shown to patients in reminders." />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? "Saving…" : "Save contact"}</Button>
      </div>
    </form>
  );
}
