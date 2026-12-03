import { signOut } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";

export function SignOutButton({ portal = "staff" }: { portal?: "staff" | "admin" }) {
  return (
    <form action={signOut}>
      <input type="hidden" name="portal" value={portal} />
      <Button type="submit" variant="outline" size="sm">
        Sign out
      </Button>
    </form>
  );
}
