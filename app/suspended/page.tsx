import { AuthCard } from "@/components/auth/auth-card";
import { SignOutButton } from "@/components/auth/sign-out-button";

export default function SuspendedPage() {
  return (
    <AuthCard
      title="Clinic access paused"
      description="This clinic's account is suspended or closed. Your Clinic Admin can contact MamaCare PK to restore access."
    >
      <SignOutButton />
    </AuthCard>
  );
}
