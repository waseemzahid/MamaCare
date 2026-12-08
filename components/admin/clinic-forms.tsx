"use client";

import { useActionState, useState } from "react";
import { MailPlus, Pause, Play, Archive, TriangleAlert } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { PendingButton } from "@/components/app/pending-button";
import { InviteLinkCard } from "@/components/app/invite-link-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  resendOwnerInvite,
  setClinicStatus,
  updateClinic,
  updateSubscription,
  updateWhatsAppConnection,
} from "@/app/admin/(panel)/clinics/actions";
import { CLINIC_TYPE_OPTIONS, PLAN_OPTIONS, SUB_STATUS_OPTIONS } from "@/lib/labels";
import type { ActionState } from "@/lib/actions";

function Feedback({ state }: { state: ActionState }) {
  if (state?.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state?.ok && state.message) return <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>;
  return null;
}

type Clinic = {
  id: string; name: string; city: string; type: string; phone: string | null; whatsapp_number: string | null;
};

export function ClinicDetailsForm({ clinic, phone, whatsapp }: { clinic: Clinic; phone: string; whatsapp: string }) {
  const [state, action, pending] = useActionState(updateClinic, undefined);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="clinic_id" value={clinic.id} />
      <Feedback state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Clinic name" name="name" defaultValue={clinic.name} error={e.name} className="sm:col-span-2" />
        <Field label="City" name="city" defaultValue={clinic.city} error={e.city} />
        <SelectField label="Type" name="type" options={CLINIC_TYPE_OPTIONS} defaultValue={clinic.type} />
        <Field label="Phone" name="phone" defaultValue={phone} error={e.phone} />
        <Field label="WhatsApp number" name="whatsapp_number" defaultValue={whatsapp} error={e.whatsapp_number} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? "Saving…" : "Save details"}</Button>
      </div>
    </form>
  );
}

export function SubscriptionForm({
  clinicId, plan, status, pilotEndsAt, renewsAt, bundle, extraPrice,
}: { clinicId: string; plan: string; status: string; pilotEndsAt: string; renewsAt: string; bundle: number; extraPrice: number }) {
  const [state, action, pending] = useActionState(updateSubscription, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="clinic_id" value={clinicId} />
      <Feedback state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Plan" name="plan" options={PLAN_OPTIONS} defaultValue={plan} />
        <SelectField label="Status" name="sub_status" options={SUB_STATUS_OPTIONS} defaultValue={status} />
        <Field label="Pilot ends" name="pilot_ends_at" type="date" defaultValue={pilotEndsAt} />
        <Field label="Renews on" name="renews_at" type="date" defaultValue={renewsAt} />
        <Field label="WhatsApp messages per month" name="message_bundle" type="number" min={0} step={1} defaultValue={String(bundle)} hint="Included in the plan (message bundle)." />
        <Field label="Price per extra message (Rs)" name="message_extra_price_pkr" type="number" min={0} step="0.01" defaultValue={String(extraPrice)} hint="Charged above the bundle." />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? "Saving…" : "Save plan"}</Button>
      </div>
    </form>
  );
}

export function OwnerInvite({ clinicId, clinicName }: { clinicId: string; clinicName: string }) {
  const [state, action, pending] = useActionState(resendOwnerInvite, undefined);
  if (state?.ok && state.inviteLink) {
    return <InviteLinkCard link={state.inviteLink} name={state.inviteName ?? "the owner"} clinic={clinicName} phone={state.invitePhone} email={state.inviteEmail} emailed={state.inviteEmailed} />;
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="clinic_id" value={clinicId} />
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="h-10 w-fit rounded-full px-4">
        <MailPlus className="size-4" /> {pending ? "Creating link…" : "Create a new invite link"}
      </Button>
    </form>
  );
}

const STATUS_ACTIONS = {
  active: { label: "Reactivate clinic", icon: Play, confirm: "Reactivate this clinic? Its staff can sign in again.", className: "bg-teal text-white hover:bg-teal/90" },
  suspended: { label: "Suspend clinic", icon: Pause, confirm: "Suspend this clinic? Its staff will be signed out of all data immediately. Records are kept.", className: "bg-amber-soft text-amber-ink hover:bg-amber-soft/80" },
  offboarded: { label: "Offboard clinic", icon: Archive, confirm: "Offboard this clinic? Nobody from it can sign in. Records are kept, and only you can reverse this.", className: "bg-danger-soft text-danger hover:bg-danger-soft/80" },
} as const;

