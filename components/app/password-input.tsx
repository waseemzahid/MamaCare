"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { useT } from "@/components/i18n/lang";

/** Password box with an eye button. Starts hidden; nothing about the value is stored. */
export function PasswordInput({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative" dir="ltr">
      <Input {...props} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        className={cn("h-11 bg-white pr-12 text-base [&::-ms-reveal]:hidden", className)} />
      <button type="button" onClick={() => setShown((s) => !s)} onMouseDown={(e) => e.preventDefault()}
        aria-label={t(shown ? "Hide password" : "Show password")} aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-ink-soft transition-colors hover:text-plum focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none">
        <Icon className="size-[1.1rem]" aria-hidden />
      </button>
    </div>
  );
}
