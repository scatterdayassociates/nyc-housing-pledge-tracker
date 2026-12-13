import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { HatchPatterns } from "@/components/HatchPatterns";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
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
  title: "Housing Pledge Tracker",
  description:
    "Progress toward New York City's pledge of 200,000 new income-restricted affordable homes, Fiscal Year 2027 through Fiscal Year 2036.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <HatchPatterns />
        <SiteHeader />
        <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
