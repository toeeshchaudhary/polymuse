import { notFound } from "next/navigation";
import { DocsShell } from "@/components/DocsShell";
import { Markdown } from "@/components/Markdown";
import { getDoc, getDocs } from "@/lib/docs";

export const metadata = {
  title: "Documentation",
  description: "Architecture, node authoring, runtime requirements and product reference for Polymuse.",
  alternates: { canonical: "/docs" }
};

export default function DocsIndex() {
  const doc = getDoc("readme");
  if (!doc) notFound();
  const docs = getDocs();

  return (
    <DocsShell>
      <Markdown content={doc.content} slugs={docs.map(({ slug }) => slug)} />
    </DocsShell>
  );
}
