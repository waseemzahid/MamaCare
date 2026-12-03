import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { staffLogin } from "@/lib/auth/actions";

export default function StaffLoginPage() {
  return (
    <AuthCard title="Welcome back" description="Sign in with the email your clinic invited.">
      <Suspense>
        <LoginForm action={staffLogin} />
      </Suspense>
    </AuthCard>
  );
}
