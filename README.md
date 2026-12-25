# Ecopages

A **modern, basic** web framework.

No virtual DOM. No complex state management. Just TypeScript and HTML.

## Philosophy

Most frameworks require you to learn complex abstractions like hooks, signals, or reactivity systems before you can build anything. Ecopages takes the opposite approach: you write functions that return HTML. That's it.

The result is fast static pages, minimal dependencies, and code you can actually understand. When you need a server, add one. But you'll find static is often exactly what you need.

## Built With

Ecopages runs on [Node.js](https://nodejs.org/) by default, and on [Bun](https://bun.sh/) when you choose it. Start with the first-party Ecopages JSX integration, or register another Integration that owns the route file types you use.

Ecopages supports several rendering libraries through Integrations. Install the Integration together with the renderer it needs:

- **Ecopages JSX** – Ecopages-owned JSX routes and optional Radiant hydration (Recommended choice)
  `pnpm add -D @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant`
- **[KitaJS](https://kitajs.org/html/)** – JSX compiled to HTML strings
  `pnpm add -D @ecopages/kitajs @kitajs/html`
- **[Lit](https://lit.dev/)** – Web Components with SSR
  `pnpm add -D @ecopages/lit lit @lit-labs/ssr @lit-labs/ssr-client`
- **[MDX](https://mdxjs.com/)** – Markdown with components
  `pnpm add -D @ecopages/mdx @mdx-js/mdx @kitajs/html`
- **[React](https://react.dev/)** – Full React ecosystem support when you need it
  `pnpm add -D @ecopages/react react react-dom @types/react @types/react-dom`
- **[Solid](https://www.solidjs.com/)** – Solid 2 with streaming and fine-grained updates
  `pnpm add -D @ecopages/solid solid-js @solidjs/web`

For styling, use plain CSS, CSS Modules or [Tailwind CSS](https://tailwindcss.com/), through `@ecopages/lightningcss-processor` or `@ecopages/postcss-processor`.

As an early-stage project, Ecopages is evolving. Feedback welcome via [GitHub](https://github.com/ecopages/ecopages).

## Architecture and docs map

- [`AGENTS.md`](AGENTS.md) — coding standards for agents
- [`CONTEXT.md`](CONTEXT.md) — domain vocabulary
- [Developer pages](apps/docs/src/content/dev) — how the framework works inside, served at `/dev` on the docs site

When a change affects subsystem behavior, update the developer page whose `sources:` cover the changed file, and `CONTEXT.md` only when domain terms change. Other guides: [`e2e/README.md`](e2e/README.md), [`apps/docs/AGENTS.md`](apps/docs/AGENTS.md), package roots under `packages/*/`. User-facing guides are on the [docs site](https://ecopages.app/docs/core/architecture).

Ecopages runs on Node or Bun through Node APIs, the CLI picks the runtime that launched it, and Rolldown builds the app.

## Features

### Static site generation

Pages are written as static HTML at build time by default, so a site without server features deploys to any static host.

### Server routes

- **Endpoint files**: `src/pages/api/users.api.ts` answers `/api/users`.
- **Typed handlers**: `defineGet`, `definePost`, `defineApiHandler` and `defineGroupHandler` infer the types of params, query and body.
- **Explicit Routes**: register handlers and Pages in `app.ts` with `app.get`, `app.post` or `app.static`.

See [`packages/core/README.md`](packages/core/README.md#5-api-handlers) for the registration patterns.

Use the `create-app` subpath for runtime startup and the root package for standard authoring helpers:

```ts
import { createApp } from '@ecopages/core/create-app';
import { defineApiHandler, defineGroupHandler } from '@ecopages/core';
```

### Agent-facing documentation

The public docs site publishes a discovery index at [ecopages.app/llms.txt](https://ecopages.app/llms.txt). That file is an index: follow its links to `/docs/<section>/<slug>.md` for page bodies, or start at the [Building with Ecopages skill](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md) for a progressive build guide, listed in the [Agent Skills Discovery index](https://ecopages.app/.well-known/agent-skills/index.json).

New apps do not get this automatically. [`@ecopages/docs-kit`](packages/docs-kit) adds `llms.txt`, a Markdown twin of every page and a search index to a docs site, as Generated Files, and the `docs-starter` template is built on it.

## Playgrounds

Run an app under `playground/` by the package name in its `package.json`:

```bash
# Development server; the kitchen sink runs on Bun, and dev:node runs it on Node
pnpm --filter @ecopages/kitchen-sink run dev

# Production build and server
pnpm --filter @ecopages/playground-explicit-routes run start
```

## Templates

The apps under [templates](templates) are what `ecopages init` copies. To run one against the workspace packages, use its own scripts:

```bash
cd templates/react
pnpm install
pnpm dev
```

To run a template against the built `dist` of the packages, as they are published to npm, use:

```bash
pnpm run template:local-npm -- templates/react
```

You can also run a specific command inside the template:

```bash
pnpm run template:local-npm -- templates/react pnpm exec ecopages --version
pnpm run template:local-npm -- --skip-build templates/react pnpm dev
```

The script:

- builds the `dist` of every public package; `--skip-build` reuses the existing one
- copies the template to `.templates/<template-name>` and leaves the original untouched
- points the Ecopages dependencies of the copy at the local `dist` folders and installs it
- runs your command there, or `pnpm dev` without one

The copy stays in `.templates` after the command exits.

## Documentation

Run the docs site locally with `pnpm run dev:docs`.

## Testing

Run every suite, Vitest and Playwright, with `pnpm run test:all`.

CI runs the checks of `test:ci:fast` in two parallel jobs (template checks, lint, format check, typecheck and every Vitest project, including `apps/docs`, the templates and the static-build parity oracle) and the four-shard `test:e2e` suite on every pull request. It also runs `test:e2e:docs` when the docs app or its build dependencies change. Pushes to `next` and `main` run the same sharded `test:e2e` suite.

`pnpm run check:ignored` fails when git tracks a file that an ignore rule matches, because `pnpm pack` leaves such a file out of the published package; `test:ci:fast` runs it. `pnpm run build:npm` also fails when a packed file imports a file that is not in the tarball. `pnpm run smoke:templates` builds every template under `templates/` from the workspace with its own `build` script, and the `unit` CI job runs it. `pnpm run smoke:packed [template...]` is the slower release check: it packs every public package, installs the `html`, `jsx`, `jsx-postcss`, `jsx-css-modules`, `react`, `react-postcss`, `lit-jsx`, `electrobun`, `eco-commerce`, `ecoshop` and `docs-starter` templates from those tarballs, builds and typechecks each one, and serves `html` with `ecopages preview` and `electrobun` and `ecoshop` with `ecopages start`. Run it locally before a release; CI runs it only for the `changeset-release/main` pull request and on manual dispatch.

## Releases

Record a user-facing change with Changesets, then let the Publish workflow version and publish:

```bash
pnpm changeset
```

Commit the generated file under `.changeset/`. Do not bump `package.json` versions or edit `CHANGELOG.md` by hand.

Public packages are a **fixed** group: they always share one version. The Publish workflow tests the same commit, then versions and publishes through Changesets. Compilation to `dist` runs only when publishing. The install entrypoint is the `ecopages` CLI.

How versioning works: [`.changeset/README.md`](.changeset/README.md).

### Canary builds

A canary is published on demand only. No merge or push publishes one. Dispatch the publish workflow on `next`:

```bash
gh workflow run publish.yml --ref next
```

`--ref next` is required: the default branch is `main`, where a dispatch runs the release job instead. When the head of `next` has a pending changeset and a passing CI run, the dispatch publishes all public packages under the `canary` dist-tag, built by CI with provenance. The version is the next version the pending changesets calculate, then `-canary-`, the UTC date and time, and the short commit, for example `0.11.0-canary-20261204221742-f6ee2ce`. `latest` is never touched. A commit with no pending changeset publishes nothing.

Install one, and pin the exact version when you need a reproducible result:

```bash
pnpm add ecopages@canary @ecopages/core@canary
pnpm add ecopages@0.11.0-canary-20261204221742-f6ee2ce
```

Add the other `@ecopages/*` packages you use at `@canary` too, so they resolve to one build. To start a project on a canary, run `init` from it: `pnpm dlx ecopages@canary init my-app` downloads the template at the canary's commit and pins the project to that canary. Peer ranges on `@ecopages/jsx` and `@ecopages/radiant` do not accept a prerelease of those packages, so a Radiant canary next to an ecopages canary needs an override or an exact version. A canary of the next release sorts below that release, so after a release publishes, canaries from `next` stay below it until the `sync/main-into-next` pull request has merged.

The canary of the release commit is the release candidate; dispatch it while that commit is the head of `next`. Before opening the release PR from `next` into `main`, merge the `sync/main-into-next` pull request, so the release adds nothing the canary did not carry, then verify that commit's canary, not local tarballs:

- `pnpm dlx ecopages@<canary> init` for each official template, then install and build it;
- [Schema Engine](https://schema-engine.com) installs the canary and its tests pass;
- the larger template apps (ecoshop, eco-commerce, electrobun) run on it.

The packed-template smoke (`pnpm smoke:packed`) packs the workspace and refuses registry packages, so it does not check a canary. Name the commit in the release PR, and merge nothing into `next` between the check and the release. The release builds the same source again and publishes the real version; the canary tarballs are not promoted.

`pnpm canary:dry-run` shows what a canary would publish without publishing it; the design, the gate and the recovery steps are in [Canary publish](apps/docs/src/content/dev/benchmarks-and-ci.mdx#canary-publish).

## Explicit over magic

Ecopages prefers explicit code, even when it is longer, because you can read, debug and change what is in front of you.

## Breaking changes

Expect breaking changes until version 1.0. They ship in minor versions, with the migration steps in the changelog.
