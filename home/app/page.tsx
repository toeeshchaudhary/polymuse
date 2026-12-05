import Link from "next/link";
import BlurText from "@/components/react-bits/BlurText";
import { FlowPreview } from "@/components/FlowPreview";
import { MuseDemo } from "@/components/MuseDemo";
import { languages, site } from "@/lib/site";

const museFacts = [
  ["Your model, your key", "OpenRouter, OpenAI, Anthropic, Gemini, Cerebras, Baseten, Refuseless, or a local model through Ollama — plus any custom endpoint. The key is encrypted on your machine."],
  ["Proves it works", "Muse calls every function and runs the whole workflow before it tells you it’s done."],
  ["Nothing hidden", "Every changed file is listed. Review the changes line by line, or undo the whole turn in one click."],
  ["Asks first", "Deleting files and running commands always wait for your OK."]
] as const;

const reading = [
  ["Create a node by hand", "Write a public static method in any of seven languages; save and it becomes a typed node.", "/docs/creating-nodes"],
  ["Build a full-stack app", "Describe it or paste a spec; Muse builds, tests and previews a React + API + database app.", "/guide#fullstack"],
  ["Code it yourself", "Write a typed function, connect it on the canvas and run it.", "/guide#by-hand"],
  ["Debug a partial run", "Find the first failed node and inspect the value it received.", "/guide#debugging"]
];

export default function Home() {
  return (
    <>
      <section className="poster-hero">
        <div className="poster-inner">
          <a className="poster-badge" href="#muse">
            <b>New</b> Muse builds workflows from a sentence <span aria-hidden="true">→</span>
          </a>
          <h1>
            <BlurText text="Your functions," direction="bottom" delay={65} distance={12} />
            <BlurText className="poster-dim" text="on one canvas." direction="bottom" delay={90} distance={12} />
          </h1>
          <div className="poster-row">
            <p>
              Polymuse is a desktop IDE for connecting code across languages. Wire a Python result into a TypeScript
              function and inspect both sides of the call. Or describe what you want and let Muse build it.
            </p>
            <div className="product-actions">
              <a className="primary" href={site.downloadHref}>
                Download for Windows ↓
              </a>
              <Link href="/guide">Read the docs →</Link>
            </div>
          </div>
        </div>
        <figure className="poster-capture">
          <Link href="/workspace" className="poster-frame">
            <img
              fetchPriority="high"
              src="/product/workflow.png"
              width="1440"
              height="900"
              alt="Transaction analysis in the desktop IDE with connected functions, an inspector and the completed execution trace."
            />
          </Link>
          <figcaption>
            <span>
              Transaction analysis <span className="capture-detail">/ 13 nodes · 17 edges</span>
            </span>
            <Link href="/workspace">Explore the workspace →</Link>
          </figcaption>
        </figure>
      </section>
      <ul className="languages poster-languages" aria-label="Supported languages">
        {languages.map((l) => (
          <li key={l.name}>
            <i aria-hidden="true" style={{ background: l.color }} />
            {l.name}
          </li>
        ))}
      </ul>
      <section id="muse" className="muse-chapter" aria-labelledby="muse-h">
        <div className="muse-lead">
          <h2 id="muse-h">
            Describe it.
            <br />
            <span className="poster-dim">Muse builds it.</span>
          </h2>
          <div>
            <p>
              Type what you need in plain words. Muse writes the functions, tests every one on the real engine and lays
              them out on the canvas, ready to run. You don&apos;t need to code, and every line it writes is yours to read
              and change.
            </p>
            <div className="product-actions">
              <a className="primary" href={site.downloadHref}>
                Try Muse: download ↓
              </a>
              <Link href="/guide#muse">How Muse works →</Link>
            </div>
          </div>
        </div>
        <MuseDemo />
        <dl className="muse-facts">
          {museFacts.map(([term, body]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{body}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="band">
        <section className="chapter home-chapter">
          <div className="narrative">
            <h2>Trace a result back to its inputs.</h2>
            <p>
              The sample starts with twelve payments. Python flags one unusual amount. TypeScript uses that count to
              calculate a score of 8.3 out of 100.
            </p>
            <p>Change the threshold in the interactive example to see which values pass through the graph.</p>
          </div>
          <FlowPreview />
        </section>
      </div>
      <section className="chapter home-chapter home-build">
        <div className="narrative">
          <h2>Build a workflow.</h2>
          <p>
            The desktop guide covers installation, module authoring and the decisions the engine makes during a run.
          </p>
          <div className="product-actions">
            <a className="primary" href={site.downloadHref}>
              Download for Windows ↓
            </a>
          </div>
          <p className="release">
            {site.platform} · v{site.version}
          </p>
        </div>
        <div className="reading-list">
          {reading.map(([title, description, href]) => (
            <Link href={href} key={href}>
              <strong>
                {title} <span aria-hidden="true">→</span>
              </strong>
              <small>{description}</small>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
