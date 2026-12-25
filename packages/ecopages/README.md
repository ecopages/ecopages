# ecopages

The official CLI for the Ecopages framework.

It creates, runs and builds Ecopages apps, on Node by default and on Bun when you launch it through Bun or pass `--runtime bun`.

## Quick Start

Initialize a new project from the interactive template picker:

```bash
npx ecopages init
# or: pnpm dlx ecopages init
```

For a deterministic invocation, select a template explicitly:

```bash
npx ecopages init my-app --template react
cd my-app
pnpm install
pnpm dev
```

The commands above run on Node.js `^24.22.0 || >=26.0.0`; the CLI exits with an error on any other version. Bun is optional: launch them through Bun (`bunx ecopages init`, `bun dev`) or pass `--runtime bun` to run the app on Bun.

## Commands

| Command               | Description                                             | What it runs                                                         |
| :-------------------- | :------------------------------------------------------ | :------------------------------------------------------------------- |
| `ecopages init [dir]` | Creates a project (interactive without `dir`)           | Downloads a template; see [Templates](#templates)                    |
| `ecopages dev`        | Starts the dev server (supervises config/.env restarts) | Builds `[entry]`'s server graph, then runs its `app.mjs` in dev mode |
| `ecopages dev:watch`  | Dev server + hard restarts on server changes            | As `dev`, restarting on every server change instead of swapping      |
| `ecopages build`      | Creates a production build                              | Emits the server graph from `[entry]`, then builds from it           |
| `ecopages start`      | Starts the production server from the built output      | Runs the emitted server graph in `dist/server/`                      |
| `ecopages preview`    | Previews the production build locally                   | Builds as `ecopages build` does, then serves the output              |
| `ecopages types`      | Writes the app's types entry for `tsc`, then exits      | Loads `eco.config.ts` and sets processors up; the entry does not run |

> [!NOTE]
> `[entry]` is the entry file, `app.ts` unless `--entry-file` names another. `ecopages <command> --help` lists the options of a command.

`ecopages start` does not load `eco.config.ts`, so it finds the build output by looking for `server/manifest.json` one level below the app root (dot-prefixed output directories included). It uses the only match, fails with the matches listed when there are several, and fails with "run `ecopages build`" when there is none. Pages, Layouts, Html shells, Endpoints, `app.static` views, error pages, and `ssr: true` scripts load from `server/server-modules.json`; a missing entry names the source file and says to run `ecopages build`. Only apps that register API or WebSocket handlers, have endpoint files, or have a Page that needs a server (Dynamic, revalidating or with middleware) build a server bundle. Public files are in the sibling `client/` directory. For a static-only app, `start` reports that the build has no server bundle when `client/` holds built HTML; serve that output with `ecopages preview` or deploy `<distDir>/client/` to a static host. Pass `--dist-dir <dir>` to select an output root, which is required for nested (`out/web`) and symlinked outputs and whenever the app builds several outputs, such as `dist-<scope>` per build target.

### Templates

Official templates are versioned with the CLI release. Use `--template <id>` for an official template or `--from <source>` for a community Git template. Community sources support giget provider notation and GitHub, GitLab, Bitbucket, and SourceHut repository URLs.

```bash
ecopages init my-site --template jsx
ecopages init my-site --from github:acme/my-template#v1.0.0
```

Without `--template` or `--from`, a non-interactive `init` uses `jsx`. It fails when the target directory exists.

| Option                              | Effect                                                                    |
| :---------------------------------- | :------------------------------------------------------------------------ |
| `--install`, `--no-install`         | Install dependencies, or skip the question; the default is not to install |
| `--start`, `--no-start`             | Install and start the dev server, or skip the question                    |
| `--interactive`, `--no-interactive` | Force or disable the prompts; without a TTY, `init` needs a directory     |

The official template IDs are `jsx`, `jsx-postcss`, `jsx-css-modules`, `html`, `react`, `react-postcss`, `react-shadcn`, `solid`, `lit-jsx`, `radiant`, `blog-jsx`, `blog-react`, `blog-solid`, `docs-starter`, `react-better-auth`, `electrobun`, `llm-wiki`, `eco-commerce`, and `ecoshop`.

## Environment & Runtime Options

`dev`, `dev:watch`, `build`, `start` and `preview` accept these options, except where the table names a command. Each sets its environment variable for the app process. `types` accepts `--config`, `--debug` and `--runtime`.

| Option                    | Env Var                       | Description                                                         |
| :------------------------ | :---------------------------- | :------------------------------------------------------------------ |
| `-p, --port <port>`       | `ECOPAGES_PORT`               | Server port (default 3000)                                          |
| `-n, --hostname <host>`   | `ECOPAGES_HOSTNAME`           | Server hostname                                                     |
| `-e, --entry-file <file>` | `ECOPAGES_ENTRY_FILE`         | Entry file (default `app.ts`); `start` runs the built one           |
| `-c, --config <file>`     | `ECOPAGES_CONFIG_FILE`        | Config file (default `eco.config.ts`); `start` rejects it           |
| `-b, --base-url <url>`    | `ECOPAGES_BASE_URL`           | Base URL string                                                     |
| `-d, --debug`             | `ECOPAGES_LOGGER_DEBUG`       | Enables debug logging and startup phase trace (see below)           |
| `--keep-going`            |                               | `build` only: continue after a Page fails to render                 |
| `--serve-only`            | `ECOPAGES_PREVIEW_SERVE_ONLY` | `preview` only: serve the existing `dist/client` without rebuilding |
| `--dist-dir <dir>`        |                               | `start` only: the build output directory to start                   |
| `--runtime <runtime>`     |                               | Force execution via `bun` or `node`                                 |

Boolean environment settings accept `true` or `1` to enable, and `false` or `0` to disable.

| Environment variable                               | Description                                                              |
| :------------------------------------------------- | :----------------------------------------------------------------------- |
| `ECOPAGES_DEV_TOOLBAR=false`                       | Disable the configured development toolbar for this process.             |
| `ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS=<milliseconds>` | Set the quiet period used to batch development file changes.             |
| `ECOPAGES_DEV_PREWARM_STATIC_ROUTES_PARALLELISM`   | Limit concurrent development prewarm renders to this number (default 3). |
| `ECOPAGES_REQUEST_PIPELINE_METRICS=1`              | Add request measurements in the `x-ecopages-pipeline-metrics` header.    |
| `ECOPAGES_PROFILE_BUILD=1`                         | Show Rolldown's warning about plugins that take most of a build's time.  |
| `ECOPAGES_STARTUP_TRACE_JSON=<path>`               | Write the startup trace report to this JSON file.                        |
| `ECOPAGES_DEBUG=1`                                 | Log when SSR skips a browser-only custom-element script preload.         |

### Runtime Detection

The CLI runs your app on Bun when you launch the command through Bun (`bun dev`, `bun run dev`, `bunx ecopages …`) or pass `--runtime bun`. Any other launcher (`pnpm`, `npm`, `npx`, `node`) runs it on Node.

You can explicitly force the engine using the `--runtime` flag:

```bash
ecopages build --runtime bun
```

### Example Usage

```bash
# Debug dev server on custom port
ecopages dev --port 8080 --debug
```

During `ecopages dev`, adding, changing, or removing `eco.config.ts` (or `--config`) and supported project `.env` files restarts the dev server automatically. The CLI supervises that restart and reloads dotenv files. If the dev server exits with an error, on its first start or after a restart, for example because of an invalid config or a syntax error in a file `app.ts` imports, `ecopages dev` logs the exit code, serves an error page with the server's stderr on the dev port, and waits for the next change in the project or a linked workspace package, then starts again on the same port. The error page reloads itself once the dev server answers. When the preferred port is busy, development startup uses the same fallback flow as preview: TTY sessions show a Clack confirmation, while non-interactive sessions scan automatically only when the port was not pinned with `--port` or `ECOPAGES_PORT`.

`SIGTERM` and `SIGINT` sent to `ecopages` are forwarded to the server it started, and `ecopages` exits once that server has. `ecopages` exits with the server's exit code, or with 128 plus the signal number when a signal ended the server, for example 137 when the build is killed (SIGKILL).

### Debug logging and startup trace

Set these in `.env` or on the command line when diagnosing slow dev startup or first page load.

| Env var                              | CLI                    | What you get                                                                                   |
| :----------------------------------- | :--------------------- | :--------------------------------------------------------------------------------------------- |
| `ECOPAGES_LOGGER_DEBUG=true` or `1`  | `ecopages dev --debug` | Verbose `[@ecopages/core]` logs across the stack, plus **startup phase trace** lines on stderr |
| `ECOPAGES_STARTUP_TRACE=true` or `1` | —                      | **Only** the phase trace (no extra debug noise). Useful when measuring first-open latency      |

Trace lines are prefixed with `[ecopages:startup-trace]` and look like:

```text
[ecopages:startup-trace] phase=config-ready wallMs=1271 buildParallelism=4
[ecopages:startup-trace] phase=setupAppRuntimePlugins durationMs=714 wallMs=1999
[ecopages:startup-trace] phase=route-registry durationMs=1 wallMs=2000
[ecopages:startup-trace] phase=server-listen durationMs=45 wallMs=2046
[ecopages:startup-trace] phase=dev-client-transform durationMs=42 wallMs=2100
[ecopages:startup-trace] phase=first-request-ssr durationMs=5296 wallMs=12495
[ecopages:startup-trace] summary path=/docs/getting-started/introduction bundleCount=13 clientBundleBytes=858396 wallMs=12496
```

Phases: config ready → runtime plugins → route registry → server listening → first request SSR. `dev-client-transform` is the first transform of a `/assets/__eco_dev__/` module. The summary includes bundle count and total client JS bytes for that first request.

```bash
# Focused perf trace only
ECOPAGES_STARTUP_TRACE=true pnpm dev

# Full debug + trace
ecopages dev --debug
```

## Official packages

| Package                            | Description                                                   |
| :--------------------------------- | :------------------------------------------------------------ |
| `@ecopages/browser-router`         | Client-side navigation with view transitions.                 |
| `@ecopages/codemod`                | Codemods that migrate an app between versions.                |
| `@ecopages/content-processor`      | Typed MDX content collections.                                |
| `@ecopages/core`                   | Build, development server, routing and authoring API.         |
| `@ecopages/dev-toolbar`            | Development-only browser toolbar.                             |
| `@ecopages/docs-kit`               | A docs site from one `defineDocs()` config.                   |
| `@ecopages/ecopages-jsx`           | Integration for Ecopages JSX, with optional Radiant hosts.    |
| `@ecopages/file-system`            | File system utilities.                                        |
| `@ecopages/image-processor`        | Responsive, optimized images.                                 |
| `@ecopages/kitajs`                 | Integration for KitaJS.                                       |
| `@ecopages/lightningcss-processor` | Stylesheets through Lightning CSS, with a Tailwind v4 preset. |
| `@ecopages/lit`                    | Integration for Lit, with server rendering.                   |
| `@ecopages/mdx`                    | Integration for standalone MDX routes.                        |
| `@ecopages/postcss-processor`      | Stylesheets through PostCSS, with Tailwind presets.           |
| `@ecopages/react`                  | Integration for React 19.                                     |
| `@ecopages/react-router`           | Client-side navigation between React Pages.                   |
| `@ecopages/react-server`           | Experimental server components and functions for React.       |
| `@ecopages/solid`                  | Integration for Solid 2.                                      |

They are published on [npm](https://www.npmjs.com/org/ecopages).

## License

MIT
