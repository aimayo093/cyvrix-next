import { NextResponse } from "next/server";
import { fieldServicesEnabled } from "@/lib/field-services/switch";

/**
 * Cyvrix Engineer's own identity as an installable app. `id` must never
 * change: it is how a phone knows an update belongs to the app it installed.
 * Shortcuts point only at pages that exist.
 */
const MANIFEST = {
  id: "/engineer-app",
  name: "Cyvrix Engineer",
  short_name: "Cyvrix Engineer",
  description: "Your CYVRIX Engineer Network application, skills and availability.",
  lang: "en-GB",
  dir: "ltr",
  start_url: "/engineer-app",
  scope: "/engineer-app",
  display: "standalone",
  orientation: "portrait-primary",
  theme_color: "#041635",
  background_color: "#041635",
  categories: ["business", "productivity"],
  icons: [
    { src: "/engineer-app/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/engineer-app/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/engineer-app/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: "/engineer-app/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  shortcuts: [
    { name: "My application", url: "/engineer-app/application", icons: [{ src: "/engineer-app/icon-192.png", sizes: "192x192" }] },
    { name: "Availability", url: "/engineer-app/application/coverage", icons: [{ src: "/engineer-app/icon-192.png", sizes: "192x192" }] },
  ],
};

export function GET() {
  if (!fieldServicesEnabled()) return new NextResponse(null, { status: 404 });
  return new NextResponse(JSON.stringify(MANIFEST), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
