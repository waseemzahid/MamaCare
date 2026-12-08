"use client";

import { useActionState, useState } from "react";
import { UserPlus, Trash2, Link2 } from "lucide-react";
import { Field, NativeSelect, SelectField } from "@/components/app/field";
import { InviteLinkCard } from "@/components/app/invite-link-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { changeRole, inviteStaff, removeStaff, resendStaffInvite, setAlertWhatsapp } from "@/app/(staff)/dashboard/staff/actions";
import { ROLE_LABELS, STAFF_ROLES } from "@/lib/auth/roles";

const ROLE_OPTIONS = STAFF_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }));

export function InviteStaffForm({ clinicName }: { clinicName: string }) {
  const [state, action, pending] = useActionState(inviteStaff, undefined);
  const [key, setKey] = useState(0);
  const e = state?.fieldErrors ?? {};
  if (state?.ok && state.inviteLink) {
    return (
      <div className="flex flex-col gap-3">
        <InviteLinkCard link={state.inviteLink} name={state.inviteName ?? "them"} clinic={clinicName} email={state.inviteEmail} emailed={state.inviteEmailed} />
        <Button variant="outline" className="h-10 w-fit rounded-full px-4" onClick={() => { setKey(key + 1); window.location.reload(); }}>
          Invite someone else
        </Button>
      </div>
    );
  }
  return (
    <form key={key} action={action} className="flex flex-col gap-4">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Field label="Full name" name="name" required placeholder="Dr. Hina Raza" error={e.name} />
      <Field label="Email" name="email" type="email" required placeholder="hina@example.com" error={e.email} />
      <SelectField label="Role" name="role" options={ROLE_OPTIONS} defaultValue="receptionist" error={e.role}
        hint="Each sign-in is confirmed with a code sent to their email." />
      <Button type="submit" disabled={pending} className="h-11 rounded-full text-base">
        <UserPlus className="size-4" /> {pending ? "Creating invite…" : "Create invite link"}
      </Button>
    </form>
  );
}

export function RoleForm({ staffId, role }: { staffId: string; role: string }) {
  const [state, action, pending] = useActionState(changeRole, undefined);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="staff_id" value={staffId} />
      <NativeSelect name="role" defaultValue={role} className="h-9 w-44 text-sm" onChange={(ev) => ev.currentTarget.form?.requestSubmit()} disabled={pending}>
        {ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </NativeSelect>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

export function RowActions({ staffId, name, pending, clinicName }: { staffId: string; name: string; pending: boolean; clinicName: string }) {
  const [inviteState, inviteAction, inviting] = useActionState(resendStaffInvite, undefined);
  const [removeState, removeAction, removing] = useActionState(removeStaff, undefined);
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-1">
        {pending && (
          <form action={inviteAction}>
            <input type="hidden" name="staff_id" value={staffId} />
            <Button type="submit" variant="ghost" size="sm" disabled={inviting} title="New invite link">
              <Link2 className="size-4" /> {inviting ? "…" : "New link"}
            </Button>
          </form>
        )}
        <form action={removeAction} onSubmit={(ev) => { if (!window.confirm(`Remove ${name}? They will no longer be able to sign in. Their history stays in the audit log.`)) ev.preventDefault(); }}>
          <input type="hidden" name="staff_id" value={staffId} />
          <Button type="submit" variant="ghost" size="sm" disabled={removing} className="text-terracotta hover:bg-terracotta-soft hover:text-terracotta">
            <Trash2 className="size-4" /> Remove
          </Button>
        </form>
      </div>
      {(inviteState?.error || removeState?.error) && <p className="text-xs text-destructive">{inviteState?.error ?? removeState?.error}</p>}
      {inviteState?.ok && inviteState.inviteLink && (
        <div className="w-full min-w-72 text-left"><InviteLinkCard link={inviteState.inviteLink} name={name} clinic={clinicName} email={inviteState.inviteEmail} emailed={inviteState.inviteEmailed} /></div>
      )}
    </div>
  );
}

/** Clinic Admin: which WhatsApp number gets red danger alerts for this staff member. */
export function AlertNumberForm({ staffId, value }: { staffId: string; value: string }) {
  const [state, action, pending] = useActionState(setAlertWhatsapp, undefined);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="staff_id" value={staffId} />
      <input name="alert_whatsapp" defaultValue={value} inputMode="tel" placeholder="Alert WhatsApp 0300…" aria-label="WhatsApp number for danger alerts"
        className="h-9 w-44 rounded-lg border border-input bg-white px-2.5 text-sm text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
      <Button type="submit" variant="outline" disabled={pending} className="h-9 rounded-full px-3 text-xs">Save</Button>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
      {state?.ok && <span className="text-xs text-teal">{state.message}</span>}
    </form>
  );
}
