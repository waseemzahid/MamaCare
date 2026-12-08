"use client";

import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";

/**
 * Submit button for small server-action forms (sign out, language, status).
 * Shows a spinner at once and cannot be pressed twice. With several buttons in
 * one form, only the pressed one spins.
 */
export function PendingButton({ icon, children, name, value, ...props }: React.ComponentProps<"button"> & { icon?: React.ReactNode }) {
  const { pending, data } = useFormStatus();
  const mine = pending && (!name || data?.get(name) === value);
  return (
    <button type="submit" name={name} value={value} {...props} disabled={pending || props.disabled} aria-busy={mine || undefined}>
      {mine ? <LoaderCircle className="inline size-4 shrink-0 animate-spin" aria-hidden /> : icon}
      {mine && !icon ? null : children}
    </button>
  );
}
