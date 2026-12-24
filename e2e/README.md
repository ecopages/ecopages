# End-to-end testing

Run the main Playwright suite with one command:

```sh
pnpm test:e2e
```

The projects are listed directly in the root `playwright.config.ts`. Node runs the behavioral, preview, and HMR suites. Bun runs the runtime-parity project and the dependency-discovery specs against a Bun production build. The imported-views projects copy a private app per worker and check that an imported view reloads in development on Node and Bun. The cross-integration fresh-dev project copies kitchen-sink with no `.eco` and checks that a Lit page hydrates under `ecopages dev` and every module it loads responds 200, including `@ecopages/lit`'s hydrate support, whose dependency only that package declares. The React Router preview project also checks persisted sidebar scroll through client navigation and browser history. The endpoints-only project builds an app whose only handler is an endpoint file and runs it with `ecopages start`. The React production-start projects run one app, with React islands on Kita Pages and router-backed React Pages that share a Layout, under `ecopages dev`, `ecopages preview` and `ecopages start`: the islands and Pages hydrate, the Layout keeps its state across client navigation, and every page loads React from one module, which `preview` and `start` serve content-hashed and `immutable`. The css-modules project runs an app with the Lightning CSS Processor and a CSS Module in an Ecopages JSX component, a React island and a Lit component: the server HTML and the hydrated page carry the same scoped class names, a CSS-only edit refreshes the stylesheet without a reload, a class map edit reaches the island, a broken module keeps the last good stylesheet until a save fixes it, and a broken Lit script keeps the last good module, the page at 200 and the error overlay until a save fixes it; its production build is checked by `css-modules.output.test.ts`, which also builds from two folders and with no Processor. The web-workers projects check that a module Worker started by a component script replies under `ecopages dev`, `ecopages preview` and `ecopages start`, and that the build writes the worker as its own client file recorded in the asset ledger. The template projects (`template-<id>-control-start-e2e`, and `template-<id>-control-dev-e2e` for a template that lists `react`) come from the template manifest: each template opens from its production build, a control of its home page must respond, and respond again after the visitor follows a link, with no console error. `pages.test.e2e.ts` follows the links of the same production build and checks each page in the light and the dark scheme: it answers 200, fits a screen of 390 px, has no scrolling part the keyboard cannot reach, no measured text with a contrast below 4.5, and no table whose rows leave its place half empty at 1280 px. Its limits are in the [testing page](../apps/docs/src/content/dev/testing.mdx). A spec named `<id>.test.e2e.ts` beside it runs against the same build. A new template needs an entry in `visits` in `controls.test.e2e.ts`: a control that does nothing without the page's scripts, the link, the `h1` of the page it opens, and whether the home page has the starters' counter. Preview projects build their app in the configured `webServer` command before the preview server starts. Playwright starts those web servers before project setup tests, so a setup project cannot build an artifact that a web server needs.

The config starts only web servers used by the selected projects. With `--shard`, it asks Playwright's JSON list reporter which projects contain tests in that shard, then starts only their web servers. `--list` does not start any web server.

## Pull requests and docs

CI runs the full Playwright suite on every pull request and on pushes to `next` and `main`. Four shard jobs run in parallel; a final `e2e` check fails if any shard fails. Vitest runs in the `unit` job and does not run again in the E2E shards.

Each E2E shard uploads its `test-results/` directory as a GitHub Actions artifact named `playwright-traces-shard-<shard>` for seven days. Download the artifact for the failed shard from the workflow run to inspect its Playwright traces and other test results.

CI retries a failed test twice, and the run still fails when a test passed only on a retry (`failOnFlakyTests`): the log lists it as flaky with the error of each failed attempt. Find the cause instead of running it again.

For a smaller local run, select the projects a change touches with `--project`, and tests by title or tag with `--grep`.

Docs e2e runs separately:

```sh
pnpm test:e2e:docs
```

It builds `apps/docs` and serves that output from its dedicated `playwright.docs.config.ts`. CI runs the `docs` job when a pull request or push changes the docs app, its workspace dependencies, the docs specs, or the docs Playwright config. Template-only changes do not select that job.

## Worker app fixture

