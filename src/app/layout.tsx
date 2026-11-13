import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/react";

const displayFont = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display",
});

const bodyFont = DM_Sans({
  subsets: ["latin"],
  variable: "--font-body",
});

export const metadata: Metadata = {
  title: "NANA",
  description: "A card game that tests your memory",
  appleWebApp: {
    title: "NANA",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  initialScale: 1,
  width: "device-width",
  // Matches the night felt so the browser chrome blends into the table
  // instead of flashing a white bar above a dark canvas.
  themeColor: "#102f27",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${displayFont.variable} ${bodyFont.variable}`}>
      <body>
        <Suspense>
          <Providers>{children}</Providers>
          <Analytics />
        </Suspense>
      </body>
    </html>
  );
}
