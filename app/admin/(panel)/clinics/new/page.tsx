import { Suspense } from "react";
import { ListSkeleton } from "@/components/app/skeletons";
import { PageHeader } from "@/components/app/page-header";
import { OnboardForm } from "@/components/admin/onboard-form";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { dateInputValue } from "@/lib/labels";

export const metadata = { title: "Onboard clinic" };

export default function NewClinicPage() {
  return (
    <>
      <PageHeader eyebrow="Onboarding" title="Onboard a clinic" description="Creates the clinic, its plan and the owner's invite in one step." />
      <Suspense fallback={<ListSkeleton />}>
        <Gate />
      </Suspense>
    </>
  );
}

async function Gate() {
  await requirePlatformAdmin();
  const pilotEnd = new Date();
  pilotEnd.setMonth(pilotEnd.getMonth() + 3);
  return (
    <div className="max-w-3xl">
      <OnboardForm defaultPilotEnd={dateInputValue(pilotEnd.toISOString())} />
    </div>
  );
}
