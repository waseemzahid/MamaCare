import { signOut } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";

export function SignOutButton({ portal = "staff", full = false }: { portal?: "staff" | "admin"; full?: boolean }) {
  return (
    <form action={signOut}>
      <input type="hidden" name="portal" value={portal} />
      <Button type="submit" variant="ghost" className={full ? "w-full text-muted-foreground" : undefined}>
        Sign out
      </Button>
    </form>
  );
}
