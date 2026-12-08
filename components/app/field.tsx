"use client";

import { cn } from "cn";
import { PasswordInput } from "@/components/app/password-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/components/i18n/lang";

type FieldProps = React.ComponentProps<"input"> & {
  label: string;
  name: string;
  hint?: string;
  error?: string;
};

export function Field({ label, name, hint, error, className, placeholder, type, ...props }: FieldProps) {
  const t = useT();
  const id = props.id ?? `f-${name}`;
  const shared = { id, name, placeholder: placeholder ? t(placeholder) : undefined, "aria-invalid": error ? (true as const) : undefined };
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className="text-sm font-medium text-plum">{t(label)}</Label>
      {type === "password"
        ? <PasswordInput {...shared} {...props} />
        : <Input {...shared} type={type} className="h-11 bg-white text-base" {...props} />}
      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{t(hint)}</p> : null}
    </div>
  );
}

type SelectFieldProps = React.ComponentProps<"select"> & {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  hint?: string;
  error?: string;
};

export function SelectField({ label, name, options, hint, error, className, ...props }: SelectFieldProps) {
  const t = useT();
  const id = props.id ?? `f-${name}`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className="text-sm font-medium text-plum">{t(label)}</Label>
      <NativeSelect id={id} name={name} aria-invalid={error ? true : undefined} {...props}>
        {options.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
      </NativeSelect>
      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{t(hint)}</p> : null}
    </div>
  );
}

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-11 w-full appearance-none rounded-lg border border-input bg-white select-chevron ps-3 pe-9 text-base text-plum outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
