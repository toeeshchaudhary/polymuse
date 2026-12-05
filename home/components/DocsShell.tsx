import Link from "next/link";
import { docGroups, getDocs } from "@/lib/docs";

export function DocsShell({ slug, children }: { slug?: string; children: React.ReactNode }) {
  const docs = getDocs();
  const bySlug = new Map(docs.map((doc) => [doc.slug, doc]));
  const grouped: { name: string; links: { slug: string; title: string; href: string }[] }[] = docGroups
    .map((group) => ({
      name: group.name,
      links: group.slugs
        .map((name) => bySlug.get(name))
        .filter((doc): doc is NonNullable<typeof doc> => !!doc)
        .map((doc) => ({
          slug: doc.slug,
          title: doc.slug === "readme" ? "Documentation index" : doc.title,
          href: doc.slug === "readme" ? "/docs" : `/docs/${doc.slug}`
        }))
    }))
    .filter((group) => group.links.length > 0);
  const listed = new Set<string>(docGroups.flatMap((group) => group.slugs));
  const rest = docs
    .filter((doc) => !listed.has(doc.slug))
    .map((doc) => ({ slug: doc.slug, title: doc.title, href: `/docs/${doc.slug}` }));
  if (rest.length) grouped.push({ name: "More", links: rest });

  return (
    <div className="docs-layout">
      <aside className="guide-index docs-index" data-open="true">
        <div className="guide-index-top">
          <span className="guide-index-title">Documentation</span>
          <Link href="/guide" className="docs-guide-link">
            User guide
          </Link>
        </div>
        <nav aria-label="Documentation">
          {grouped.map((group) => (
            <div key={group.name}>
              <strong>{group.name}</strong>
              {group.links.map((link) => {
                const current = link.slug === "readme" ? !slug || slug === "readme" : link.slug === slug;
                return (
                  <Link key={link.href} href={link.href} aria-current={current ? "page" : undefined}>
                    {link.title}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <article className="manual docs-manual">{children}</article>
    </div>
  );
}
