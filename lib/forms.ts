"use client";

import { startTransition, type FormEvent } from "react";

/**
 * Submit handler for long forms: sends the form to a useActionState action without
 * React's automatic reset, so typed values stay when the server returns an error.
 * Pass `confirmText` to ask before sending.
 */
export function submitKeepingValues(action: (fd: FormData) => void, confirmText?: string) {
  return (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (confirmText && !window.confirm(confirmText)) return;
    const submitter = (ev.nativeEvent as SubmitEvent).submitter;
    const fd = new FormData(ev.currentTarget, submitter);
    startTransition(() => action(fd));
  };
}
