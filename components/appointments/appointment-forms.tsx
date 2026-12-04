"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Field, SelectField } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { bookAppointment, setAppointmentStatus } from "@/app/(staff)/dashboard/appointments/actions";
import { NEXT_STATUS, PURPOSE_OPTIONS } from "@/lib/appointments";
import { pkToday } from "@/lib/pregnancy";
import { cn } from "cn";

export function BookAppointmentForm({
  patients, doctors, personId, defaultDate, compact = false,
}: {
  patients?: { id: string; label: string }[]; doctors: { id: string; name: string }[]; personId?: string; defaultDate?: string; compact?: boolean;
}) {
  const [walkIn, setWalkIn] = useState(false);
  const [state, action, pending] = useActionState(async (prev: Awaited<ReturnType<typeof bookAppointment>>, fd: FormData) => {
    const result = await bookAppointment(prev, fd);
    if (result?.ok) setWalkIn(false);
    return result;
  }, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  const today = pkToday();
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);

  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      {personId ? <input type="hidden" name="person_id" value={personId} /> : (
        <>
          <datalist id="appt-patients">{(patients ?? []).map((p) => <option key={p.id} value={p.label} />)}</datalist>
          <Field label="Patient" name="patient" list="appt-patients" placeholder="Type a name or P-0012" autoComplete="off" error={e.patient} />
        </>
      )}
      <label className="flex items-center gap-2 text-sm text-plum">
        <input type="checkbox" name="walk_in" checked={walkIn} onChange={(ev) => setWalkIn(ev.target.checked)} className="size-4 accent-teal" />
        Walk-in now (check in and give a token)
      </label>
      <div className={cn("grid gap-3", compact ? "grid-cols-2" : "sm:grid-cols-2")}>
        {!walkIn && <Field label="Date" name="scheduled_on" type="date" min={today} defaultValue={defaultDate ?? today} error={e.scheduled_on} />}
        {!walkIn && <Field label="Time (optional)" name="scheduled_time" type="time" error={e.scheduled_time} />}
        <SelectField label="Purpose" name="purpose" options={PURPOSE_OPTIONS} defaultValue="checkup" error={e.purpose} />
        <SelectField label="Doctor" name="doctor_id" options={[{ value: "", label: "Any doctor" }, ...doctors.map((d) => ({ value: d.id, label: d.name }))]} />
      </div>
      <Field label="Note (optional)" name="notes" placeholder="e.g. bring previous reports" error={e.notes} />
      {state?.error && <p className="text-sm font-medium text-destructive">{state.error}</p>}
      {state?.ok && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-semibold text-teal">{state.message}</p>}
      <Button type="submit" disabled={pending} className="rounded-full">{pending ? "Saving…" : walkIn ? "Check in" : "Book appointment"}</Button>
    </form>
  );
}

export function StatusButtons({ id, status }: { id: string; status: string }) {
  const [state, action, pending] = useActionState(setAppointmentStatus, undefined);
  const steps = NEXT_STATUS[status] ?? [];
  if (!steps.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {steps.map((s, i) => (
        <form key={s.to} action={action}>
          <input type="hidden" name="appointment_id" value={id} />
          <input type="hidden" name="to" value={s.to} />
          <Button type="submit" size="sm" variant={i === 0 ? "default" : "ghost"} disabled={pending} className="rounded-full">{s.label}</Button>
        </form>
      ))}
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </div>
  );
}
