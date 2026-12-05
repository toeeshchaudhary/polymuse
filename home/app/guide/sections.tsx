import Link from "next/link";
import type { ReactNode } from "react";
import { RuntimeGuide } from "@/components/ProjectGuide";
import { site } from "@/lib/site";

/**
 * The guide's single source of truth. The page renders each section in order and the side index
 * is built from the same list, so a new topic is one new entry: an `id` (its URL anchor), a
 * `title` (heading and index label), `keywords` for the index filter, and the `body`.
 * Add a new group for a new part of the guide.
 */
export type GuideSection = { id: string; title: string; keywords: string; body: ReactNode };
export type GuideGroup = { name: string; sections: GuideSection[] };

export const guide: GuideGroup[] = [
  {
    name: "Getting started",
    sections: [
      {
        id: "start",
        title: "Run the sample",
        keywords: "install installation windows download gateway",
        body: (
          <ol>
            <li>
              <a href={site.downloadHref}>Download Polymuse for Windows x64</a> and open the app. Choose{" "}
              <strong>Open the sample project</strong> on the welcome screen. Polymuse copies it into
              your Documents\Polymuse folder and opens it.
            </li>
            <li>
              Open Services and locate or install Graftcode Gateway. Start the Python and TypeScript modules if needed.
              When both are running, their methods appear in the function library.
            </li>
            <li>
              Open <code>transaction-analysis</code> from Workflows and select <strong>Run</strong>. The default data
              should produce one unusual value and a LOW score of 8.3. <Link href="/example">Explore the calculation</Link>
              .
            </li>
          </ol>
        )
      },
      {
        id: "muse",
        title: "Build with Muse",
        keywords: "agent ai assistant describe model key provider openrouter openai anthropic gemini deepseek groq cerebras baseten refuseless ollama",
        body: (
          <>
            <p>
              Muse is the assistant built into the app. Describe what you want in plain words and it writes the
              functions, tests each one, wires them into a workflow and runs it. You can watch every step and take over
              at any point.
            </p>
            <ol>
              <li>
                Open Muse from the welcome screen (<strong>Describe what you want</strong>) or press{" "}
                <kbd>Ctrl+Shift+A</kbd> in a project.
              </li>
              <li>
                The first time, choose <strong>Set up Muse</strong>. Pick a provider (OpenRouter, OpenAI, Anthropic, Gemini, Cerebras, Baseten, Refuseless, a local Ollama
                model, and more), or add your own OpenAI-compatible endpoint, enter the model name and your API key, then
                select <strong>Save and test</strong>. The model must support tool calling.
              </li>
              <li>
                Describe the result you want, for example{" "}
                <q>convert these temperatures to Fahrenheit and show a table</q>. Muse creates a project if none is
                open.
              </li>
              <li>
                When it finishes, the workflow is open on the canvas. Change an input and press <strong>Run</strong>, or
                select <strong>Review</strong> on the changes card to see every line it wrote.{" "}
                <strong>Undo turn</strong> restores all of it.
              </li>
            </ol>
            <dl className="doc-terms">
              <dt>Auto-edit</dt>
              <dd>
                Muse writes files on its own. Deleting files and running commands still ask first. This is the default.
              </dd>
              <dt>Ask before edits</dt>
              <dd>Every file change waits for Allow or Deny.</dd>
              <dt>Your key</dt>
              <dd>
                Stored encrypted with the operating system&apos;s secure storage and used only by the app&apos;s main
                process. Requests go straight from your machine to the provider you chose.
              </dd>
            </dl>
          </>
        )
      },
      {
        id: "apps",
        title: "Build a workflow app",
        keywords: "app one shot calculator tool form dashboard ui run results muse",
        body: (
          <>
            <p>
              Ask for an app and Muse builds all of it in one go: the functions, the workflow that connects them and a
              screen to use it on. The screen has a form for the values you type, a <strong>Run</strong> button and the
              results, drawn as tables, charts or interactive plots.
            </p>
            <ol>
              <li>
                Describe the app and what it should show, for example{" "}
                <q>a loan calculator: I enter amount, rate and years, show the monthly payment and a chart of the
                balance over time</q>.
              </li>
              <li>
                Watch the plan, the functions and the blocks appear. Muse tests every function, runs the whole workflow,
                then opens the app.
              </li>
              <li>
                Change a value and press <strong>Run</strong>. Some apps re-run on their own when an input changes.
              </li>
              <li>
                Select <strong>Edit workflow</strong> to see the blocks behind the app, or the full-window button to
                hide the rest of the IDE. Ask Muse for changes in plain words (<q>add a field for extra payments</q>)
                and it updates the same app.
              </li>
            </ol>
            <p>
              Any workflow can be used this way: select <strong>App</strong> in the canvas toolbar, or choose{" "}
              <strong>Open workflow as an app</strong> from the command palette (<kbd>Ctrl+K</kbd>). Input blocks
              become the form and output blocks become the results. The app is saved inside the workflow file, so it
              opens the same way next time.
            </p>
          </>
        )
      },
      {
        id: "fullstack",
        title: "Build a full-stack web app",
        keywords: "web app website fullstack full-stack react express sqlite database api server preview spec npm",
        body: (
          <>
            <p>
              For a real web app, with pages, an API and a database, describe it or paste a spec. Muse builds it in{" "}
              <code>apps/&lt;name&gt;/</code> inside your project and runs it. The front end is React and TypeScript, the
              API is Express and the data is stored in SQLite. Everything runs on one port and reloads as the code
              changes.
            </p>
            <ol>
              <li>
                Describe the app, for example <q>a habit tracker: habits with a name and a daily check-off, a page that
                shows this week as a grid, and a streak count</q>. A longer spec works too: Muse follows it.
              </li>
              <li>
                Muse plans the tables, API routes and pages, then creates the app and installs its packages. It asks
                before installing anything beyond the starter.
              </li>
              <li>
                It builds the back end and calls every route to check the answers. Then it builds the pages and loads
                them in a hidden browser, where it fills in forms and clicks buttons and reads the result. It fixes
                any errors it finds before telling you the app is done.
              </li>
              <li>
                The app opens in a <strong>Preview</strong> tab. Use it there, select <strong>Browser</strong> to open
                it in your own browser, or <strong>Log</strong> to read the server output. Ask for changes in plain
                words and the preview reloads.
              </li>
            </ol>
            <h3>Use your workflows as the back end</h3>
            <p>
              An app can call the workflows in its project instead of keeping its logic in the server code. Its back
              end is then the blocks on your canvas, in any mix of languages, and you can open and change it there.
              Ask Muse for it (<q>make a web app that scores payments with my transaction-analysis workflow</q>) or
              call a workflow yourself:
            </p>
            <figure className="snippet">
              <figcaption>apps/&lt;name&gt;/server/api.ts</figcaption>
              <pre>
                <code>
                  {
                    'import { runWorkflow } from "./workflows.js";\n\napi.post("/score", async (req, res) => {\n  const run = await runWorkflow("transaction-analysis", { values: req.body.amounts });\n  res.json({ risk: run.outputs.risk_out });\n});'
                  }
                </code>
              </pre>
            </figure>
            <ul>
              <li>
                Inputs are keyed by input block id and outputs by output block id. To get a ready-made call for the
                open workflow, choose <strong>Copy this workflow&apos;s API call</strong> in the command palette.
              </li>
              <li>
                The page can also call a workflow directly with <code>POST /api/workflows/&lt;name&gt;</code> and a body
                of <code>{'{ "inputs": { … } }'}</code>; <code>GET /api/workflows</code> lists every workflow&apos;s
                inputs and outputs. A wrong input name gets a 400 that lists the right ones, and a failed run gets a
                422 that names the block that failed.
              </li>
              <li>
                Every call shows up in the <strong>Run trace</strong>, labelled <code>[API name]</code>.
              </li>
              <li>
                These routes work only while Polymuse runs the app, because Polymuse runs the workflows. It hands the
                app a private address and token, so other programs on your computer can&apos;t trigger runs.
              </li>
            </ul>
            <h3>Without Muse</h3>
            <ol>
              <li>
                Choose <strong>New full-stack app</strong> from the command palette (<kbd>Ctrl+K</kbd>) and give it a
                name. Polymuse writes a small working starter and opens its page and Preview.
              </li>
              <li>
                Select <strong>Run</strong> in the Preview. The first time, Polymuse runs <code>npm install</code>;
                then it starts <code>npm run dev</code>.
              </li>
              <li>
                Edit the code. Changes to the server restart it, and changes to the page reload the Preview. Next
                time, start the app from the palette with <strong>Run app: &lt;name&gt;</strong>.
              </li>
            </ol>
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>What goes there</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code>server/api.ts</code>
                  </td>
                  <td>API routes, served under <code>/api</code>. Return JSON; send errors with a status and a message.</td>
                </tr>
                <tr>
                  <td>
                    <code>server/db.ts</code>
                  </td>
                  <td>
                    Tables, created on start. The database is a single file in <code>data/</code>.
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>server/workflows.ts</code>
                  </td>
                  <td>
                    <code>runWorkflow(name, inputs)</code>: calls the project&apos;s workflows (while Polymuse runs the app).
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>src/App.tsx</code>
                  </td>
                  <td>The page. Split it into components under <code>src/</code> as it grows.</td>
                </tr>
                <tr>
                  <td>
                    <code>src/api.ts</code>
                  </td>
                  <td>Typed helpers the page uses to call the API.</td>
                </tr>
              </tbody>
            </table>
            <p>
              It&apos;s an ordinary Node project, so it doesn&apos;t need Polymuse to run. In its folder,{" "}
              <code>npm run dev</code> starts it, and <code>npm run build</code> followed by <code>npm start</code> runs
              the production build. It needs Node 22 or newer. Only the workflow routes need Polymuse.
            </p>
          </>
        )
      }
    ]
  },
  {
    name: "Building workflows",
    sections: [
      {
        id: "by-hand",
        title: "Build without Muse",
        keywords: "manual code yourself by hand without ai new module workflow canvas library",
        body: (
          <>
            <p>
              Muse is optional. Everything it does, you can do yourself with the same tools, and you can switch between
              the two at any point.
            </p>
            <ol>
              <li>
                <strong>Create a module.</strong> Choose <strong>New module</strong> in Services (or{" "}
                <kbd>Ctrl+Shift+N</kbd>), pick a language and a name. Polymuse writes a template: one class whose public
                static methods become functions.
              </li>
              <li>
                <strong>Write a function.</strong> Open the module file from the explorer and add a method. Give every
                parameter a type so the canvas knows what to ask for. Lists and objects travel as JSON text: declare them
                as strings and parse them inside the method.
              </li>
              <li>
                <strong>Save.</strong> Polymuse rebuilds the module and restarts its Gateway. A green status in Services
                means its functions are in the library. If it fails, open Gateway output for the error.
              </li>
              <li>
                <strong>Make a workflow.</strong> Choose <strong>New workflow</strong>, drag functions from the library
                onto the canvas, add Input blocks for your values and an Output block to show the result.
              </li>
              <li>
                <strong>Connect and run.</strong> Drag from an output port to a parameter, set any fixed values in the
                inspector, then press <strong>Run</strong> (<kbd>Ctrl+Enter</kbd>). Select a node to see what it
                received and returned.
              </li>
            </ol>
            <p>
              Return a list of labelled objects, such as <code>[{`{"month": "Jan", "sales": 120}`}]</code>, and the
              Output block draws a chart or a table you can switch between. A Python function that returns a Plotly
              figure&apos;s <code>fig.to_json()</code> draws an interactive plot. The next sections walk through each step
              on the sample project.
            </p>
          </>
        )
      },
      {
        id: "modules",
        title: "Expose a Python function",
        keywords: "author code module python method",
        body: (
          <>
            <p>
              In the sample project, open <code>modules/python-analytics/analytics.py</code>. Add the following method
              inside the existing <code>Analytics</code> class. Its parameter annotation gives the Gateway a numeric
              input to expose.
            </p>
            <figure className="snippet">
              <figcaption>modules/python-analytics/analytics.py</figcaption>
              <pre>
                <code>{"    @staticmethod\n    def double(value: float) -> float:\n        return value * 2"}</code>
              </pre>
            </figure>
            <p>
              Save the file. Watch the Python module restart in Services, then find <code>double</code> in the function
              library. Add it to the canvas, set its input to <code>21</code> in the inspector and run the node. Its
              output should be <code>42</code>.
            </p>
          </>
        )
      },
      {
        id: "inputs",
        title: "Connect inputs",
        keywords: "wire literal default parameter port",
        body: (
          <>
            <p>
              Drag an output port onto a downstream input. The wire makes the second node wait for the first node’s
              result. If several sources could supply the parameter, the engine uses this order.
            </p>
            <dl className="doc-terms">
              <dt>Connected output</dt>
              <dd>A wire supplies the upstream value, even when a literal is saved on the receiving node.</dd>
              <dt>Literal value</dt>
              <dd>
                With the wire removed, the inspector value takes effect. The sample uses a literal threshold of 2 for
                outlier detection.
              </dd>
              <dt>Parameter default</dt>
              <dd>
                When neither a wire nor a literal supplies the input, the engine uses the function default if one
                exists. A missing required value fails the node.
              </dd>
            </dl>
          </>
        )
      },
      {
        id: "debugging",
        title: "Debug a run",
        keywords: "failure error blocked partial trace problems",
        body: (
          <>
            <p>
              The run trace records execution in order. Select the first failed node and compare its resolved inputs
              with its function signature before changing downstream nodes.
            </p>
            <dl className="doc-terms">
              <dt>The run never starts</dt>
              <dd>
                Open Problems and check the graph for cycles, dangling connections or conflicting input edges. Fix the
                structural error and run again.
              </dd>
              <dt>A node is blocked</dt>
              <dd>
                Follow its incoming wires to the failed dependency. Independent branches can still finish, which can
                leave the overall run marked Partial.
              </dd>
              <dt>A function is missing</dt>
              <dd>
                Check its module in Services. Open Gateway output to inspect build or startup errors. Once the module is
                serving, check the function library again.
              </dd>
            </dl>
          </>
        )
      }
    ]
  },
  {
    name: "Reference",
    sections: [
      {
        id: "files",
        title: "Project files",
        keywords: "manifest folder json polymuse.json workflow",
        body: (
          <>
            <p>
              A desktop project is a folder. Open the folder containing <code>polymuse.json</code> to return to its
              modules and saved graphs.
            </p>
            <pre>
              <code>
                {
                  "polymuse.json\nmodules/\n  python-analytics/analytics.py\n  typescript-transforms/src/transformations.ts\nworkflows/\n  transaction-analysis.polymuse.json\n  statistics-pipeline.polymuse.json"
                }
              </code>
            </pre>
            <p>
              The manifest records each module’s language and entry point. The workflow JSON records its node
              references, wires, literal values and canvas layout. Edit a module to change a calculation. Edit a
              workflow to change which calculations run together.
            </p>
          </>
        )
      },
      {
        id: "languages",
        title: "Runtime requirements",
        keywords: "languages java ruby php c# .net typescript javascript node python toolchain",
        body: <RuntimeGuide />
      }
    ]
  }
];

/** What the side index needs: no section bodies cross into the client bundle. */
export const guideIndex = guide.map(({ name, sections }) => ({
  name,
  links: sections.map(({ id, title, keywords }) => ({ id, title, keywords }))
}));
