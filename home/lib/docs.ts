import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export type Doc = {
  slug: string;
  title: string;
  description: string;
  content: string;
};

/**
 * The repository docs live one level above the website. Keep reading them from
 * `docs/` so the site and the source tree cannot drift.
 */
function docsDir() {
  const candidates = [
    path.join(process.cwd(), "docs"),
    path.join(process.cwd(), "..", "docs"),
    path.join(process.cwd(), "..", "..", "docs")
  ];
  const found = candidates.find((dir) => existsSync(path.join(dir, "CREATING-NODES.md")));
  if (!found) throw new Error("Could not find the repository docs/ directory");
  return found;
}

function titleOf(content: string) {
  const heading = content.match(/^#\s+(.+)$/m);
  return heading?.[1].trim() ?? "Documentation";
}

function descriptionOf(content: string) {
  const body = content.replace(/^#\s+.+$/m, "");
  const paragraph = body
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .find((part) => part && !part.startsWith("|") && !part.startsWith("-") && !part.startsWith(">"));
  if (!paragraph) return "";
  return paragraph
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_>#]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 220);
}

function slugOf(filename: string) {
  return path.basename(filename, ".md").toLowerCase();
}

export function getDocs(): Doc[] {
  const dir = docsDir();
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => {
      const content = readFileSync(path.join(dir, name), "utf8");
      return {
        slug: slugOf(name),
        title: titleOf(content),
        description: descriptionOf(content),
        content
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function getDoc(slug: string): Doc | undefined {
  return getDocs().find((doc) => doc.slug === slug.toLowerCase());
}

/** Sidebar order. Files not listed here appear under "More". */
export const docGroups = [
  { name: "Start here", slugs: ["readme", "creating-nodes"] },
  { name: "Using Polymuse", slugs: ["demo", "extensions", "deploy"] },
  { name: "Engineering", slugs: ["architecture", "graftcode", "agent-plan"] },
  { name: "Product", slugs: ["prd"] }
] as const;