export function StatusActions({ clinicId, current }: { clinicId: string; current: string }) {
  const targets = (["active", "suspended", "offboarded"] as const).filter((s) => s !== current);
  return (
    <div className="flex flex-wrap gap-2">
      {targets.map((s) => {
        const a = STATUS_ACTIONS[s];
        const Icon = a.icon;
        return (
          <form key={s} action={setClinicStatus} onSubmit={(ev) => { if (!window.confirm(a.confirm)) ev.preventDefault(); }}>
            <input type="hidden" name="clinic_id" value={clinicId} />
            <input type="hidden" name="status" value={s} />
            <PendingButton icon={<Icon className="size-4" />} className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold ${a.className}`}>
              {a.label}
            </PendingButton>
          </form>
        );
      })}
    </div>
  );
}

export function WhatsAppConnectionForm({ clinicId, provider, phoneNumberId, wasenderSaved, wasenderAllowed, webhookUrl }: {
  clinicId: string; provider: "meta" | "wasender"; phoneNumberId: string;
  wasenderSaved: boolean; wasenderAllowed: boolean; webhookUrl: string;
}) {
  const [state, action, pending] = useActionState(updateWhatsAppConnection, undefined);
  const [choice, setChoice] = useState(provider);
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="clinic_id" value={clinicId} />
      <Feedback state={state} />
      <SelectField label="Provider" name="wa_provider" value={choice} error={e.wa_provider}
        onChange={(ev) => setChoice(ev.target.value as "meta" | "wasender")}
        options={[
          { value: "meta", label: "Meta WhatsApp Cloud API (official)" },
          { value: "wasender", label: "WasenderAPI (unofficial, pilot only)" },
        ]} />
      {choice === "meta" ? (
        <Field label="Meta Phone number ID" name="wa_phone_number_id" defaultValue={phoneNumberId} inputMode="numeric"
          placeholder="e.g. 106540352242922" error={e.wa_phone_number_id}
          hint="From Meta WhatsApp Manager > API setup. Messages to this number go to this clinic only. Leave empty to disconnect." />
      ) : (
        <>
          <input type="hidden" name="wa_phone_number_id" value={phoneNumberId} />
          <p className="flex items-start gap-2 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-ink">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>WasenderAPI links a normal WhatsApp number like WhatsApp Web. It is not an official Meta service: the number can be banned, and it needs legal sign-off before real patients. Use it for testing and the pilot only.</span>
          </p>
          {!wasenderAllowed && <Alert variant="destructive"><AlertDescription>WasenderAPI is switched off on this server (WASENDER_ENABLED, WA_SECRETS_KEY).</AlertDescription></Alert>}
          <Field label="Session API key" name="wasender_api_key" type="password" autoComplete="off" error={e.wasender_api_key}
            placeholder={wasenderSaved ? "Saved. Leave empty to keep it" : "From WasenderAPI > Sessions > API key"}
            hint="Stored encrypted. Never shown again." />
          <Field label="Webhook secret" name="wasender_webhook_secret" type="password" autoComplete="off" error={e.wasender_webhook_secret}
            placeholder={wasenderSaved ? "Saved. Leave empty to keep it" : "From the session's webhook settings"}
            hint="Generate it in the WasenderAPI session settings and paste it here." />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-plum">Webhook URL for this clinic</span>
            <code className="break-all rounded-xl bg-cream px-3 py-2 text-xs text-plum">{webhookUrl}</code>
            <span className="text-xs text-muted-foreground">Paste it in the WasenderAPI session settings and turn on the messages.received and messages.update events.</span>
          </div>
          {wasenderSaved && (
            <label className="flex items-center gap-2 text-sm text-plum">
              <input type="checkbox" name="wasender_clear" className="size-4" /> Remove the saved WasenderAPI keys (disconnect)
            </label>
          )}
        </>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">{pending ? "Saving…" : "Save connection"}</Button>
      </div>
    </form>
  );
}
