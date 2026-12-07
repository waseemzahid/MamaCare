"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";

const TYPES = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"];

/** Records from the microphone and hands over one recording. Stops by itself at maxSeconds. */
export function Recorder({ label, maxSeconds, disabled, onDone }: { label: string; maxSeconds: number; disabled?: boolean; onDone: (audio: Blob) => void }) {
  const t = useT();
  const [seconds, setSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const cancelled = useRef(false);
  const recording = seconds != null;

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setSeconds((s) => (s == null ? s : s + 1)), 1000);
    return () => clearInterval(id);
  }, [recording]);
  useEffect(() => {
    if (seconds != null && seconds >= maxSeconds && rec.current?.state === "recording") rec.current.stop();
  }, [seconds, maxSeconds]);
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true; // left the page: throw the recording away and free the microphone
      if (rec.current?.state === "recording") rec.current.stop();
    };
  }, []);

  async function start() {
    setError(null);
    const type = typeof MediaRecorder === "undefined" ? undefined : TYPES.find((x) => MediaRecorder.isTypeSupported(x));
    if (!type || !navigator.mediaDevices) return setError("This browser cannot record. Use Chrome, Edge, Firefox or Safari.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true } });
    } catch {
      return setError("Allow the microphone for this site, then try again.");
    }
    if (cancelled.current) return stream.getTracks().forEach((x) => x.stop());
    const r = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      stream.getTracks().forEach((x) => x.stop());
      if (cancelled.current) return;
      setSeconds(null);
      onDone(new Blob(chunks, { type }));
    };
    rec.current = r;
    r.start();
    setSeconds(0);
  }

  const mmss = `${Math.floor((seconds ?? 0) / 60)}:${String((seconds ?? 0) % 60).padStart(2, "0")}`;
  return (
    <span className="flex flex-col gap-1">
      {recording ? (
        <Button type="button" variant="destructive" size="sm" className="w-fit rounded-full" onClick={() => rec.current?.stop()}>
          <Square className="size-4" /> {t("Stop")} <span className="font-mono" dir="ltr">{mmss}</span>
        </Button>
      ) : (
        <Button type="button" variant="outline" size="sm" className="w-fit rounded-full" disabled={disabled} onClick={start}>
          <Mic className="size-4" /> {t(label)}
        </Button>
      )}
      {error && <span className="text-xs font-medium text-destructive">{t(error)}</span>}
    </span>
  );
}

/** POST to one of our own /api/ai routes; always resolves to data or a message to show. */
export async function postAi<T>(url: string, body: FormData | object): Promise<{ data?: T; error?: string }> {
  try {
    const res = await fetch(url, body instanceof FormData
      ? { method: "POST", body }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    if (!res.ok || !json) return { error: json?.error ?? "Something went wrong. Please try again." };
    return { data: json as T };
  } catch {
    return { error: "No connection. Please try again." };
  }
}
