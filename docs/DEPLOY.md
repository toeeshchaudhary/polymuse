# Deployment

How a Polymuse project becomes a URL **on our servers**, for people who will never read a deploy log.

Status: **plan**. Supersedes the earlier local-tunnel sketch. Nothing implemented yet.

---

## 1. The model

Deployment is a hosted service. The user's machine is the **authoring** environment; it is not the
server, and it does not need to stay open.

```
Polymuse (desktop)                     Polymuse Cloud (ours)
──────────────────                     ─────────────────────────────────────────────
project folder                         control plane   Postgres · object storage
  modules/  workflows/  apps/          build workers   Docker, per-language images
  ↓ bundle (source only, ~KBs–MBs)     runner nodes    Docker + cloudflared
upload ──────────────────────────────▶ deploy → release artifact → container → public URL
```

Every deploy returns a URL immediately, builds run on our machines, and the app keeps running
after the laptop closes. Cloudflare **Tunnel** is the ingress: each runner node holds one outbound
tunnel, so nodes need no public IP, no open ports, no load balancer and no certificate management.
Cloudflare terminates TLS and proxies to the node; the node routes by hostname to the right
container.

**Temporary URL is the default.** An anonymous user can deploy from inside Polymuse without an
account and gets a working link in ~40 seconds that expires in 24 hours. Signing in keeps links,
adds production URLs, custom domains and rollbacks.

Product surfaces: **Deploy** (the action), **Preview URL** (temporary, per release) and
**Production URL** (`<slug>.polymuse.app`, promoted).

---

## 2. Vocabulary

| Term | Meaning |
|---|---|
| **Project** | A Polymuse project uploaded to the cloud. Owns releases, env, domains, a volume. |
| **Bundle** | The uploaded tar.gz: `polymuse.json`, `modules/`, `workflows/`, `apps/<target>/`, a manifest. Source only. |
| **Release** | An immutable, content-hashed build of a bundle. Same bundle ⇒ same release ⇒ no rebuild. |
| **Deployment** | One running instance of a release. Has an environment, a hostname, a container and a lifetime. |
| **Preview** | Deployment whose URL is temporary and tied to a release hash. |
| **Production** | Deployment that `<slug>.polymuse.app` currently points at. |
| **Runner** | A machine we operate that runs containers and one `cloudflared` tunnel. |
| **Gate** | A tiny per-deployment reverse proxy on the runner: request counts, rate limits, protection, health errors. |
| **Build worker** | A short-lived container that turns a bundle into a release artifact. |

---

## 3. What can be deployed

Deploying is per **target**, not per project. The dialog lists targets; the CLI takes one.

| Target | Source | Visitor sees | Build |
|---|---|---|---|
| **App** | `apps/<name>/` | The full-stack app | `npm ci`, `npm run build` |
| **Workflow** | `workflows/<name>.polymuse.json` with input/output nodes | A generated form (no build step) | none |

