"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { routes, site } from "@/lib/site";
import { Mark } from "./Mark";

export function SiteHeader() {
  const path = usePathname();
  return (
    <header id="top" className="site-header">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="bar">
        <Link className="brand" href="/" aria-label={`${site.name} home`}>
          <Mark size={29} />
          {site.name}
        </Link>
        <nav aria-label="Main navigation">
          {routes.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <a className="nav-download" href={site.downloadHref}>
          Download <span aria-hidden="true">↓</span>
        </a>
      </div>
    </header>
  );
}
