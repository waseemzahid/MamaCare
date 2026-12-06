import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { ResetPasswordForm } from "@/components/auth/reset-forms";

export const metadata = { title: "Reset password" };

type Props = { searchParams: Promise<{ email?: string }> };

export default function ResetPasswordPage(props: Props) {
  return (
    <AuthCard title="Choose a new password" description="Enter the code from the email and your new password.">
      <Suspense fallback={null}><Reset {...props} /></Suspense>
    </AuthCard>
  );
}

async function Reset({ searchParams }: Props) {
  const { email } = await searchParams;
  return <ResetPasswordForm email={(email ?? "").slice(0, 320)} />;
}
