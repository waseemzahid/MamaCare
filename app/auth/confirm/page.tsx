import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { acceptInvite } from "@/lib/auth/invite-actions";

export const metadata = { title: "Accept invite" };

export default function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return (
    <AuthCard title="You're invited" description="Accept the invite to set your password and join your clinic on MamaCare PK.">
      <Suspense>
        <AcceptForm searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function AcceptForm({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  return (
    <form action={acceptInvite} className="flex flex-col gap-4">
      <input type="hidden" name="token_hash" value={params.token_hash ?? ""} />
      <input type="hidden" name="type" value={params.type ?? ""} />
      <Button type="submit" size="lg" className="h-11 text-base">Accept invite</Button>
      <p className="text-xs text-muted-foreground">
        The link works once and expires 24 hours after it was created.
      </p>
    </form>
  );
}