A project can have both. The default target is the app if one exists, else the workflow that was
last opened. A release contains only the chosen target plus every module it reaches (computed from
the workflow DAG and the app's `/api/workflows` calls), so we do not ship unrelated code.

---

## 4. Deploy flow

```
1  Seal      desktop collects the target, modules, workflows, env keys → tar.gz, sha256
2  Upload    POST /v1/projects/:id/releases (multipart, resumable, ≤50 MB)
3  Build     worker extracts, installs, builds modules and app, writes release artifact
4  Release   artifact stored by hash; build log archived; release immutable
5  Schedule  control plane picks a runner with capacity for the release's runtime image
6  Run       runner pulls artifact (cached by hash), starts container, waits for health
7  Route     DNS record + tunnel ingress for the hostname; Gate starts counting
8  Verify    control plane fetches the public URL; only then is it "live"
```

Steps 1–2 happen in the desktop process (or CLI). 3–8 are server-side. Every phase emits a
structured event:

```ts
interface DeployEvent {
  deployment: string;
  phase: "sealing" | "uploading" | "queued" | "building" | "packaging" | "starting" | "routing" | "verifying" | "live" | "failed" | "stopped";
  message: string;              // one plain sentence, shown verbatim
  progress?: number;            // only when real (upload bytes, build steps)
  at: string;
  error?: DeployError;
}

interface DeployError {
  phase: string;
  code: string;                 // stable: "npm_install_failed", "tsc_error", "module_build_failed", …
  message: string;              // plain language, no stack
  file?: string;                // project-relative
  line?: number;
  logTail?: string[];           // last 40 lines, for Details
}
```

### 4.1 Temporary vs production

| | Preview (default) | Production |
|---|---|---|
| URL | `<slug>-<hash6>.polymuse.app` | `<slug>.polymuse.app` |
| Account | optional (anonymous = 24 h) | required |
| Lifetime | 7 days signed in, 24 h anonymous | until replaced or deleted |
| Data | ephemeral volume (seeded from production on first deploy) | persistent per project |
| Protection | public by default; passcode or owner-only optional | public; optional passcode |
| Promote | `Deploy to production` re-points the alias at this release | — |

Anonymous deploys exist because the first deploy must be free of friction: no sign-up, no card.
Limits (per IP): 3 deploys/24 h, 2 concurrent builds, one running app, 256 MB, 30 min TTL extension
once. The URL banner says "Expires in 23h · Sign in to keep it".

---

## 5. Architecture

```
                        ┌──────────── Cloudflare (DNS, TLS, WAF) ─────────────┐
                        │  *.polymuse.app  ·  custom hostnames (SaaS)         │
                        └───────────────┬─────────────────────────────────────┘
                                        │ tunnel (outbound only)
┌───────────────────────────────────────┼───────────────────────────────────────────────┐
│ control plane (Node/TS service)       │                                               │
│  api/ auth/ projects/ releases/       │   ┌────────── runner node ───────────────┐    │
│  deployments/ env/ domains/ billing   │   │ cloudflared (one tunnel, remote cfg) │    │
│  scheduler (bin-pack, single region)  │   │ ingress: host → 127.0.0.1:<gatePort> │    │
│  janitor (TTL, orphans, volumes)      │   │ agent (poll + WS): docker, logs,     │    │
│  Postgres · S3/R2 · job queue         │   │        health, artifact cache        │    │
└───────────────┬───────────────────────┘   │ Gate1 ─▶ container ─▶ app:3000       │    │
                │ build jobs                │ Gate2 ─▶ container ─▶ app:3000       │    │
                ▼                           └──────────────────────────────────────┘    │
┌───────────────────────────── build workers ─────────────────────────────────────────┐
│ docker run polymuse/build:<langset>  → install, module builds, app build → artifact  │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

Three services, self-hosted, all in the existing `docker-compose.yml`:

| Service | Stack | Why |
|---|---|---|
| `services/cloud` (control plane) | Node + Fastify, Postgres (`pg` + SQL migrations), S3 client (R2 or MinIO), no Redis (Postgres `FOR UPDATE SKIP LOCKED` queue) | Matches the repo's TS; small ops surface |
| Build worker | Node + Docker CLI, same image definitions as the runtime | Reuses `packages/runtime` build steps |
| `polymuse-agent` (runner daemon) | Node + Dockerode + `cloudflared` | Polls control plane; no inbound ports |

**Reuse, not rewrite.** `packages/runtime` (extracted from `apps/desktop/src/main`: `languages.ts`,
`gg.ts`, `gateways.ts`, `apps.ts`, `project.ts`, `workflow-api.ts`, Electron-free) becomes the
single implementation of "build a module", "start gateways", "serve workflows API" and "start the
app". The desktop, the build worker and the runtime container all import it. One bug fix, three
places fixed.

### 5.1 Runner node and ingress

One remotely-managed Cloudflare Tunnel per node (token stored in the node's service env):
`cloudflared tunnel run --token …`. The control plane owns the ingress config via the Cloudflare
API (`PUT /accounts/:id/cfd_tunnel/:id/configurations`), so nodes never hold routing state:

```yaml
ingress:
  - hostname: invoice-4f2a.polymuse.app
    service: http://127.0.0.1:41001
  - hostname: invoice.polymuse.app
    service: http://127.0.0.1:41002
  - service: http_status:404
```

Each deployment has a **Gate** on the runner: a ~200-line `node:http` proxy that owns

- the stable local port the tunnel points at (the container can restart without DNS changes),
- request/visitor counters (honest, in-memory, per deployment),
- rate limiting (60 req/min/IP, burst 30) and optional passcode / owner-only protection,
- a branded 502 while the app is restarting ("Polymuse is restarting this app"),
- `x-forwarded-*`, a `no-transform` hint for SSE, and log capture.

DNS: one proxied CNAME per hostname to `<tunnel-uuid>.cfargotunnel.com`, created via the Cloudflare
API. Moving a deployment to another runner updates the CNAME (TTL 60). Production promotion updates
the alias's CNAME and the two tunnel configs; previews are never repointed.

**Cloudflare limits to design around:** origin response timeout is 100 s (send headers early:
SSE heartbeat at 5 s for long workflow runs), request body limit 100 MB (our cap is 50 MB),
WebSockets are supported, and quick HTTP retries are at Cloudflare's discretion — apps must be
idempotent or we pin retries at the Gate.

### 5.2 Container runtime

The runtime image contains the runtimes for the languages in the release and nothing else:
`polymuse/runtime:node`, `:node-python`, `:node-jvm`, `:node-dotnet`, `:all`. The build worker picks
the smallest image that covers the release's module runtimes; the scheduler only places a
deployment on a node that has that image (warm cache), pulling it otherwise.

Per deployment:

```
docker run -d --name pm-<deploymentId> \
  --memory 512m --cpus 1 --pids-limit 256 --read-only \
  -v /var/polymuse/artifacts/<releaseHash>:/app:ro \
  -v /var/polymuse/data/<projectId>:/data \
  -p 127.0.0.1:<gatePort>:3000 \
  -e PORT=3000 -e NODE_ENV=production -e DATA_DIR=/data \
  -e POLYMUSE_WORKFLOW_API=http://127.0.0.1:7077 -e POLYMUSE_TOKEN=<per-release> \
  --health-cmd "curl -fsS localhost:3000/health" \
  polymuse/runtime:node-python
```

The image's entrypoint is `packages/runtime`'s server mode: it starts one `gg` per module on
loopback ports, waits for MCP readiness, starts the workflow sidecar (the same `WorkflowApi`
contract the desktop uses), then the app. It reports readiness on stdout
(`@@polymuse ready`) and handles `SIGTERM` by stopping the tree. No Electron, no filesystem
assumptions outside `/app` and `/data`.

User code is untrusted: containers only (never host processes), read-only root, no host mounts
except the two volumes, per-project bridge network, egress allowed (package APIs) but capped
with `--ulimit`/TC later, log rotation at 10 MB × 3.

### 5.3 Build system

A build is `docker run --rm -v <src>:/src -w /src polymuse/build:<langset> polymuse-build`:

1. `npm ci --no-audit --no-fund` if a lockfile exists, else `npm install`.
2. Module builds via `packages/runtime/languages.ts` (esbuild for TS, `javac -parameters` for Java,
   `dotnet publish`, etc.) and `.d.ts` generation.
3. `npm run build` for the app; copy `dist/`, `server/`, `package.json`, lockfile, module targets,
   `workflows/` into the artifact.
4. Workflow-only releases skip 1–3 and generate the form app (§7).

Artifacts are tar.gz by release hash in R2; runners cache them on local disk (LRU, 20 GB). Build
cache key = target + modules + workflows + lockfile + runtime image tag; an unchanged bundle that
was built before returns the existing release in under a second.

Builds are queued per project (max 1) and globally (max CPU-bound workers). A build that exceeds
10 minutes is killed with `build_timeout` and the log archived.

---

## 6. CLI

`@polymuse/cli`, bin `polymuse`. The same engine as the in-app flow, over the same HTTP API.
Auth: `polymuse login` uses a device flow (opens the browser, polls, stores a token in
`~/.polymuse/config.json`, mode 0600). CI uses `POLYMUSE_TOKEN`.

```
polymuse login | logout | whoami
polymuse deploy [target] [--prod] [--env preview|production] [--json] [--no-wait]
polymuse status [--json]
polymuse logs <deployment> [-f] [--json]
polymuse promote <deployment>
polymuse rollback [--to <release|deployment>]
polymuse open [deployment]
polymuse env list | env set K=V … | env rm K | env pull
polymuse domains add <host> | domains list | domains rm <host>
polymuse releases list | releases inspect <id>
polymuse destroy <deployment> | projects list | projects rm
polymuse build            # release only, no deploy; prints the release hash
polymuse doctor           # local project validity + auth + network; exit 3 if blocked
```

`deploy` prints the story, `--json` prints NDJSON events then the final `Deployment`; exit codes
`0` ok, `1` failed, `2` usage, `3` preflight, `4` auth, `5` build, `6` runtime, `7` quota.
`--no-wait` returns after upload, so CI can do other work. `polymuse deploy` inside a project with
no `.polymuse.json` infers the target; `--target` overrides.

The desktop installer puts the `polymuse` shim on the integrated terminal's `PATH`, so the same
commands work inside Polymuse's terminal and in a normal shell. Same engine ⇒ the Deployments view
updates live whichever door was used.

---

## 7. Workflow deployments

A workflow with input/output nodes is already a form in the IDE (`app/` block). On the server it
needs no build: a generated dependency-free page (inline HTML/CSS/JS, ~250 lines) served by a
`node:http` server that proxies to the in-container workflow sidecar:

```
GET  /workflows              contract (inputs, outputs, labels, types)
POST /workflows/<name>/run   { inputs } → { ok, status, durationMs, outputs, errors }
```

- Rendered fields match input types: number, text, list/JSON, CSV; outputs render as text, table,
  JSON or image, with the same honest `success` / `partial` / `failed` states as the IDE.
- The workflow token stays inside the container; the browser only talks to the page.
- Runs are serialised (engine concurrency 1) with a queue; the page shows "one request at a time".
- No `npm install`, so a workflow deploy is live in seconds — the right default for the non-coder
  who built a canvas and wants to show it to someone.

If the workflow references an external MCP server, the release records the endpoint and requires
the secret to be set as an env var; preflight says so in plain words.

---

## 8. Data, state, files

| Thing | Where |
|---|---|
| Users, projects, releases, deployments, env keys, domains, runners | Postgres |
| Bundles + release artifacts + archived build logs | R2 / MinIO (`s3://polymuse/{bundle,release,log}/<hash>`) |
| Live deploy state | Postgres rows + in-memory in the control plane; the runner is authoritative for processes |
| App data | `/var/polymuse/data/<projectId>` on the runner, mounted at `/data`; survives releases |
| Preview data | ephemeral volume per deployment, deleted with it (seeded from production on first preview) |
| Secrets | Postgres, encrypted with a KMS key (or `age`-encrypted file in v1); injected as env at start, never in artifacts |
| Logs | Tail in Postgres (10k lines/deployment), full log in R2; SSE stream while live |
| Metrics | Prometheus on the control plane and agent; Grafana later |

`deployments` is the central table:

```sql
id, project_id, release_id, env('preview'|'production'), status, hostname,
url, created_at, expires_at, runner_id, container_id, gate_port,
cpu, memory, volume_id, protection('public'|'passcode'|'owner'), passcode_hash,
error_code, error_message, requested_by, promoted_from
```

Production is an alias row (`projects.production_deployment_id`), so "promote" is a pointer move
plus DNS/ingress update, and "rollback" points it at an older deployment still running or restarts
its release.

---

## 9. Security and abuse

- **Auth**: magic link + GitHub OAuth; sessions are `httpOnly` cookies, API tokens hashed at rest.
- **Anonymous tier**: IP + browser fingerprint rate limits, 24 h TTL, no custom domains, no env
  secrets, lower CPU, and a CAPTCHA (Turnstile) after 2 deploys.
- **Isolation**: containers, read-only root, no host PID/IPC, per-project network, resource caps.
  Add gVisor for the anonymous tier before opening sign-ups widely.
- **Build sandbox**: build containers also untrusted, no network after install phase (offline step
  for `npm run build`), 10 min cap.
- **Uploads**: 50 MB, 5k files, path traversal checks, symlink rejection, executable-bit mask.
- **Egress**: allow-list for install (`registry.npmjs.org`, PyPI, Maven, NuGet, Packagist, RubyGems)
  during build; runtime egress open but metered (abuse signal: proxy/miner traffic).
- **Protection at the Gate**: passcode (6 digits, HMAC cookie), owner-only (session cookie), rate
  limits, request body cap, no directory listing, security headers, `noindex` on previews.
- **Secrets**: never logged, redacted in build output, not included in bundles; `env pull` is
  explicit.
- **Cloudflare** terminates TLS and gives WAF/DDoS; origin is reachable only through the tunnel.
- **Tenant boundaries**: every query scoped by user/org; signed artifact URLs expire in 5 min.

---

## 10. In-app UX

Placement matches VS Code/DESIGN.md, no new visual language:

1. **Deploy button** in the App Preview toolbar and in the workflow App view header, labelled
   **Deploy** with a cloud-up icon. Not "share" — the link is durable.
2. **Command palette**: `Deploy: Deploy…`, `Deploy: Deploy to production`, `Deploy: Open URL`,
   `Deploy: Copy URL`, `Deploy: Logs`, `Deploy: Rollback`, `Deploy: Sign in`.
3. **Status bar** item while anything is live: success dot + `Live · invoice` (no accent blue).
4. **Deployments view** in the Workflows sidebar section: rows of target, status, URL, age, menu
   (open, copy, logs, protect, promote, stop). Recent releases below a divider. No new
   activity-bar icon.
5. **Muse tool** `deploy({target?})` → `{ url, release, expiresAt }`, so "put this online" works.

The dialog (480 px, `dialog` token), anonymous path:

```
┌ Deploy ──────────────────────────────────────────────┐
│  Invoice App                     apps/invoice       │
│  React + Express · 2 modules · 1 workflow            │
│                                                      │
│  [ Deploy ]                        [ Sign in ]       │
│                                                      │
│  ✓ Packaged            412 KB                        │
│  ✓ Uploaded            0.4 s                         │
│  ◐ Building…           Installing packages           │
│    · Built app                                       │
│    · Starting                                        │
│                                                      │
│  Free preview · expires in 24 hours                  │
│  No account needed. Sign in to keep it.              │
└──────────────────────────────────────────────────────┘
```

Live:

```
  https://invoice-4f2a.polymuse.app      [copy] [open] [QR]
  ● Live · 12s · 4 requests
  24h preview · [Deploy to production] [Stop]
```

Rules: one primary action per state; sentence case; 26 px controls; never show npm or Docker
output unless Details is opened; no fake progress; no invented numbers; reduced-motion safe;
keyboard `⌘↵` deploys, `⌘C` copies, `Esc` closes; every failure has a fix or a next step. Build
errors carry `{file,line}` and open the file on click; every failure offers **Ask Muse to fix it**
(the phase, code and last 40 log lines are preloaded into the prompt).

### 10.1 Error translation

Server-side, so we can structure real build failures instead of regexing logs on the client.

| Code | Shown |
|---|---|
| `npm_install_failed` | "A package the app needs couldn't be installed. [Details] [Ask Muse]" |
| `tsc_error` | "TypeScript error in `src/foo.ts:42`. [Open file]" |
| `module_build_failed` | "The `analytics` module (Python) failed to build. [Details]" |
| `runtime_missing` | "This project uses Java, which isn't enabled on your plan yet." |
| `app_build_failed` | "The app built, but `npm run build` failed. [Details] [Ask Muse]" |
| `app_start_failed` | "The app started and stopped. Its log has the reason. [Details]" |
| `health_timeout` | "The app didn't answer within 60 s. [Details] [Restart]" |
| `quota_exceeded` | "You've used today's free deploys. Sign in for more." |
| `bundle_too_large` | "This app is 63 MB; the limit is 50 MB. [What's included]" |
| `external_service` | "A service this workflow calls is unreachable. [Details]" |

---

## 11. API (control plane)

```
POST /v1/auth/device                     → { deviceCode, userCode, url }
POST /v1/auth/device/token               → { token }        (poll)
GET  /v1/me
GET  /v1/projects
POST /v1/projects                        { name } → project
POST /v1/projects/:id/releases           multipart bundle → { release, cached }
GET  /v1/projects/:id/releases
POST /v1/projects/:id/deployments        { releaseId, env } → deployment
GET  /v1/deployments/:id
GET  /v1/deployments/:id/events          SSE
GET  /v1/deployments/:id/logs            SSE | text
POST /v1/deployments/:id/promote
POST /v1/deployments/:id/restart
DELETE /v1/deployments/:id
GET  /v1/projects/:id/env                (keys + values for owners)
PUT  /v1/projects/:id/env
POST /v1/projects/:id/domains            { host }
GET  /v1/projects/:id/usage
POST /v1/anonymous/deployments           multipart bundle → { deployment, expiresAt }
GET  /v1/health
```

Bundles are uploaded with a content hash; a repeat upload returns the existing release
(`cached: true`) and skips the build entirely. Webhook/CI usage is the same API with a token.

---

## 12. Operations, cost, scale

- **v1 footprint**: 1 control-plane VM + 1–2 runner nodes + 1 builder, Postgres, R2. All in
  `docker-compose.yml` for self-hosting; production on Fly/Railway/Hetzner is a phase-4 choice,
  not a dependency.
- **Per app**: ~150–250 MB RSS idle (Node + Python `gg` + app), 0.25–0.5 vCPU. A 16 GB runner
  handles ~40–60 small apps. Bin-pack by memory; one deployment per project per environment.
- **Builds** dominate cost: cache by hash, reuse node_modules when the lockfile is unchanged
  (extract from the previous artifact), and cap anonymous builds.
- **Idle scale-to-zero** (phase 5): stop containers after 30 min without requests, wake on the
  next request via the Gate (which holds the request while starting). Saves most of the RAM.
- **Backups**: nightly `pg_dump` to R2 + object versioning; volumes snapshotted weekly.
- **Observability**: Prometheus metrics (`deploy_duration`, `build_duration`, `container_restarts`,
  `gate_requests`, `runner_memory`), structured logs, alert on build failure rate and runner
  capacity.
- **Regions**: single region at launch; a region is a runner pool + tunnel, and the scheduler
  places by region later. Build workers are region-local.

---

## 13. Phases

| Phase | Scope | Done when |
|---|---|---|
| **0. Extract runtime** | `packages/runtime` from desktop main (languages, gg, gateways, apps, project, workflow-api) behind `RuntimeEnv`; desktop imports it; no behaviour change | desktop smoke passes; no `electron` import in the package |
| **1. Walk the dog** | `services/cloud` minimal (auth-less single user), bundle upload, one build worker, one runner with agent + cloudflared, app deploys, Gate, SSE logs, CLI `deploy/status/logs/open` | `polymuse deploy` from a laptop yields a public URL; app survives the laptop closing |
| **2. Preview + production** | accounts, previews vs production, promote/rollback, env vars, DNS + tunnel automation, workflow deploys, TTL janitor | a non-coder deploys a workflow in <45 s and gets a lasting URL |
| **3. Desktop integration** | IPC + Deploy dialog, status bar, Deployments view, error translation, Muse tool, anonymous tier + Turnstile | the whole flow works from the UI with no terminal |
| **4. Domains + polish** | custom hostnames (Cloudflare for SaaS), passcodes/protection, logs drawer, usage/quotas, billing hooks | a user points their own domain at an app |
| **5. Scale** | multi-node scheduling, image cache, scale-to-zero, gVisor for anonymous, regions, backups/restore drill | 100 apps on 3 nodes, p95 deploy < 90 s |

Phases 1–3 are the product. Phase 4 is the "real app" milestone. Phase 5 is operations.

---

## 14. Non-goals (v1)

- Serving deployments from the user's machine (the local `Run app` preview already covers iteration;
  no tunnels on the desktop).
