"use client";

import { useState } from "react";

const views = [
  {
    name: "Workflow canvas",
    image: "workflow",
    task: "Trace a value",
    description:
      "Follow a wire from the Python analysis to the TypeScript report. The inspector shows the selected node’s inputs and output. Run Trace below the canvas lists the calls in execution order."
  },
  {
    name: "Code editor",
    image: "editor",
    task: "Edit a function",
    description:
      "Open analytics.py from the explorer. Save your changes to rebuild the module and refresh the functions available in the library."
  },
  {
    name: "Gateways",
    image: "services",
    task: "Inspect a running module",
    description:
      "Check the module’s status in Services. Restart its Gateway after a build issue and use Output to inspect the startup logs."
  },
  {
    name: "Terminal",
    image: "terminal",
    task: "Work in the project shell",
    description:
      "Open the integrated terminal to run commands in the project directory while keeping the workflow and its source files in view."
  }
];

export default function ProductView() {
  const [selected, select] = useState(0);
  const view = views[selected];
  return (
    <section id="workspace" className="tour" aria-label="Workspace tour">
      <div className="tour-controls">
        {views.map((v, i) => (
          <button type="button" key={v.image} aria-pressed={selected === i} onClick={() => select(i)}>
            {v.name}
          </button>
        ))}
      </div>
      <div className="tour-body">
        <figure key={view.image}>
          <a href={"/product/" + view.image + ".png"} aria-label={"Open full-size " + view.name + " screenshot"}>
            <img
              width="1440"
              height="900"
              src={"/product/" + view.image + ".png"}
              alt={"Polymuse desktop showing the " + view.name.toLowerCase()}
            />
          </a>
        </figure>
        <div className="tour-note" aria-live="polite">
          <h2>{view.task}</h2>
          <p>{view.description}</p>
          <a href={"/product/" + view.image + ".png"}>View full size ↗</a>
        </div>
      </div>
    </section>
  );
}
