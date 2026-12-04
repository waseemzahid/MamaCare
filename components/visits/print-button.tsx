"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintButton() {
  return (
    <Button type="button" onClick={() => window.print()} className="rounded-full px-5">
      <Printer className="size-4" /> Print / Save as PDF
    </Button>
  );
}
