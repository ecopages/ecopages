# Scripts

Repo-root utilities for packaging, release, and **debugging consumer apps** against local Ecopages builds.

## Releases

Public packages are versioned with Changesets. `pnpm changeset` records a change; [`.changeset/README.md`](../.changeset/README.md) is the pipeline contract. `build-npm-packages.ts` compiles public packages into `dist` at publish time and rewrites `workspace:*` to the package version.

Official templates ship agent skill packs under `.agents/skills`. After changing `apps/docs/src/agent-skills/building-with-ecopages` or `scripts/agent-skills`, run `pnpm sync:template-skills`. `pnpm check:templates` fails if those copies drift.

`check-ignored-files.ts` (`pnpm check:ignored`) lists tracked files that an ignore rule matches, with the rule, since those are missing from the tarballs. `build-npm-packages.ts` also fails when a packed file imports a file the tarball does not contain. `pnpm smoke:templates` builds every template under `templates/` from the workspace with its own `build` script. `check:ignored` and `smoke:templates` run on every pull request; the import check runs in `smoke:packed` and when a release or a canary is published.

`smoke-packed-templates.ts` (`pnpm smoke:packed`) is the slow release check: it installs the official templates from the `pnpm pack` tarballs of every public package, with `overrides` in the project's `pnpm-workspace.yaml` so sibling packages cannot resolve from the registry. Install scripts are approved only by the file `ecopages init` writes. It then builds and typechecks them, and serves `html` with `preview` and `electrobun` and `ecoshop` with `start`. Run it locally before a release; CI runs it only for the `changeset-release/main` pull request and on manual dispatch.

## Test guardrails

`check-portability.ts` (run by `pnpm typecheck`) rejects Bun filesystem calls in packages, runtime subpath imports in apps, and direct `process.env` writes in `*.test.*` files. The `shared-core` and `browser` Vitest projects set `unstubEnvs`, `unstubGlobals` and `restoreMocks`, so a test changes the environment with `vi.stubEnv('NAME', value)` (`undefined` unsets it) and Vitest puts it back after the test, even when the test fails. A test that writes files uses a `mkdtemp` directory under `os.tmpdir()` and removes it in `afterEach`.

## External app debug / bottleneck bench

Use [`debug-app.bench.mjs`](./debug-app.bench.mjs) to measure an app that lives **outside** this repository (for example a product monorepo). Do not commit app-specific harnesses here — pass the app path and routes as CLI args.

### When to use it

- Local `ecopages` changes feel slow in a real app
- You need to separate **SSR HTML** time from **dev-client-transform** time
- You want proof that page modules stay small (KB) and vendors are shared/cached

### Prerequisites

```bash
pnpm build:npm
```

The target app must already run with `ecopages dev` (same Node/Bun toolchain the app normally uses).

### Minimal run (already linked)

```bash
node scripts/debug-app.bench.mjs \
  --app /absolute/path/to/app \
  --paths /login,/dashboard \
  --port 3012
```

### Link local dist into the app, then bench

```bash
node scripts/debug-app.bench.mjs \
  --app ../my-app/apps/web \
  --workspace ../my-app \
  --paths /login,/dashboard \
  --port 3012 \
  --link-local \
  --measure-modules
```

`--link-local` rewrites the app's dependencies on public packages of this repository to `file:…/packages/*/dist`, runs `pnpm update` in the app, and restores `package.json` when the run ends. `--workspace` adds the same packages to the `overrides` of its `pnpm-workspace.yaml`, which must have an `overrides:` block, and restores it too.

### What it measures

| Case             | Meaning                                                                                |
| ---------------- | -------------------------------------------------------------------------------------- |
| `cold-at-listen` | Hit routes as soon as the server prints “running at”                                   |
| `after-listen`   | Wait for `phase=server-listen`, then hit routes                                        |
| `warm-restart`   | Restart without wiping caches; second process still cold for in-memory transform cache |

Each case records:

- HTTP status + wall time per `--paths` entry
- Startup-trace phases (`first-request-ssr`, `dev-client-transform`, …) when `ECOPAGES_STARTUP_TRACE=true` (set by the script)
- Optional `--measure-modules`: bytes + latency for `/assets/__eco_dev__/` and `/assets/vendors/` URLs discovered in HTML

JSON report default: `.audit/debug-app-bench.json` (directory is gitignored).

### How to attribute bottlenecks

| Symptom                                                                | Likely cause                                                                  |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| High `first-request-ssr` / route `curlMs`, small `__eco_dev__` modules | App SSR / auth / data — not the client transform path                         |
| High `dev-client-transform`, page module **MB**                        | Still bundling an app cone; check import rewrite / vendor externalization     |
| First nav many vendor requests, later navs fast                        | Expected Vite-like model; vendors should send long-cache headers              |
| Transform warm ~1–50ms, cold still seconds                             | Vendor prebundle on first bare import — check first-hit stalls, not page size |

### Agent workflow

1. `pnpm build:npm` in this repo
2. Run `node scripts/debug-app.bench.mjs --help` and pass `--app` / `--paths`
3. Open the JSON report; compare `firstRequestSsrMs` vs `devClientTransformMs` vs module `bytes`
4. Fix the owning layer (app SSR vs core transform), rebuild, re-run the same command

Keep product-specific notes (DB, auth seeds, ports) in the product repo — not here.

`smoke-start.ts` (`pnpm smoke:start`) builds `playground/explicit-routes`, runs `ecopages start` under Node on a free port and expects `GET /` to return 200. It uses `explicit-routes` because the static templates have no server bundle for `start` and `kitchen-sink` needs React islands. The `windows` job in CI runs it after the typecheck.

`test-vitest-windows.ts` runs the vitest projects except `browser` for that job; its TSDoc says why that one is left out.

`typecheck-fixtures.ts` (the second half of `pnpm typecheck:e2e`) runs `tsc` in every e2e fixture that has a `tsconfig.json`. Name fixtures to check only those: `node scripts/typecheck-fixtures.ts react-router streaming`.
