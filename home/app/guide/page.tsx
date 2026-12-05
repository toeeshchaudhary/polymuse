import GuideIndex from "@/components/GuideIndex";
import Link from "next/link";
import { guide, guideIndex } from "./sections";

export const metadata = {
  title: "Documentation",
  description:
    "Install Polymuse, run the sample project, expose your own functions, connect an existing MCP server and read the runtime requirements for all seven languages.",
  alternates: { canonical: "/guide" }
};

export default function Guide() {
  return (
    <div className="docs-layout">
      <GuideIndex groups={guideIndex} />
      <article className="manual">
        <header className="manual-head">
          <h1>Workflows in Polymuse</h1>
          <p>
            Install the desktop app, run the supplied project, then add a function of your own. The sample trains a model,
            serves a REST API, runs a scheduled pipeline and powers a full-stack app. The full engineering reference is in{" "}
            <Link href="/docs">Docs</Link>.
          </p>
        </header>
        {guide.flatMap(({ sections }) =>
          sections.map(({ id, title, body }) => (
            <section key={id} id={id} aria-labelledby={`${id}-h`}>
              <h2 id={`${id}-h`}>
                <a href={`#${id}`}>{title}</a>
              </h2>
              {body}
            </section>
          ))
        )}
      </article>
    </div>
  );
}
