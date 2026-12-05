import Link from "next/link";
import BlurText from "@/components/react-bits/BlurText";
import { FlowPreview } from "@/components/FlowPreview";
import { MuseDemo } from "@/components/MuseDemo";
import { latestRelease } from "@/lib/release";
import { languages, site } from "@/lib/site";

const museFacts = [
  ["Your model, your key", "OpenRouter, OpenAI, Anthropic, Gemini, Cerebras, Baseten, Refuseless, or a local model through Ollama — plus any custom endpoint. The key is encrypted on your machine."],
  ["Proves it works", "Muse calls every function and runs the whole workflow before it tells you it’s done."],
  ["Nothing hidden", "Every changed file is listed. Review the changes line by line, or undo the whole turn in one click."],
  ["Asks first", "Deleting files and running commands always wait for your OK."]
] as const;

const backEnd = [
  ["HTTP routes", "An HTTP trigger turns a workflow into an API endpoint. Branch on the request and answer with any status and body."],
  ["Schedules", "A schedule trigger runs a workflow every few minutes or on a cron expression, inside the IDE or on a server."],
  ["A database", "Find, insert, update and query blocks talk to the project’s SQLite file. db/schema.sql is applied when it changes."],
  ["Web APIs and secrets", "Call any web API with the HTTP request block. Secrets come from .env and show as •••• in run logs."],
  ["Reuse", "Call one workflow from another, or run it once per item with For each, instead of copying nodes."],
  ["Runs without the IDE", "polymuse serve hosts the routes, schedules and workflow API headless; polymuse deploy puts them on a server."]
] as const;

const sample = [
  ["ml-training", "A small neural network trained in numpy, with Plotly curves, a confusion matrix, a ROC curve, a matplotlib decision boundary and a model comparison."],
  ["notes API", "List, create and delete notes over HTTP. Create answers 400 when the title is missing."],
  ["weather pipeline", "Fetches several cities from Open-Meteo, logs them on a schedule without duplicates and summarises them in SQL."],
  ["Polymuse Studio", "A React app whose whole back end is those workflows. Every request it makes shows up on the canvas."]
] as const;

const reading = [
  ["Open the sample project", "Machine learning, a REST API, a scheduled pipeline and a full-stack app in one project.", "/guide#start"],
  ["Create a node by hand", "Write a public static method in any of seven languages; save and it becomes a typed node.", "/docs/creating-nodes"],
  ["Build a full-stack app", "Describe it or paste a spec; Muse builds, tests and previews a React + API + database app.", "/guide#fullstack"],
  ["Code it yourself", "Write a typed function, connect it on the canvas and run it.", "/guide#by-hand"],
];

export default async function Home() {
  const { version } = await latestRelease();
  return (
    <>
      <section className="poster-hero">
        <div className="poster-inner">
          <a className="poster-badge" href="#backend">
            <b>New</b> Workflows are the back end: routes, schedules, data <span aria-hidden="true">→</span>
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
      <section id="backend" className="muse-chapter" aria-labelledby="backend-h">
        <div className="muse-lead">
          <h2 id="backend-h">
            Workflows are
            <br />
            <span className="poster-dim">the back end.</span>
          </h2>
          <div>
            <p>
              A workflow can answer HTTP requests, run on a schedule and read and write a database. Muse builds full-stack
              apps this way: the React front end calls the workflows, so every request is a run you can open on the
              canvas and inspect node by node.
            </p>
            <div className="product-actions">
              <Link href="/guide#fullstack">Build a full-stack app →</Link>
            </div>
          </div>
        </div>
        <dl className="muse-facts">
          {backEnd.map(([term, body]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{body}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section id="sample" className="muse-chapter" aria-labelledby="sample-h">
        <div className="muse-lead">
          <h2 id="sample-h">
            One sample,
            <br />
            <span className="poster-dim">every feature.</span>
          </h2>
          <div>
            <p>
              The sample project ships with the app. Open it from the welcome screen, press Run on any workflow, or start
              its app from the Apps panel.
            </p>
            <div className="product-actions">
              <a className="primary" href={site.downloadHref}>
                Download for Windows ↓
              </a>
              <Link href="/guide#start">Run the sample →</Link>
            </div>
          </div>
        </div>
        <dl className="muse-facts">
          {sample.map(([term, body]) => (
            <div key={term}>
              <dt>
                <code>{term}</code>
              </dt>
              <dd>{body}</dd>
            </div>
          ))}
        </dl>
      </section>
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
            {site.platform} · v{version}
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
