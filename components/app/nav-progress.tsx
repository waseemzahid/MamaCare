"use client";

import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const GIVE_UP_MS = 10_000;
let target: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

const here = () => location.pathname + location.search;

function stop() {
  target = null;
  clearTimeout(timer);
  delete document.documentElement.dataset.navigating;
  document.querySelectorAll("[data-nav-pending]").forEach((el) => el.removeAttribute("data-nav-pending"));
}

function start(to: string, el: Element) {
  stop();
  target = to;
  document.documentElement.dataset.navigating = "";
  el.setAttribute("data-nav-pending", "");
  timer = setTimeout(stop, GIVE_UP_MS);
}

/**
 * Instant feedback for every link and filter. Next.js keeps the old screen
 * until the server has answered, so without this a click on a tab or a month
 * arrow looks ignored and people click again. The top bar (globals.css) shows
 * at once, and a second click on the same link does not start the trip over.
 */
export function NavProgress() {
  return (
    <>
      <div aria-hidden className="nav-progress" />
      <Suspense fallback={null}><Listener /></Suspense>
    </>
  );
}

function Listener() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => stop(), [pathname, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin || a.pathname.startsWith("/api/")) return;
      const to = a.pathname + a.search;
      if (to === here()) return stop();
      if (to === target) return e.preventDefault(); // already on the way
      start(to, a);
    };
    // Search boxes and filters marked data-nav (next/form).
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (!form.hasAttribute("data-nav")) return;
      const query = new URLSearchParams(new FormData(form) as unknown as Record<string, string>).toString();
      const to = new URL(form.action).pathname + (query ? `?${query}` : "");
      if (to !== here()) start(to, e.submitter ?? form);
    };
    document.documentElement.dataset.ready = "";
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    window.addEventListener("pageshow", stop);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("pageshow", stop);
    };
  }, []);
  return null;
}
