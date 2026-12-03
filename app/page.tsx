import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-3xl font-semibold">MamaCare PK</h1>
      <p className="text-muted-foreground">Testing build. Fake data only.</p>
      <Link href="/login" className={buttonVariants({ size: "lg" })}>
        Staff sign in
      </Link>
    </main>
  );
}
