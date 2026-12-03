import Link from "next/link";
import { ArrowRight, HeartPulse, ShieldCheck, Syringe, Users } from "lucide-react";
import { Logo } from "@/components/brand/logo";

const PILLARS = [
  { icon: HeartPulse, title: "Pregnancy", text: "Due date from LMP, visits, vitals and danger alerts." },
  { icon: Syringe, title: "Vaccines", text: "EPI schedule and reminders for every child." },
  { icon: Users, title: "Whole family", text: "Husband, children and in-laws in one profile." },
  { icon: ShieldCheck, title: "Private by design", text: "Each clinic’s records stay inside that clinic." },
];

export default function Home() {
  return (
    <main className="flex min-h-screen flex-1 flex-col bg-plum text-cream">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <Logo tone="light" />
        <Link href="/login" className="rounded-full px-4 py-2 text-sm font-medium text-cream/80 ring-1 ring-cream/20 hover:bg-plum-800 hover:text-white">
          Staff sign in
        </Link>
      </header>
      <section className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-10 overflow-hidden px-6 py-16">
        <div aria-hidden className="absolute -right-56 top-1/2 size-[640px] -translate-y-1/2 rounded-full bg-plum-800" />
        <div className="relative flex max-w-2xl flex-col gap-6">
          <p className="text-xs font-semibold tracking-[0.2em] text-peach uppercase">Maternity and child clinic software</p>
          <h1 className="text-5xl leading-[1.02] font-semibold sm:text-7xl">
            MamaCare <span className="text-peach">PK</span>
          </h1>
          <p className="max-w-xl text-lg text-cream/80 sm:text-xl">
            The digital partner for Pakistan&apos;s maternity clinics, keeping every mother connected from pregnancy until her child turns five.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/login" className="inline-flex h-12 items-center gap-2 rounded-full bg-teal px-6 font-semibold text-white hover:bg-teal/90">
              Sign in to your clinic <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
        <div className="relative grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PILLARS.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-2xl bg-plum-800/80 p-5 ring-1 ring-cream/10 backdrop-blur">
              <Icon className="size-5 text-peach" />
              <p className="mt-3 font-display text-lg font-semibold">{title}</p>
              <p className="mt-1 text-sm text-cream/70">{text}</p>
            </div>
          ))}
        </div>
      </section>
      <footer className="mx-auto w-full max-w-6xl px-6 py-6 text-xs text-cream/45">Testing build · fake data only</footer>
    </main>
  );
}
