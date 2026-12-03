import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { staffLogin } from "@/lib/auth/actions";

export default function StaffLoginPage() {
  return (
    <AuthCard title="MamaCare PK" description="Clinic staff sign in">
      <Suspense>
        <LoginForm action={staffLogin} />
      </Suspense>
    </AuthCard>
  );
}