`e2e/app-fixture.ts` exports a `test` fixture for projects that need a private dev app. Set `use.appOptions` with the app source and optional runtime, environment, config file, or readiness timeout. The first test on a worker that needs a page, request, or `app` copies the source into `app` in a folder of its own under the OS temp directory (`eco-e2e-<checkout hash>/<project>-w<workerIndex>`), links `node_modules`, starts `ecopages dev` on an OS-selected port, and points `baseURL` at that server. The server does not inherit `NODE_PATH`, which pnpm's bin shims set to the store's hoisted `node_modules`, so a package resolves only where the app's install puts it. Projects that do not use `appOptions` start no worker app. `appPath` names the folder of the app inside `source`, for an app that reads files beside its own folder, and `host` a host name other than `localhost`, for an app that builds its origin from that host and `ECOPAGES_PORT`.

With `serve: 'moved-start'` the fixture copies the app into `build/app` in the worker's folder, runs `ecopages build` there, renames that folder to `app`, one level up, and runs `ecopages start` there, or `ecopages preview --serve-only` for a static build, which has no server, so nothing is left at the path the build saw and the app sits at another depth than where it was built, while the workspace packages it links stay put. `app.builtDir` names that path. The `react-production-start-moved-e2e`, `cross-integration-moved-start-e2e`, `template-ecoshop-start-e2e`, `template-eco-commerce-start-e2e` and `template-<id>-control-start-e2e` projects use it. The first two check that the build can move: every page of the React fixture is served and hydrates, every kitchen-sink page answers 200 and the counters of every Integration hydrate, and `findAbsolutePathsInBuildOutput` (`e2e/utils/moved-build.ts`) finds neither the build folder nor the repository path in `dist/`, the server modules and `processed-assets.json` included. The kitchen-sink project also runs its middleware, nested Layouts, page cache, streaming and WebSocket specs there. The ecoshop project checks the Endpoints and Explicit Routes of a built store, and the eco-commerce project its cached product pages.

With `linkOutside: ['<package name>']` the fixture copies each named package the app links to `linked/<name>` in the worker's folder, outside both the repository and the app copy, and links it into the copy's `node_modules` in place of the workspace package; `app.linkedPackages` names each copy. The `cross-integration-linked-package-dev-e2e` project uses it to edit a view of `@ecopages/testing` that `app.ts` renders.

Source-mutating specs edit `app.dir`, their worker's private copy. The fixture removes the worker's folder when the worker ends, and empties it before it copies the app, so a folder an interrupted run left behind goes at the next run of its project. The server runs in its own process group so teardown also stops runtime processes started by the CLI.

Kitchen-sink HMR uses one app copy per worker, so source-mutating tests can run in parallel without sharing edits. Shared-server projects do not edit their sources. The kitchen-sink rapid navigations change no source either, but have a server of their own (`cross-integration-rapid-navigation-dev-e2e`), so no other spec moves the vendor graph and reloads the tab while it navigates. Set `ECOPAGES_E2E_HOPS=random` to add a random sequence, or to comma-separated paths to repeat one it logged.

## Add coverage

Add the spec beside its fixture and add the project to the explicit array in `playwright.config.ts`. Import `test` from `e2e/base-test.ts` or `e2e/app-fixture.ts`, not from `@playwright/test`, and call `pageRequest(page)` instead of `page.request`, so no request goes out on a connection the server is closing. Lint checks both. An official template has no fixture folder: its spec sits in `e2e/fixtures/templates/<id>.<mode>.test.e2e.ts` and its project points `appOptions.source` at `templates/<id>`, as `template-ecoshop-dev-e2e` and `template-ecoshop-start-e2e` do. Put docs site browser checks in the docs config. Use `e2e/app-fixture.ts` when a dev test mutates source files or needs a private dev server; use `webServer` for shared static and preview servers.

`react-lazy-first-load-e2e` (`explicitGraph`, no router) and kitchen-sink `content-lazy.test.e2e.ts` pin first hydration when a `React.lazy` chunk fails: the server HTML is restored once React drops the page root, and the chunk is not retried; a Page-level error boundary keeps the rest of the Page and shows the fallback.

Vitest covers unit and browser-level behavior through `pnpm test:vitest`. Playwright covers behavior that needs the wired app and a real browser. On pull requests, repository CI runs the checks of `test:ci:fast` alongside the four-shard `test:e2e` suite. Pushes to `next` and `main` run the sharded E2E suite. Docs e2e runs separately when a pull request or push changes its selected paths.

`pnpm test:e2e:ui` opens Playwright's UI. Tests run headless by default; use `playwright test --headed` or `--debug` for local inspection. Inherited `PWDEBUG` is stripped unless `--debug` is present.

Set `ECOPAGES_KEEP_E2E_TMP=true` to keep per-worker app copies after a run for debugging.
