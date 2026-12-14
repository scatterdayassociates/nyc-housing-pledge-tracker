import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { HatchPatterns } from "@/components/HatchPatterns";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { PAGE_WIDTH } from "@/lib/layout";
import { SITE_NAME } from "@/lib/site";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: SITE_NAME,
  description:
    "Tracks New York City's affordable housing production against Block by Block: The Housing Plan for a New Era, which pledges 200,000 new affordable homes from Fiscal Year 2027 through Fiscal Year 2036.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <HatchPatterns />
        <SiteHeader />
        <div className={`${PAGE_WIDTH} flex-1 py-6 sm:py-8`}>{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
