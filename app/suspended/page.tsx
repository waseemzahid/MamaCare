import { PauseCircle } from "lucide-react";
import { AuthCard } from "@/components/auth/auth-card";
import { signOut } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Access paused" };

export default function SuspendedPage() {
  return (
    <AuthCard title="Clinic access paused" description="This clinic’s account is suspended or closed.">
      <div className="flex flex-col gap-5">
        <div className="flex gap-3 rounded-xl bg-amber-soft p-4 text-sm text-amber-ink">
          <PauseCircle className="size-5 shrink-0" />
          <p>Your clinic&apos;s records are safe. Ask your Clinic Admin to contact MamaCare PK to restore access.</p>
        </div>
        <form action={signOut}>
          <Button type="submit" variant="outline" className="h-11 w-full">Sign out</Button>
        </form>
      </div>
    </AuthCard>
  );
}
