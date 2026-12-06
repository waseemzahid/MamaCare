"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Mail, Smartphone } from "lucide-react";
import { confirmAuthenticator } from "@/lib/auth/actions";
import { createClient } from "@/lib/supabase/client";
import { EmailCodeForm } from "@/components/auth/email-code-form";
import { useT } from "@/components/i18n/lang";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type EmailProps = { maskedEmail: string; waitSeconds: number; autoSend: boolean; sendFailed: boolean; allowRemember: boolean };

/** Step 2 of sign-in: the authenticator app, with the emailed code as a fallback. */
export function SecondStep({ email, startWithEmail }: { email: EmailProps; startWithEmail: boolean }) {
  const t = useT();
  const [mode, setMode] = useState<"app" | "email">(startWithEmail ? "email" : "app");
  return (
    <div className="flex flex-col gap-4">
      {mode === "app" ? <AuthenticatorForm allowRemember={email.allowRemember} /> : <EmailCodeForm {...email} />}
      <button type="button" onClick={() => setMode(mode === "app" ? "email" : "app")}
        className="inline-flex items-center justify-center gap-1.5 text-sm font-medium text-teal hover:underline">
        {mode === "app"
          ? <><Mail className="size-4" /> {t("Email me a code instead")}</>
          : <><Smartphone className="size-4" /> {t("Use my authenticator app instead")}</>}
      </button>
    </div>
  );
}

type Mode = "loading" | "enroll" | "verify" | "error";

/** Sets up a TOTP authenticator on first use, then checks its 6-digit code. */
function AuthenticatorForm({ allowRemember }: { allowRemember: boolean }) {
  const t = useT();
  const supabase = useMemo(() => createClient(), []);
  const started = useRef(false);
  const [mode, setMode] = useState<Mode>("loading");
  const [factorId, setFactorId] = useState("");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) {
        setMode("error");
        setError(t("Could not load your authenticator settings. Please sign in again."));
        return;
      }
      if (data.totp[0]) {
        setFactorId(data.totp[0].id);
        setMode("verify");
        return;
      }
      // Remove half-finished setups, then start a fresh one.
      for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `MamaCare ${new Date().toISOString()}`, issuer: "MamaCare PK" });
      if (enrolled.error) {
        setMode("error");
        setError(t("Could not start the authenticator setup. Please sign in again."));
        return;
      }
      setFactorId(enrolled.data.id);
      setQr(enrolled.data.totp.qr_code);
      setSecret(enrolled.data.totp.secret);
      setMode("enroll");
    })();
  }, [supabase, t]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
    if (error) {
      setBusy(false);
      setError(t("That code did not work. Check the time on your phone and try again."));
      return;
    }
    const r = await confirmAuthenticator(remember);
    if (r.error) {
      setBusy(false);
      setError(t(r.error));
      return;
    }
    // Full page load so the new session is used everywhere.
    window.location.assign(r.to ?? "/login");
  }

  if (mode === "loading") return <p className="text-sm text-ink-soft">{t("Loading…")}</p>;

  return (
    <div className="flex flex-col gap-4">
      {mode === "enroll" && (
        <div className="flex flex-col items-center gap-3 text-sm text-plum">
          <p>{t("First time: scan this QR code with an authenticator app (Google Authenticator, Microsoft Authenticator or similar), then enter the 6-digit code it shows.")}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL SVG from Supabase */}
          <img src={qr} alt={t("Authenticator QR code")} className="size-48 rounded-2xl bg-white p-3 ring-1 ring-border" />
          <p className="text-ink-soft">
            {t("Can't scan? Enter this key:")} <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs break-all text-plum" dir="ltr">{secret}</code>
          </p>
        </div>
      )}
      {mode === "verify" && <p className="text-sm text-ink-soft">{t("Open your authenticator app and enter the 6-digit code for MamaCare.")}</p>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {mode !== "error" && (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="totp">{t("6-digit code")}</Label>
            <Input id="totp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus
              value={code} onChange={(e) => setCode(e.target.value)} dir="ltr"
              className="h-12 bg-white text-center font-mono text-2xl tracking-[0.4em]" />
          </div>
          {allowRemember && (
            <label className="flex items-center gap-2 text-sm text-plum">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-teal" />
              {t("Remember this device for 30 days")}
            </label>
          )}
          <Button type="submit" size="lg" className="h-11 text-base" disabled={busy}>{busy ? t("Checking…") : t("Verify")}</Button>
        </form>
      )}
    </div>
  );
}
