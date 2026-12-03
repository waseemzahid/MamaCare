"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Mode = "loading" | "enroll" | "verify" | "error";

/** Enrols a TOTP authenticator on first use, then verifies a 6-digit code (AAL2). */
export function MfaForm({ redirectTo }: { redirectTo: string }) {
  const supabase = useMemo(() => createClient(), []);
  const started = useRef(false);
  const [mode, setMode] = useState<Mode>("loading");
  const [factorId, setFactorId] = useState("");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) {
        setMode("error");
        setError("Could not load your 2-step login settings. Please sign in again.");
        return;
      }
      const verified = data.totp[0];
      if (verified) {
        setFactorId(verified.id);
        setMode("verify");
        return;
      }
      // Remove half-finished enrolments, then start a fresh one.
      for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `MamaCare ${new Date().toISOString()}`,
      });
      if (enrolled.error) {
        setMode("error");
        setError(enrolled.error.message);
        return;
      }
      setFactorId(enrolled.data.id);
      setQr(enrolled.data.totp.qr_code);
      setSecret(enrolled.data.totp.secret);
      setMode("enroll");
    })();
  }, [supabase]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) {
      setError("That code did not work. Check the time on your phone and try again.");
      return;
    }
    // Full page load: drops any client-cached "go to 2-step login" redirect from before.
    window.location.assign(redirectTo);
  }

  if (mode === "loading") return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <div className="flex flex-col gap-4">
      {mode === "enroll" && (
        <div className="flex flex-col items-center gap-3 text-sm">
          <p>
            Scan this QR code with an authenticator app (Google Authenticator, Microsoft
            Authenticator or similar), then enter the 6-digit code.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL SVG from Supabase */}
          <img src={qr} alt="Authenticator QR code" className="size-48 rounded-2xl bg-white p-3 ring-1 ring-border" />
          <p className="text-muted-foreground">
            Can&apos;t scan? Enter this key: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs break-all text-plum">{secret}</code>
          </p>
        </div>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {mode !== "error" && (
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <Label htmlFor="code">6-digit code</Label>
          <Input
            id="code"
            className="h-12 bg-white text-center font-mono text-2xl tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
          <Button type="submit" size="lg" className="h-11 text-base" disabled={busy}>
            {busy ? "Checking…" : "Verify"}
          </Button>
        </form>
      )}
    </div>
  );
}
