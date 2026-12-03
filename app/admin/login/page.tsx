import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { adminLogin } from "@/lib/auth/actions";

// NOTE: moves to its own host (admin.mamacare.pk) before production.
export default function AdminLoginPage() {
  return (
    <AuthCard title="MamaCare Admin" description="Platform administration">
      <Suspense>
        <LoginForm action={adminLogin} />
      </Suspense>
    </AuthCard>
  );
}
