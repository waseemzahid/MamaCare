import Link from "next/link";
import { Radio } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { T } from "@/components/i18n/lang";
import { DeliveryUpdateForm } from "@/components/postnatal/postnatal-forms";
import { STAGE_LABEL, type DeliveryStage } from "@/lib/postnatal";
import { createClient } from "@/lib/supabase/server";

const timeFmt = new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Live delivery updates (USP 7): fixed messages to the family members the
 * mother chose, while she is in labour and on the day after delivery.
 */
export async function DeliveryUpdatesPanel({ pregnancyId, mother, clinic }: {
  pregnancyId: string; mother: { id: string; full_name: string }; clinic: string;
}) {
  const supabase = await createClient();
  const [{ data: updates }, { data: consents }] = await Promise.all([
    supabase.from("delivery_updates").select("id, stage, created_at").eq("pregnancy_id", pregnancyId).order("created_at", { ascending: false }),
    supabase.from("consents").select("grantee_id").eq("person_id", mother.id).eq("scope", "delivery_updates").eq("granted", true),
  ]);
  const ids = (consents ?? []).map((c) => c.grantee_id as string);
  const { data: people } = ids.length
    ? await supabase.from("persons").select("id, full_name, phone").in("id", ids)
    : { data: [] as { id: string; full_name: string; phone: string | null }[] };
  const list = updates ?? [];
  // Readable by staff who handle WhatsApp; others simply see no delivery status.
  const { data: msgs } = list.length
    ? await supabase.from("messages").select("delivery_update_id, status").in("delivery_update_id", list.map((u) => u.id))
    : { data: [] as { delivery_update_id: string; status: string }[] };
  const sentBy = (id: string) => (msgs ?? []).filter((m) => m.delivery_update_id === id && ["sent", "delivered", "read"].includes(m.status)).length;

  return (
    <Panel
      title={<span className="flex items-center gap-2"><Radio className="size-5 text-terracotta" /> <T>Live delivery updates</T></span>}
      description="Short updates on WhatsApp for the family members she chose."
    >
      {(people ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>She has not chosen anyone to receive delivery updates.</T>{" "}
          <Link href={`/dashboard/patients/${mother.id}`} className="font-medium text-plum underline"><T>Record her consent on her profile</T></Link>
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-plum">
            <T>Goes to:</T> {(people ?? []).map((p) => `${p.full_name}${p.phone ? "" : " (no mobile)"}`).join(", ")}
          </p>
          <DeliveryUpdateForm pregnancyId={pregnancyId} mother={mother.full_name} clinic={clinic} sentStages={list.map((u) => u.stage as DeliveryStage)} />
        </div>
      )}
      {list.length > 0 && (
        <ul className="mt-5 flex flex-col divide-y divide-border border-t border-border">
          {list.map((u) => {
            const n = sentBy(u.id);
            return (
              <li key={u.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="font-medium text-plum"><T>{STAGE_LABEL[u.stage as DeliveryStage]}</T></span>
                <span className="flex items-center gap-2 text-ink-soft">
                  {n > 0 && <StatusChip tone="success">{`WhatsApp ✓ ${n}`}</StatusChip>}
                  {timeFmt.format(new Date(u.created_at))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
