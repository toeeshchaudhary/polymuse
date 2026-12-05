import { Icon } from "./Icon";

const runtimes = [
  [
    "Python",
    "Python interpreter",
    "Add typed static methods to the module. The template includes the project metadata used for discovery."
  ],
  [
    "TypeScript",
    "Node.js",
    "Polymuse compiles your source with esbuild and writes the declaration file the Gateway uses to discover exports."
  ],
  [
    "JavaScript",
    "Node.js",
    "Export the module class. The desktop build generates its companion declarations for the Gateway."
  ],
  [
    "Java",
    "JDK with javac and jar",
    "The build preserves parameter names and packages the classes in a versioned JAR."
  ],
  ["C#", ".NET SDK", "The template builds a .NET assembly. The SDK supplies the compiler for the build step."],
  ["PHP", "Thread-safe PHP on Windows", "The template pairs a namespaced class with Composer autoload metadata."],
  [
    "Ruby",
    "Ruby interpreter",
    "Define class methods in the generated Ruby module and start its Gateway from the Services view."
  ]
];

export function SourceGuide() {
  return (
    <section className="chapter source-chapter">
      <figure className="source-panel">
        <figcaption className="filebar">analytics.py</figcaption>
        <pre>
          <code>
            <span className="kw">class</span> Analytics:{"\n    "}
            <span className="annotation">@staticmethod</span>
            {"\n    "}
            <span className="kw">def</span> <span className="fn">double</span>(value: <span className="type">float</span>) -&gt;{" "}
            <span className="type">float</span>:{"\n        "}
            <span className="kw">return</span> value * 2
          </code>
        </pre>
        <div className="signature">
          <code>double(21)</code>
          <span aria-hidden="true">→</span>
          <code>42</code>
        </div>
      </figure>
      <div className="narrative">
        <h2>From source file to canvas node.</h2>
        <p>
          Start with a module template and give your function a name and parameters. On save, Polymuse rebuilds the
          module as needed and restarts its Gateway.
        </p>
        <p>
          The library discovers the exposed methods over MCP. Drop a function onto the canvas, supply a value or connect
          an upstream output, then inspect the result.
        </p>
      </div>
    </section>
  );
}

/** Intro and per-language toolchain list; the guide supplies the section and its heading. */
export function RuntimeGuide() {
  return (
    <>
      <p>
        A project can contain modules in all seven supported languages. Each gets its own Gateway, so you can restart a
        module and read its logs independently. Expand a language for its template and toolchain requirements.
      </p>
      <div className="runtime-list">
        {runtimes.map(([name, tool, detail]) => (
          <details key={name}>
            <summary>
              <Icon name="chevron" />
              <strong>{name}</strong>
              <span>{tool}</span>
            </summary>
            <p>{detail}</p>
          </details>
        ))}
      </div>
    </>
  );
}
