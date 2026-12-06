import type { MetadataRoute } from "next";

// PWA (Week 11): installs from the browser on Android and iPhone, no Play Store.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MamaCare PK",
    short_name: "MamaCare",
    description: "Maternity and child clinic records, from pregnancy to age five.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#faf5f0",
    theme_color: "#2a1b2e",
    lang: "en",
    dir: "auto",
    categories: ["medical", "health", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
