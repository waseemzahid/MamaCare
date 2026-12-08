import type { Metadata, Viewport } from "next";
import { DM_Sans, Noto_Nastaliq_Urdu, Nunito } from "next/font/google";
import "./globals.css";
import { NavProgress } from "@/components/app/nav-progress";
import { ServiceWorker } from "@/components/app/pwa";

const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });
// Headings: rounded sans that matches the MamaCare wordmark.
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"], weight: ["600", "700", "800"] });
// Urdu (Week 11): loaded only when Urdu text is on screen (preload off).
const urdu = Noto_Nastaliq_Urdu({ variable: "--font-urdu", subsets: ["arabic"], preload: false, display: "swap" });

export const metadata: Metadata = {
  title: { default: "MamaCare PK", template: "%s · MamaCare PK" },
  description: "Maternity and child clinic software for Pakistan (testing build, fake data only).",
  applicationName: "MamaCare PK",
  appleWebApp: { capable: true, title: "MamaCare", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" }],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = { themeColor: "#0b2a6f", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${dmSans.variable} ${nunito.variable} ${urdu.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <NavProgress />
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
