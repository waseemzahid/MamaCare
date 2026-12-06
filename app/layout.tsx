import type { Metadata, Viewport } from "next";
import { DM_Sans, Fraunces, Noto_Nastaliq_Urdu } from "next/font/google";
import "./globals.css";
import { ServiceWorker } from "@/components/app/pwa";

const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], weight: ["500", "600", "700"] });
// Urdu (Week 11): loaded only when Urdu text is on screen (preload off).
const urdu = Noto_Nastaliq_Urdu({ variable: "--font-urdu", subsets: ["arabic"], preload: false, display: "swap" });

export const metadata: Metadata = {
  title: { default: "MamaCare PK", template: "%s · MamaCare PK" },
  description: "Maternity and child clinic software for Pakistan (testing build, fake data only).",
  applicationName: "MamaCare PK",
  appleWebApp: { capable: true, title: "MamaCare", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#2a1b2e", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${dmSans.variable} ${fraunces.variable} ${urdu.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
