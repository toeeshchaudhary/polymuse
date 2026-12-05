import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

function resolveHref(href: string | undefined, slugs: Set<string>) {
  if (!href) return href;
  if (/^(?:[a-z]+:|#)/i.test(href)) return href;

  const [pathPart, hash] = href.split("#");
  const filename = pathPart.split("/").pop() ?? "";
  if (filename.toLowerCase().endsWith(".md")) {
    const stem = filename.slice(0, -3).toLowerCase();
    const target =
      pathPart === "../README.md" ? "/" : stem === "readme" ? "/docs" : slugs.has(stem) ? `/docs/${stem}` : undefined;
    if (target) return `${target}${hash ? `#${hash}` : ""}`;
  }

  // Source-tree links (packages/, apps/, PRODUCT.md) are not pages on this site.
  if (pathPart.startsWith("../")) return "/docs";
  return href;
}

export function Markdown({ content, slugs }: { content: string; slugs: string[] }) {
  const known = new Set(slugs);
  const components: Components = {
    a({ href, children, node: _node, ...props }) {
      const resolved = resolveHref(href, known);
      if (!resolved || /^[a-z]+:/i.test(resolved)) {
        return (
          <a href={resolved} {...props} target={resolved?.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
            {children}
          </a>
        );
      }
      return (
        <Link href={resolved} {...props}>
          {children}
        </Link>
      );
    },
    table({ children }) {
      return (
        <div className="docs-table">
          <table>{children}</table>
        </div>
      );
    }
  };

  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  );
}
