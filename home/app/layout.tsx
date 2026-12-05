import type { Metadata, Viewport } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { site } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${site.name} · ${site.tagline}`, template: `%s · ${site.name}` },
  description: site.description,
  applicationName: site.name,
  icons: { icon: "/favicon.svg" },
  alternates: { canonical: "/" },
  openGraph: {
    siteName: site.name,
    title: `${site.name} · ${site.tagline}`,
    description: site.description,
    type: "website",
    images: [{ url: "/product/workflow.png", width: 1440, height: 900, alt: "The Polymuse workflow canvas" }]
  },
  twitter: { card: "summary_large_image" }
};

export const viewport: Viewport = { themeColor: "#181818", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* The animated headline starts hidden; without JavaScript, show it as plain text. */}
        <noscript>
          <style>{`h1 [aria-hidden="true"]{opacity:1!important;filter:none!important;transform:none!important}`}</style>
        </noscript>
      </head>
      <body>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
