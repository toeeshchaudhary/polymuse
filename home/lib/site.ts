/**
 * Site-wide facts in one place. Deploy-time overrides:
 * - NEXT_PUBLIC_SITE_URL      canonical origin, used for metadata, sitemap and robots
 * - NEXT_PUBLIC_DOWNLOAD_URL  pins the installer URL; otherwise /download redirects to the latest GitHub release's .exe
 */
export const site = {
  name: "Polymuse",
  tagline: "Different languages. One canvas.",
  description:
    "Polymuse is a desktop IDE for connecting code across languages. Wire a Python result into a TypeScript function, or describe what you want and let Muse, the built-in assistant, build it.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  /** Every download link points here; the route serves or redirects to the real file. */
  downloadHref: "/download",
  /** GitHub repository whose releases carry the installers. */
  repo: "toeeshchaudhary/polymuse",
  /** Shown only when GitHub can't be reached; normally the latest release's version is used. */
  version: "0.3.2",
  platform: "Windows x64"
};

export const routes = [
  { href: "/#muse", label: "Muse" },
  { href: "/workspace", label: "Workspace" },
  { href: "/example", label: "Example" },
  { href: "/guide", label: "Guide" },
  { href: "/docs", label: "Docs" }
] as const;

export const languages = [
  { name: "Python", color: "#e5c07b" },
  { name: "TypeScript", color: "#3178c6" },
  { name: "JavaScript", color: "#e5c34b" },
  { name: "Java", color: "#d07a2c" },
  { name: "C#", color: "#9b4f96" },
  { name: "PHP", color: "#8892bf" },
  { name: "Ruby", color: "#cc342d" }
] as const;
