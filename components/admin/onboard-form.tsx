"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { InviteLinkCard } from "@/components/app/invite-link-card";
import { Panel } from "@/components/app/panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { onboardClinic } from "@/app/admin/(panel)/clinics/actions";
import { CLINIC_TYPE_OPTIONS, PLAN_OPTIONS, SUB_STATUS_OPTIONS } from "@/lib/labels";

export function OnboardForm({ defaultPilotEnd }: { defaultPilotEnd: string }) {
  const [state, action, pending] = useActionState(onboardClinic, undefined);
  const e = state?.fieldErrors ?? {};

  if (state?.ok && state.inviteLink) {
    return (
      <div className="flex flex-col gap-5">
        <div className="surface p-6 ">
          <p className="text-xs font-semibold tracking-[0.14em] text-teal uppercase">Clinic onboarded</p>
          <p className="font-display text-2xl font-semibold text-plum">{state.message}</p>
          <p className="text-sm text-muted-foreground">Now send the owner their invite. They set their own password; every sign-in is confirmed with a code from an authenticator app.</p>
        </div>
        <InviteLinkCard link={state.inviteLink} name={state.inviteName ?? "the owner"} clinic={state.message?.replace(/ is ready\.$/, "") ?? "your clinic"} phone={state.invitePhone} email={state.inviteEmail} emailed={state.inviteEmailed} />
        <div className="flex gap-3">
          <Link href={`/admin/clinics/${state.id}`} className={buttonVariants({ variant: "outline", className: "h-10 rounded-full px-4" })}>
            Open clinic <ArrowRight className="size-4" />
          </Link>
          <Link href="/admin" className={buttonVariants({ variant: "ghost", className: "h-10 rounded-full px-4" })}>Back to clinics</Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-6">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Panel title="Clinic" description="How the clinic appears across MamaCare.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Clinic name" name="name" required placeholder="e.g. Dr. Sana's Clinic" error={e.name} className="sm:col-span-2" />
          <Field label="City" name="city" required placeholder="Lahore" error={e.city} />
          <SelectField label="Type" name="type" options={CLINIC_TYPE_OPTIONS} defaultValue="clinic" error={e.type} />
          <Field label="Phone" name="phone" inputMode="tel" placeholder="042 35550000" error={e.phone} />
          <Field label="WhatsApp number" name="whatsapp_number" inputMode="tel" placeholder="0300 1234567" hint="One number per clinic." error={e.whatsapp_number} />
        </div>
      </Panel>
      <Panel title="Plan" description="Pilot clinics are free for 2–3 months.">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Plan" name="plan" options={PLAN_OPTIONS} defaultValue="pro" error={e.plan} />
          <SelectField label="Status" name="sub_status" options={SUB_STATUS_OPTIONS} defaultValue="pilot" error={e.sub_status} />
          <Field label="Pilot ends" name="pilot_ends_at" type="date" defaultValue={defaultPilotEnd} />
          <Field label="Renews on" name="renews_at" type="date" hint="Leave empty during the pilot." />
        </div>
      </Panel>
      <Panel title="Clinic Admin (owner)" description="They receive a one-time invite link and set their own password. You never see it.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" name="admin_name" required placeholder="Dr. Sana Malik" error={e.admin_name} />
          <Field label="Email" name="admin_email" type="email" required placeholder="owner@clinic.pk" error={e.admin_email} />
        </div>
      </Panel>
      <div className="flex justify-end gap-3">
        <Link href="/admin" className={buttonVariants({ variant: "ghost", className: "h-11 rounded-full px-5" })}>Cancel</Link>
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6 text-base">
          {pending ? "Creating…" : "Create clinic and invite owner"}
        </Button>
      </div>
    </form>
  );
}
