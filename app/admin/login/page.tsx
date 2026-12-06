import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { adminLogin } from "@/lib/auth/actions";

// NOTE: moves to its own host (admin.mamacare.pk) before production.
export default function AdminLoginPage() {
  return (
    <AuthCard variant="admin" title="Admin sign in" description="Super admin only. A login code is emailed on every sign-in.">
      <Suspense>
        <LoginForm action={adminLogin} />
      </Suspense>
    </AuthCard>
  );
}
