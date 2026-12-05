/** Server-rendered pages: the deployment dashboard, errors and generated workflow forms. */
import type { Store } from "./state";
import { config, publicUrl } from "./config";
import type { WorkflowContract } from "@polymuse/runtime";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const STYLE = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#141414;color:#e8e8e8;font:14px/1.55 ui-sans-serif,-apple-system,"Segoe UI",sans-serif}
main{max-width:760px;margin:0 auto;padding:56px 24px 96px}
h1{font-size:20px;font-weight:600;margin:0 0 4px;letter-spacing:-.01em}
p.lede{color:#8f8f8f;margin:0 0 32px;font-size:13px}
a{color:#7cc4ff;text-decoration:none}
a:hover{text-decoration:underline}
.row{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid #262626;border-radius:8px;margin-bottom:8px;background:#191919}
.row:hover{border-color:#333}
.dot{width:7px;height:7px;border-radius:99px;flex:none;background:#555}
.dot.live{background:#4ade80}
.dot.failed{background:#f87171}
.dot.building{background:#fbbf24}
.grow{flex:1;min-width:0}
.name{font-weight:550;color:#f0f0f0}
.meta{color:#7a7a7a;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.empty{border:1px dashed #2e2e2e;border-radius:8px;padding:32px;text-align:center;color:#8a8a8a}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;background:#1f1f1f;border:1px solid #2a2a2a;border-radius:5px;padding:2px 6px}
pre{background:#1a1a1a;border:1px solid #262626;border-radius:8px;padding:14px;overflow:auto;font-size:12px;line-height:1.5}
footer{margin-top:40px;color:#666;font-size:12px;display:flex;gap:14px;flex-wrap:wrap}
label{display:block;margin:0 0 6px;font-size:12px;color:#a0a0a0}
input,textarea,select{width:100%;background:#1b1b1b;border:1px solid #2c2c2c;color:#eee;border-radius:6px;padding:8px 10px;font:inherit}
input:focus,textarea:focus{outline:none;border-color:#3d6ea8}
textarea{min-height:72px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}
.field{margin-bottom:14px}
button{background:#2563eb;color:#fff;border:0;border-radius:6px;padding:8px 16px;font-size:13px;font-weight:550;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
button.secondary{background:#242424;border:1px solid #333;color:#ddd}
.card{border:1px solid #262626;background:#191919;border-radius:10px;padding:18px;margin-bottom:14px}
.out{margin-top:16px;white-space:pre-wrap}
.err{color:#f87171;margin-top:12px;white-space:pre-wrap}
`;

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

export function errorPage(title: string, detail: string): string {
  return shell(
    title,
    `<h1>${esc(title)}</h1><p class="lede">${esc(detail)}</p><footer><a href="/">All deployments</a></footer>`
  );
}

export function dashboardHtml(store: Store): string {
  const apps = store.list();
  const rows = apps
    .map((a) => {
      const url = publicUrl(a.slug);
      const when = new Date(a.updatedAt).toLocaleString();
      return `<a class="row" href="${esc(url)}">
        <span class="dot ${a.status}"></span>
        <span class="grow"><span class="name">${esc(a.slug)}</span> <span class="meta">${esc(a.target.kind)}:${esc(a.target.name)}</span></span>
        <span class="meta">${esc(a.hash.slice(0, 8))} · ${esc(a.status)}</span>
      </a>`;
    })
    .join("");
  const empty =
    apps.length === 0
      ? `<div class="empty">Nothing deployed yet.<br><br>From a project: <code>polymuse deploy</code><br>or use <b>Deploy</b> in Polymuse.</div>`
      : rows;
  return shell(
    "polymuse-deploy",
    `<h1>polymuse-deploy</h1>
     <p class="lede">${apps.length} deployment${apps.length === 1 ? "" : "s"} · ${config.domain ? `*.${esc(config.domain)}` : `*.localhost:${config.port}`} · v${config.version}</p>
     ${empty}
     <footer><a href="/v1/health">health</a><span>data: ${esc(config.dataDir)}</span></footer>`
  );
}

/** A plain runnable form for a deployed workflow: no build step, no framework. */
export function workflowPage(slug: string, contracts: WorkflowContract[]): string {
  if (!contracts.length) return errorPage(`No workflows in ${slug}`, "Deploy a workflow from Polymuse to get a form here.");
  const forms = contracts
    .map((c) => {
      const fields = c.inputs
        .map((i) => {
          const label = `<label for="${esc(c.name)}-${esc(i.id)}">${esc(i.label)} <span class="meta">${esc(i.type)}</span></label>`;
          const id = `${esc(c.name)}-${esc(i.id)}`;
          const value = i.default == null ? "" : typeof i.default === "string" ? i.default : JSON.stringify(i.default);
          if (i.type === "number") {
            return `<div class="field">${label}<input id="${id}" data-input="${esc(i.id)}" type="number" step="any" value="${esc(String(value))}"></div>`;
          }
          if (i.type === "text") {
            return `<div class="field">${label}<input id="${id}" data-input="${esc(i.id)}" type="text" value="${esc(String(value))}"></div>`;
          }
          return `<div class="field">${label}<textarea id="${id}" data-input="${esc(i.id)}">${esc(String(value))}</textarea></div>`;
        })
        .join("");
      return `<form class="card" data-workflow="${esc(c.name)}">
        <h1 style="font-size:16px">${esc(c.name)}</h1>
        <p class="lede">${esc(c.description || c.endpoint)}</p>
        ${fields}
        <button type="submit">Run</button>
        <div class="out" hidden></div>
        <div class="err" hidden></div>
      </form>`;
    })
    .join("");

  const script = `
document.querySelectorAll("form[data-workflow]").forEach(function (form) {
  form.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var out = form.querySelector(".out"), err = form.querySelector(".err"), btn = form.querySelector("button");
    out.hidden = err.hidden = true; btn.disabled = true;
    var inputs = {};
    form.querySelectorAll("[data-input]").forEach(function (el) {
      var t = el.closest(".field").querySelector(".meta").textContent.trim();
      var v = el.value;
      if (t === "number") inputs[el.dataset.input] = v === "" ? null : Number(v);
      else if (t === "list" || t === "json") { try { inputs[el.dataset.input] = JSON.parse(v || "null"); } catch (e) { inputs[el.dataset.input] = v; } }
      else inputs[el.dataset.input] = v;
    });
    try {
      var res = await fetch("/workflows/" + encodeURIComponent(form.dataset.workflow) + "/run", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputs: inputs })
      });
      var data = await res.json();
      if (!res.ok || !data.ok) {
        err.textContent = (data.errors && data.errors.length ? data.errors.map(function (e) { return e.message; }).join("\\n") : data.error) || "The workflow failed.";
        err.hidden = false;
      } else {
        out.textContent = JSON.stringify(data.outputs, null, 2);
        out.hidden = false;
      }
    } catch (e) {
      err.textContent = String(e); err.hidden = false;
    } finally { btn.disabled = false; }
  });
});`;
  return shell(slug, `<h1>${esc(slug)}</h1><p class="lede">Workflow${contracts.length > 1 ? "s" : ""} deployed from Polymuse.</p>${forms}<script>${script}</script>`);
}
