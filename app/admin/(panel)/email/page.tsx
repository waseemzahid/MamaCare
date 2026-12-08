import { Suspense } from "react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, Panel } from "@/components/app/panel";
import { ListSkeleton } from "@/components/app/skeletons";
import { StatCard } from "@/components/app/stat-card";
import { StatusChip } from "@/components/app/status-chip";
import { TestEmailForm } from "@/components/admin/test-email-form";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { emailSetup } from "@/lib/email";
import { formatDateTime } from "@/lib/labels";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Email" };

const KIND: Record<string, string> = {
  login_code: "Login code", password_reset: "Password reset", invite: "Invite", password_changed: "Password changed", test: "Test email",
};
const PROVIDER: Record<string, string> = { brevo: "Brevo", resend: "Resend", test_outbox: "Test outbox", none: "None" };

export default function EmailPage() {
  return (
    <>
      <PageHeader eyebrow="Platform" title="Email delivery" description="Login codes, password resets and invites. Addresses are masked and the content is never stored here." />
      <Suspense fallback={<ListSkeleton stats />}>
        <EmailLog />
      </Suspense>
    </>
  );
}

async function EmailLog() {
  await requirePlatformAdmin();
  // Platform table without clinic data or message content (no clinic_id to filter by).
  const db = createAdminClient();
  const weekAgo = new Date(new Date().getTime() - 7 * 86_400_000).toISOString();
  const count = (status: string) =>
    db.from("email_log").select("id", { count: "exact", head: true }).eq("status", status).in("provider", ["brevo", "resend", "none"]).gte("created_at", weekAgo);
  const [sent, failed, { data: rows }] = await Promise.all([
    count("sent"), count("failed"),
    db.from("email_log").select("id, kind, to_masked, provider, status, http_status, error, created_at").order("created_at", { ascending: false }).limit(100),
  ]);
  const setup = emailSetup();
  const provider = setup.brevo ? "Brevo" : setup.resend ? "Resend" : "Not set up";

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Email provider" value={provider} tone={setup.brevo || (setup.resend && !setup.resendSandbox) ? "teal" : "amber"}
          hint={setup.brevo ? (setup.resend ? "Resend is the backup" : "No backup provider") : setup.resendSandbox ? "Test sender: only the account owner gets email" : undefined} />
        <StatCard label="Sent in 7 days" value={sent.count ?? 0} hint="Accepted by the provider" tone="paper" />
        <StatCard label="Failed in 7 days" value={failed.count ?? 0} hint="See the reason below" tone={failed.count ? "amber" : "paper"} />
      </div>
      <Panel title="Check that email works" description="Sends one message to your own address.">
        <TestEmailForm />
      </Panel>
      <Panel title="Latest 100 emails" bodyClassName="p-0">
        {!rows?.length ? <EmptyState title="No emails yet" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-cream text-xs tracking-wide text-ink-soft uppercase">
                <tr>{["When", "Type", "To", "Provider", "Result"].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-cream/60">
                    <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at)}</td>
                    <td className="px-5 py-3 text-plum">{KIND[r.kind] ?? r.kind}</td>
                    <td className="px-5 py-3 text-ink-soft">{r.to_masked}</td>
                    <td className="px-5 py-3 text-ink-soft">{PROVIDER[r.provider] ?? r.provider}</td>
                    <td className="px-5 py-3">
                      <StatusChip tone={r.status === "sent" ? "success" : "danger"}>{r.status === "sent" ? "Sent" : "Failed"}</StatusChip>
                      {r.error && <span className="ml-2 text-xs text-ink-soft">{r.error}{r.http_status ? ` (${r.http_status})` : ""}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
