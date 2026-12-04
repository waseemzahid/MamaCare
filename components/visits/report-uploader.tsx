"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Field, SelectField } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { createReport } from "@/app/(staff)/dashboard/visits/actions";
import { createClient } from "@/lib/supabase/client";
import { pkToday } from "@/lib/pregnancy";
import { REPORT_KIND_OPTIONS, REPORT_MAX_BYTES, REPORT_MIME } from "@/lib/visits";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

/** Uploads to the private bucket under <clinic_id>/<person_id>/ (storage policies enforce it), then saves the record. */
export function ReportUploader({ clinicId, personId, pregnancyId, visitId }: { clinicId: string; personId: string; pregnancyId?: string; visitId?: string }) {
  const [state, action, pending] = useActionState(createReport, undefined);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function onSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setError(null);
    const form = ev.currentTarget;
    const file = (form.elements.namedItem("file") as HTMLInputElement).files?.[0];
    if (!file) return setError("Choose a photo or PDF.");
    if (!REPORT_MIME.includes(file.type)) return setError("Use a JPG, PNG, WEBP photo or a PDF.");
    if (file.size > REPORT_MAX_BYTES) return setError("The file is larger than 10 MB.");
    setUploading(true);
    const path = `${clinicId}/${personId}/${crypto.randomUUID()}.${EXT[file.type]}`;
    const { error: upErr } = await createClient().storage.from("reports").upload(path, file, { contentType: file.type, upsert: false });
    setUploading(false);
    if (upErr) return setError("Upload failed. Check the connection and try again.");
    const fd = new FormData(form);
    fd.delete("file");
    fd.set("storage_path", path);
    fd.set("mime_type", file.type);
    fd.set("size_bytes", String(file.size));
    startTransition(() => action(fd));
    form.reset();
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-3 rounded-2xl bg-cream p-4 ring-1 ring-border">
      <input type="hidden" name="person_id" value={personId} />
      {pregnancyId && <input type="hidden" name="pregnancy_id" value={pregnancyId} />}
      {visitId && <input type="hidden" name="visit_id" value={visitId} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Report name" name="title" required placeholder="CBC, 20-week scan…" error={state?.fieldErrors?.title} />
        <SelectField label="Type" name="kind" options={REPORT_KIND_OPTIONS} defaultValue="lab" />
        <Field label="Report date" name="report_date" type="date" max={pkToday()} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="f-file" className="text-sm font-medium text-plum">Photo or PDF (max 10 MB)</label>
          <input id="f-file" name="file" type="file" accept={REPORT_MIME.join(",")} capture="environment"
            className="text-sm text-ink-soft file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-4 file:py-2 file:text-sm file:font-medium file:text-plum file:ring-1 file:ring-border" />
        </div>
      </div>
      {(error || state?.error) && <p className="text-sm font-medium text-destructive">{error ?? state?.error}</p>}
      {state?.ok && !error && <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal">{state.message}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={uploading || pending} className="rounded-full px-5">
          <Upload className="size-4" /> {uploading ? "Uploading…" : pending ? "Saving…" : "Upload report"}
        </Button>
      </div>
    </form>
  );
}