- Collaborative editing, teams/orgs (single-user accounts first).
- Static-only optimization (everything is a container; a static deploy is a special case later).
- Serverless functions as a separate primitive (a workflow is the primitive).
- Multi-region, autoscaling beyond bin-packing, blue/green (rollback is a pointer move).
- Marketplace/billing implementation (hooks only).

---

## 15. Open decisions

1. **Anonymous deploys** — yes/no? Recommendation: yes, 24 h, it is the whole pitch for a
   non-coder. Cost: abuse surface; mitigate with Turnstile + 1 running app per IP.
2. **Domain** — `polymuse.app` (or `.dev`). Subdomain scheme: `<slug>-<hash6>` previews,
   `<slug>` production.
3. **Build location** — server-side only (recommended: reproducible, laptop needs no toolchains) or
   allow uploading a locally built artifact for speed?
4. **Language tiers** — which runtimes ship in v1 images? Recommendation: Node + Python (the two
   verified demo modules), add JVM/.NET after; PHP/Ruby last.
5. **Persistence for previews** — ephemeral (recommended) or copy of production data?
6. **Free tier limits** — 3 deploys/day, 1 project, 24 h previews; paid adds production URLs,
   domains, persistent data. Confirm before building quotas.
7. **Cloudflare account model** — one account, one zone, per-node remotely-managed tunnels
   (recommended) vs per-deployment tunnels.

---

## 16. Docs to update when this lands

| Change | Update |
|---|---|
| New package `@polymuse/runtime`, `@polymuse/cli`, `services/cloud` | `ARCHITECTURE.md`, `README.md` repository map, `docs/README.md` |
| New IPC surface | `packages/ide-protocol/src/index.ts`, `ARCHITECTURE.md` |
| New Muse tool | `AGENT-PLAN.md`, website **Build with Muse** |
| User-visible deploy | `PRD.md` status table, website guide (**Deploy** section with preview/production caveats) |
| New commands | `README.md`, `CREATING-NODES.md` when it affects manual runs |
