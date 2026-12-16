import * as React from "react";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { fieldServicesEnabled } from "@/lib/field-services/switch";

const description = "Your CYVRIX Engineer Network application, skills and availability.";

export const metadata: Metadata = {
  title: { default: "Cyvrix Engineer", template: "%s | Cyvrix Engineer" },
  description,
  applicationName: "Cyvrix Engineer",
  manifest: "/engineer-app/manifest.webmanifest",
  icons: { icon: "/engineer-app/icon-192.png", apple: "/engineer-app/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Cyvrix Engineer", statusBarStyle: "black-translucent" },
  // Phone numbers on these pages are the engineer's own, not links to call.
  formatDetection: { telephone: false },
  robots: { index: false, follow: false },
  // Otherwise a shared link would preview as the company home page.
  openGraph: { title: "Cyvrix Engineer", description, images: ["/engineer-app/icon-512.png"] },
  twitter: { card: "summary", title: "Cyvrix Engineer", description, images: ["/engineer-app/icon-512.png"] },
};

export const viewport: Viewport = {
  themeColor: "#041635",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function EngineerAppLayout({ children }: { children: React.ReactNode }) {
  if (!fieldServicesEnabled()) notFound();
  return <div className="min-h-dvh scheme-dark bg-[#020817] text-white">{children}</div>;
}
