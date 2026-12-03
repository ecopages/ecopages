# ecopages bundle benchmark

Lean [mitata](https://github.com/evanwashere/mitata)-based benchmark suite for the **kitchen-sink** project
(`playground/kitchen-sink`) — the full integration demo app, not a synthetic
fixture. All benches read from the real `src/` tree and use
`kitchen-sink-config.ts` (same factory as `eco.config.ts`).

## What is being built

| Layer                                    | Kitchen-sink?    | Notes                                                                                                      |
| ---------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| **Sources**                              | Yes              | `playground/kitchen-sink/src/**` — all pages, layouts, handlers                                            |
| **Config**                               | Yes              | `createKitchenSinkConfig()` — Kita, React, Lit, Ecopages-JSX, MDX, image processor, PostCSS/Tailwind       |
| **Server entry**                         | Yes              | Real `app.ts` (API routes, WebSocket handler, explicit views)                                              |
| **E2E build (`buildStatic`, `SSG.run`)** | Yes              | Full route tree — all static pages, Lit fetch server, image pipeline                                       |
| **Micro segments**                       | Sample pages     | Per-operation timing on one page per integration (not the full tree)                                       |
| **Output dirs**                          | Usually isolated | `dist/__bench-*` / `.eco/__bench-*` so benches don't clobber `dist/`; one scenario uses production `dist/` |

## Scope (what we measure, what we don't)

**In scope (this bench):**

- `BrowserBundleService.bundle()` cost for the four HMR scenarios that the
  watcher actually triggers
- Production build cost (single page and all pages, minify + treeshake)
- **Route-module in-process cache** warm import cost (`build-speed-bench.ts`)
- **Static production build segments** (`static-build-bench.ts`):
  server-entry Rolldown cold, route-module Rolldown cold vs warm import,
  `StaticSiteGenerator.run`, and full `buildStatic` cold
- **Node end-to-end HMR** (`hmr-e2e-bench.mts`): page edit-to-DOM and CSS-discovery edit-to-DOM latency through a real development server
- Heavy-library scenario (page that pulls in `react-dom`, `lit`, `kitajs`,
  `mdx` and the ecopages core)
- Cross-integration cost: a representative page per integration
  (React simple, React server-metadata, React server-files, KitaJS,
  KitaJS dynamic route, Lit, Ecopages-JSX)
- Heap stability across 100 rebuilds

**Out of scope:**

- Bun HMR numbers. This benchmark exercises the Node runtime and does not collect Bun results.
- Per-plugin micro-benchmarks. Sub-millisecond cost doesn't justify a
  bench harness.

## Run

```bash
# Run the bench (gated by ECOPAGES_BENCH=1; runs from kitchen-sink package root)
pnpm test:bench

# Run one environment only
ECOPAGES_BENCH=1 pnpm --filter @ecopages/kitchen-sink exec tsx bench/run.mts --env development
ECOPAGES_BENCH=1 pnpm --filter @ecopages/kitchen-sink exec tsx bench/run.mts --env production

# Diff against the committed baseline
pnpm test:bench:compare

# Process-level startup benchmark (isolated artifact scopes + Playwright)
# Requires Playwright Chromium: pnpm exec playwright install chromium
# The runner binds the dev server to 127.0.0.1 so browser probes match the Node default hostname behavior on macOS.
ECOPAGES_BENCH=1 pnpm test:bench:startup
pnpm test:bench:startup:compare

# End-to-end HMR edit-to-DOM benchmark (Node dev server + Playwright Chromium)
pnpm test:bench:hmr

# SSR throughput of `ecopages start` (autocannon); --runtime bun and --cache are optional
pnpm test:bench:ssr
ECOPAGES_BENCH=1 node --experimental-strip-types playground/kitchen-sink/bench/ssr-bench.mts --runtime bun
```

Each bench group runs under the `NODE_ENV` it measures, one process per environment:

| Environment   | Groups                                                         | Measures            |
| ------------- | -------------------------------------------------------------- | ------------------- |
| `development` | `hmr-bench`, `integration-bench`, `heavy-bench`, `memory-snap` | dev-server rebuilds |
| `production`  | `build-bench`, `static-build-bench`, `build-speed-bench`       | `ecopages build`    |

`pnpm test:bench` runs the development process, then the production process, and merges their reports. They never share a process: `react` picks its development or production build from `NODE_ENV` on first import, so switching it mid-run would mix the two and break React renders. Scenario names must be unique across environments.

The cold `buildStatic` scenarios create a fresh config, and so a fresh app runtime, for every iteration, as `ecopages build` does in a new process. The route-module compile and import scenarios use their own `dist/__bench-route-modules__` dirs, cleared once per process: under `NODE_ENV=production` the module loader imports from the server-module map a finished build leaves behind, so sharing dirs with `buildStatic` would time a cached import instead of a compile.

Without the gate, `run.mts` exits immediately. The bench never runs in default CI, but `pnpm run typecheck` type-checks the bench sources through `bench/tsconfig.json`, so they keep up with core API changes.

By default, mitata prints its console report (boxplots/tables) and `run.mts` adds a compact
median/p99 summary. Results are also written to `results/mitata-bench.json`. Set
`ECOPAGES_BENCH_FORMAT=json` for JSON-only mitata output (useful in CI). Set
`ECOPAGES_BENCH_VERBOSE=1` to keep core/image-processor info logs during bench runs.
The runner flushes its report and exits explicitly after completion, so development
workers or plugin handles cannot keep the terminal command alive.

## Output

| File                              | Purpose                                                                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results/mitata-bench.json`       | Raw mitata report from the latest run. Gitignored (regenerate freely).                                                                                            |
| `results/mitata-bench.<env>.json` | Report of one environment's process (`development`, `production`), merged into `mitata-bench.json`. Gitignored.                                                   |
| `results/hmr-e2e-bench.json`      | Node HMR edit-to-DOM samples and median/p95 summaries. Gitignored (regenerate freely).                                                                            |
| `results/bench-baseline.json`     | **Versioned** committed baseline. The source of truth for "where the bundle path was before optimization". Regenerate with `pnpm test:bench:baseline` and commit. |

The consolidated baseline diff (`pnpm test:bench:compare`) reads
`results/bench-baseline.json` and compares it against the latest
`results/mitata-bench.json` using `scripts/compare-baseline.ts`.

## Versioning policy

`bench-baseline.json` is **committed**. Update it intentionally:

1. Land optimization work in a PR
2. Run `pnpm test:bench` locally
3. If numbers improve (or are within noise), update the baseline:
    ```bash
    pnpm test:bench:baseline
    git add playground/kitchen-sink/bench/results/bench-baseline.json
    ```
4. Mention the deltas in the PR description

This gives a versioned history of bundle-path perf over time.

## Current baseline (per-environment runs, 2026-11-14)

Measured with `pnpm test:bench` on Node 24.22.0, Apple M4, after the bench moved to one process per `NODE_ENV`. `results/bench-baseline.json` holds every scenario; the sections below it are historical and were measured on other hosts, with the development groups running under `NODE_ENV=production`, so they do not compare one to one.

Development groups (`NODE_ENV=development`):

```
Scenario                                          | median (ms) | p99 (ms)
--------------------------------------------------|-------------|---------
React page rebuild                                 |        5.95 |    10.0
layout rebuild                                     |        6.38 |    13.1
concurrent rebuilds (5 parallel)                   |        5.96 |    10.5
no-op rebuild                                      |        5.87 |    10.2
watch-session loop (10 sequential saves)           |        75.5 |    89.2
React / React server-metadata / server-files       | 6.09 / 1.91 / 2.03 |
KitaJS (page, transitions, postcss, dynamic route) | 5.8 - 7.1   |
Lit                                                |        9.76 |    14.2
Ecopages-JSX                                       |        9.87 |    14.3
heavy React page                                   |        24.5 |    24.9
```

Production groups (`NODE_ENV=production`):

```
Scenario                                          | median (ms) | p99 (ms)
--------------------------------------------------|-------------|---------
production single page (minify + treeshake)        |        5.44 |     9.0
production all pages (minify + treeshake + split)  |        4.81 |     8.1
server entry bundle cold (app.ts)                  |        23.2 |    26.9
route-module rolldown cold (index.kita.tsx)        |        10.1 |    14.3
route-module warm import (index.kita.tsx)          |       0.038 |   0.040
StaticSiteGenerator.run cold (unified graph)       |         816 |     859
buildStatic cold (full app, isolated dist)         |       1,351 |   1,386
```

## SSR throughput baseline (`ecopages start`, 2026-11-14)

`ssr-bench.mts` builds the kitchen-sink once into `dist-bench-ssr` (`ecopages build --config bench/ssr-bench.eco.config.ts`), starts `ecopages start` on a free port as a child process, and drives each route with [autocannon](https://github.com/mcollina/autocannon): 2 s warm-up, then 10 s at 10 connections. Override with `ECOPAGES_SSR_BENCH_DURATION`, `ECOPAGES_SSR_BENCH_WARMUP` and `ECOPAGES_SSR_BENCH_CONNECTIONS`. The server child is always stopped, and `dist-bench-ssr` removed, even when the run fails. The run fails if any route reports an error, timeout or non-2xx response. It is not part of the mitata run, because autocannon owns its timing.

**Static versus per-request.** `ecopages build` pre-renders every page to `dist/client/*.html`, but `ecopages start` does not serve those files for page routes. It renders a page on its first request and answers later requests from an in-memory page cache (`X-Cache: MISS`, then `HIT`). Benchmarking the default config would therefore measure a cache lookup. The bench config `bench/ssr-bench.eco.config.ts` sets `cache: { enabled: false }`, so every request renders its page (`X-Cache: DISABLED`). `--cache` (or `ECOPAGES_BENCH_SSR_CACHE=1`) leaves the cache on and measures the hit path.

| Route name            | Path                                     | Why                                                     |
| --------------------- | ---------------------------------------- | ------------------------------------------------------- |
| `kita`                | `/`                                      | Kita page                                               |
| `kita-dynamic`        | `/patterns/middleware`                   | Kita page with `cache: 'dynamic'` and middleware locals |
| `kita-explicit-view`  | `/latest`                                | Explicit `app.get` route using `ctx.render`             |
| `react`               | `/react-lab`                             | React page                                              |
| `lit-ssr`             | `/variant-lit`                           | Small single-integration Lit page                       |
| `matrix-lit`          | `/integration-matrix/lit-entry`          | Multi-integration matrix page (about 16 islands)        |
| `mdx`                 | `/docs`                                  | MDX page (`docs.md`)                                    |
| `ecopages-jsx`        | `/ecopages-jsx-hmr`                      | Small single-integration Ecopages-JSX page              |
| `matrix-ecopages-jsx` | `/integration-matrix/ecopages-jsx-entry` | Multi-integration matrix page (about 16 islands)        |
| `api`                 | `/api/v1/ping`                           | API endpoint, no page render                            |

The `matrix-*` routes render the whole integration matrix, so they measure cross-integration composition, not Lit or JSX on their own; read `lit-ssr` and `ecopages-jsx` for the single-integration cost.

Node 24.22.0 and Bun 1.4.0, Apple M4, cache off, 10 connections, 10 s. The machine was shared with other work: load average (1 min) was 7.4 at the end of the Node run and 5.7 at the end of the Bun run, which includes the bench's own server and autocannon. Another Node run at load 8.3 showed `kita-dynamic` at 1,221 req/s and `kita-explicit-view` at 790 req/s against 4.9k and 4.6k here, so rerun when the machine is busy.

| Route                 | Node req/s | Node p50 / p99 (ms) | Bun req/s | Bun p50 / p99 (ms) |
| --------------------- | ---------: | ------------------: | --------: | -----------------: |
| `kita`                |      4,296 |               1 / 5 |     2,421 |             2 / 17 |
| `kita-dynamic`        |      4,926 |               1 / 4 |     3,018 |             2 / 12 |
| `kita-explicit-view`  |      4,611 |               1 / 9 |     4,693 |              1 / 9 |
| `react`               |        740 |             10 / 41 |     1,144 |             6 / 27 |
| `lit-ssr`             |      2,632 |              2 / 16 |     3,884 |             1 / 10 |
| `matrix-lit`          |        429 |             15 / 83 |       397 |            22 / 57 |
| `mdx`                 |      1,570 |              5 / 19 |     4,095 |              1 / 8 |
| `ecopages-jsx`        |      2,773 |              2 / 10 |     5,676 |              1 / 4 |
| `matrix-ecopages-jsx` |        461 |             19 / 52 |       871 |            10 / 21 |
| `api`                 |     21,667 |               0 / 0 |    29,463 |              0 / 1 |

Every route reported 0 errors, timeouts and non-2xx responses. Server RSS stayed flat (about 104 MB before and 82 MB after on Node, 33 to 35 MB on Bun). With the page cache on (Node), the page routes served 10.8k to 15.7k req/s at p99 of 1 ms in an earlier run, except `kita-dynamic` and `kita-explicit-view`, which are never cached.

## Baseline (Phase 1, post PR-1.1 + PR-1.2, 2026-06-06)

HMR scenarios (single integration, hot path):

```
Scenario                                          | median (ms) | p99 (ms) |   hz
--------------------------------------------------|-------------|----------|------
production single page (minify + treeshake)        |        2.88 |    5.63  |  348
production all pages (minify + treeshake + split)  |        5.76 |    9.59  |  174
heavy React page                                  |        2.40 |    5.15  |  416
React page rebuild                                |        2.84 |    5.85  |  352
layout rebuild                                    |        2.84 |    5.77  |  352
shared-component rebuild                           |        2.87 |    6.13  |  348
concurrent rebuilds (5 parallel)                   |        6.26 |   12.91  |  160
no-op rebuild (file unchanged)                     |        2.77 |    5.70  |  362
repeated rebuild (100 iters, memory probe)         |        2.78 |    5.45  |  359
```

Cross-integration (one representative page per integration):

```
Scenario                                          | median (ms) | p99 (ms) |   hz
--------------------------------------------------|-------------|----------|------
React simple (react-lab)                           |        2.86 |    5.86  |  350
React server-metadata                              |        5.05 |    8.23  |  198
React server-files                                 |        5.11 |    8.36  |  196
KitaJS (api-lab)                                   |        3.62 |    6.67  |  276
KitaJS transitions                                 |        4.20 |    7.74  |  238
KitaJS postcss                                     |        3.28 |    6.52  |  305
KitaJS dynamic route (catalog/[slug])              |        3.51 |    6.87  |  285
Lit (lit-entry)                                    |        9.52 |   15.59  |  105
Ecopages-JSX (eco-entry)                           |       10.25 |   16.47  |   98
```

**Historical Phase 1 results (2026-06-06; the codebase included the later-removed client-graph cache, but these scenarios did not measure it):**

| Scenario                  | Phase 0   | Phase 1  | Speedup   |
| ------------------------- | --------- | -------- | --------- |
| production single page    | 7.49      | 2.88     | **2.6×**  |
| React page rebuild        | 6.04      | 2.84     | **2.1×**  |
| **React server-metadata** | **22.88** | **5.05** | **4.5×**  |
| **React server-files**    | **53.95** | **5.11** | **10.6×** |
| **Lit page**              | **41.95** | **9.52** | **4.4×**  |
| Ecopages-JSX              | 27.85     | 10.25    | 2.7×      |
| Concurrent rebuilds (5×)  | 16.46     | 6.26     | 2.6×      |
| no-op rebuild             | 7.26      | 2.77     | 2.6×      |

The in-process bench bypasses the HMR strategy, so these scenarios do not
exercise the client-graph cache or the current uncached transform path.
Those browser-bundle scenarios go through `BrowserBundleService.bundle()`
without the client-graph boundary plugin. Treat this table as a historical
measurement, not as current kitchen-sink dev-rebuild performance.

**Note on dropping the post-build re-parse pass:** browser runtime
specifiers resolve to their public URL in `resolveId`, with an
`onLoad` AST rewrite for sources the resolver does not see. Hashed
outputs are not rewritten after `bundle.write()`.

## Static production build baseline (kitchen-sink, 2026-06-24)

Measured via `static-build-bench.ts` on Node after Build Performance Plan
work (probe dedupe, parallel SSG, setup dedupe).

```
Scenario                                          | median (ms) | p99 (ms) |   hz
--------------------------------------------------|-------------|----------|------
server entry bundle cold (app.ts)                  |       399   |    540   |     3
route-module rolldown cold (fresh loader)          |        24   |     62   |    42
route-module warm import cache hit                 |      0.06   |   0.13   | 16801
route-module warm import (3 pages)                 |      0.12   |   0.22   |  8697
buildStatic cold (force, scoped bench dist)        |      4453   |   5474   |  0.22
```

**Interpretation:**

- **Rolldown cold route-module** (~24 ms/page) vs **warm cache hit** (~0.06 ms)
  shows why removing the `static-page-probe` double-bundle mattered.
- A full kitchen-sink `dist/` clean build is ~12 s E2E (includes Lit fetch
  server, image processor, all pages). Every build renders from source; the
  warm `buildStatic` and `StaticSiteGenerator.run` scenarios that measured
  reuse of an unchanged `dist/` were removed with the incremental build cache.

### Unified pages graph baseline (kitchen-sink, 2026-06-25)

Measured via `static-build-bench.ts` and the parity suite that compared it with `ECOPAGES_UNIFIED_PAGES_GRAPH=0`. Both the graph-off scenario and the parity suite were removed with that variable: every production build now emits the map, and `static-build-export.test.ts` checks the export it renders.

```
Scenario                                          | Notes
--------------------------------------------------|------------------------------------------
buildStatic cold baseline (graph off)             | Anchor for total Rolldown + wall time
buildStatic cold unified graph (default on)       | Asserts 0 per-page route-module Rolldowns
StaticSiteGenerator.run cold unified graph        | Asserts 0 per-page route-module Rolldowns
```

Primary success metric: `getPageModuleRolldownBuildInvocations() === 0` during SSG after one graph build.

### End-to-end HMR baseline (Node, kitchen-sink, 2026-10-17)

Measured on Node 24.15.0 / macOS arm64 with one warm-up and five samples. Each sample starts at the source write and ends when the browser observes the updated page text or CSS value. The dev server uses the default 150 ms watcher debounce, and runs in a private fixture copy.

| Scenario                  |   Median |      p95 |
| ------------------------- | -------: | -------: |
| Page edit to DOM          |   795 ms |   797 ms |
| CSS discovery edit to DOM | 1,112 ms | 1,124 ms |

The earlier audit report measured a different checkout and host; use this runnable benchmark for follow-up comparisons. This benchmark exercises the Node runtime and does not collect Bun HMR results.

## Layout

```
bench/
  run.mts                 # mitata entry point
  *-bench.ts              # mitata scenario groups
  lib/                    # fixtures and shared helpers
  scripts/                # baseline consolidate / compare CLIs
  startup/                # process-level startup bench
  results/                # generated output + committed baselines
```

## Files

- `run.mts` — mitata entry point; runs each environment's bench groups in its own process (or one with `--env`), prints the console report, and merges the per-environment reports into `mitata-bench.json`.
- `lib/mitata-report.ts` — mitata stats → baseline schema, shared quantile helpers.
- `lib/kitchen-sink-fixture.ts` — builds the kitchen-sink `EcoPagesAppConfig`
  the same way `createApp()` finalizes `eco.config.ts`.
- `lib/static-build-fixture.ts` — bootstrap for static-build benches.
- `lib/bench-env.ts` — temporary env overrides for graph on/off scenarios.
- `lib/startup-bench-process.mjs` — spawns, waits for and stops the dev child of the startup benchmark. A child that dies of a signal counts as exited, so stopping it never waits for the timeout.
- `scripts/consolidate-baseline.ts` — reads `mitata-bench.json`, writes `bench-baseline.json`.
- `scripts/compare-baseline.ts` — diffs `mitata-bench.json` against `bench-baseline.json`.
- `startup/run.mjs` — process-level dev startup + first-page interactive timing.
- `ssr-bench.mts` — SSR throughput of `ecopages start` under autocannon, with `ssr-bench.eco.config.ts` as its cache-off config. Writes `results/ssr-bench.json` (gitignored).
- `hmr-e2e-bench.mts` — isolated Node dev server that measures page and CSS-discovery edits through the browser.
- `startup/consolidate-baseline.ts` — writes `startup-baseline.json`.
- `startup/compare-baseline.ts` — diffs `startup-bench.json` against `startup-baseline.json`.
- `build-bench.ts` — production bundle scenarios.
- `hmr-bench.ts` — HMR scenarios (the 4 cases the watcher actually triggers).
- `heavy-bench.ts` — heavy-library scenario.
- `integration-bench.ts` — one representative page per integration.
- `memory-snap-bench.ts` — repeated rebuild stability.
- `build-speed-bench.ts` — route-module in-process cache warm hits.
- `static-build-bench.ts` — static production build segments (server entry,
  route-module Rolldown, SSG, full `buildStatic`). Uses isolated
  `dist/__bench-static-build__` / `.eco/__bench-static-build__` dirs.
- `static-build-export.test.ts` — the kitchen-sink export from the server-modules map, and eligibility for it.
- `results/bench-baseline.json` — versioned baseline.
