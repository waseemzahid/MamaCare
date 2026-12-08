"use client";

import { useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { whatsappInviteUrl } from "@/lib/whatsapp";

/** Shows a one-time invite link once, with copy and WhatsApp share. */
export function InviteLinkCard({
  link,
  name,
  clinic,
  phone,
  email,
  emailed,
}: {
  link: string;
  name: string;
  clinic: string;
  phone?: string | null;
  email?: string;
  emailed?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-teal-soft p-5">
      <div>
        <p className="font-display text-lg font-semibold text-plum">Invite ready for {name}</p>
        <p className="text-sm text-ink-soft">
          Send this link to {name} only. It works once and expires in 24 hours. It is not saved anywhere.
        </p>
      </div>
      {email && (
        <p role="status" className={emailed ? "text-sm font-medium text-teal" : "rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-ink"}>
          {emailed ? `Emailed to ${email}. You can also share the link below.` : `The email to ${email} could not be sent. Share the link below instead.`}
        </p>
      )}
      <code className="block rounded-xl bg-white/80 px-3 py-2 font-mono text-xs break-all text-plum ring-1 ring-teal/20">{link}</code>
      <div className="flex flex-wrap gap-2">
        <a
          href={whatsappInviteUrl(link, name, clinic, phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1f8f4e] px-4 text-sm font-semibold text-white hover:bg-[#1a7a43]"
        >
          <MessageCircle className="size-4" /> Send on WhatsApp
        </a>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-plum ring-1 ring-border hover:bg-cream"
        >
          {copied ? <Check className="size-4 text-teal" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
