"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useT } from "@/components/i18n/lang";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Registers the service worker (production only). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}

/** "Install app" button, shown only when the browser offers installation (Android/Chrome/Edge). */
export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [event, setEvent] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEvent(e as InstallEvent); };
    const onInstalled = () => setEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if (!event) return null;
  return (
    <button
      type="button"
      onClick={async () => { await event.prompt(); await event.userChoice; setEvent(null); }}
      aria-label={t("Install app")}
      className="flex items-center gap-2 rounded-xl bg-sidebar-accent px-3 py-2 text-sm font-medium text-white hover:bg-sidebar-primary hover:text-sidebar-primary-foreground"
    >
      <Download className="size-4" />{compact ? null : <> {t("Install app")}</>}
    </button>
  );
}
