import { Suspense } from "react";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { BRAND } from "@/lib/brand";
import { DemoBarSlot } from "@/components/demo-bar/demo-bar-slot";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: `${BRAND.product} — ${BRAND.tagline}`,
  description:
    "Branded clinic websites, online booking, live waiting-room queues and RA 10173-compliant patient records for independent clinics in the Philippines. By VELTY Solutions.",
  applicationName: BRAND.product,
  openGraph: { siteName: BRAND.product, type: "website" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans">
        {children}
        <Suspense fallback={null}>
          <DemoBarSlot />
        </Suspense>
      </body>
    </html>
  );
}
