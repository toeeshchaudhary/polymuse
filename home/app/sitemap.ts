import type { MetadataRoute } from "next";
import { routes, site } from "@/lib/site";
import { getDocs } from "@/lib/docs";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = [
    { href: "/" },
    ...routes.filter((r) => !r.href.includes("#")),
    ...getDocs()
      .filter((doc) => doc.slug !== "readme")
      .map((doc) => ({ href: `/docs/${doc.slug}` }))
  ];
  return pages.map(({ href }) => ({
    url: new URL(href, site.url).toString(),
    changeFrequency: "monthly",
    priority: href === "/" ? 1 : href === "/docs" ? 0.8 : 0.7
  }));
}
