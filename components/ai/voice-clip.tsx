"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { postAi, Recorder } from "@/components/ai/recorder";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";
import { removeVoiceClip } from "@/app/(staff)/dashboard/knowledge/actions";

/** The doctor's own recording for one answer: listen, record again, remove. */
export function VoiceClip({ purpose, entryId, clipId, isDoctor }: { purpose: "kb" | "danger" | "handoff"; entryId?: string; clipId?: string; isDoctor: boolean }) {
  const t = useT();
  const router = useRouter();
  const [draft, setDraft] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [state, remove, removing] = useActionState(removeVoiceClip, undefined);

  const drop = () => { if (draft) URL.revokeObjectURL(draft.url); setDraft(null); };
  const save = () => start(async () => {
    const fd = new FormData();
    fd.set("purpose", purpose);
    if (entryId) fd.set("kb_entry_id", entryId);
    fd.set("audio", draft!.blob);
    const r = await postAi("/api/ai/voice-clips", fd);
    setError(r.error ?? null);
    if (!r.error) { drop(); router.refresh(); }
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {draft ? (
          <>
            <audio controls src={draft.url} className="h-9 max-w-full" />
            <Button type="button" size="sm" className="rounded-full" disabled={busy} onClick={save}>{busy ? t("Saving…") : t("Save recording")}</Button>
            <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={busy} onClick={drop}>{t("Discard")}</Button>
          </>
        ) : (
          <>
            {clipId && <audio controls preload="none" src={`/dashboard/knowledge/voice/${clipId}`} className="h-9 max-w-full" />}
            {isDoctor && <Recorder label={clipId ? "Record again" : "Record in your voice"} maxSeconds={90} onDone={(blob) => { setError(null); setDraft({ blob, url: URL.createObjectURL(blob) }); }} />}
            {clipId && (
              <form action={remove}>
                <input type="hidden" name="id" value={clipId} />
                <Button type="submit" size="sm" variant="outline" className="rounded-full" disabled={removing}>{t("Remove recording")}</Button>
              </form>
            )}
            {!clipId && !isDoctor && <span className="text-xs text-ink-soft">{t("No recording yet. A doctor can add one.")}</span>}
          </>
        )}
      </div>
      {(error || state?.error) && <p className="text-xs font-medium text-destructive">{t(error ?? state?.error ?? "")}</p>}
    </div>
  );
}
