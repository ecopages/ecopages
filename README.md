# Ecopages

A **modern, basic** web framework.

No virtual DOM. No complex state management. Just TypeScript and HTML.

## Philosophy

Most frameworks require you to learn complex abstractions like hooks, signals, or reactivity systems before you can build anything. Ecopages takes the opposite approach: you write functions that return HTML. That's it.

The result is fast static pages, minimal dependencies, and code you can actually understand. When you need a server, add one. But you'll find static is often exactly what you need.

## Built With

Ecopages runs on [Node.js](https://nodejs.org/) by default, and on [Bun](https://bun.sh/) when you choose it. Start with the first-party Ecopages JSX integration, or register another Integration that owns the route file types you use.

Ecopages supports multiple rendering libraries via plug-and-play integrations. Because Ecopages is an SSG framework operating at build-time, you must explicitly install both the integration plugin and its underlying renderer as development dependencies.

- **Ecopages JSX** – Ecopages-owned JSX routes and optional Radiant hydration (Recommended choice)
  `pnpm add -D @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant`
- **[KitaJS](https://kitajs.org/html/)** – Fast JSX template
  `pnpm add -D @ecopages/kitajs @kitajs/html`
- **[Lit](https://lit.dev/)** – Web Components with SSR
  `pnpm add -D @ecopages/lit lit`
- **[MDX](https://mdxjs.com/)** – Markdown with components
  `pnpm add -D @ecopages/mdx @mdx-js/mdx @kitajs/html`
- **[React](https://react.dev/)** – Full React ecosystem support when you need it
  `pnpm add -D @ecopages/react react react-dom`
- **[Solid](https://www.solidjs.com/)** – Solid 2 with streaming and fine-grained hydration
  `pnpm add -D @ecopages/solid solid-js @solidjs/web`
- **[Solid](https://www.solidjs.com/)** – Solid 2 Pages and islands with streaming
  `pnpm add -D @ecopages/solid solid-js @solidjs/web`

For styling, use [Tailwind CSS](https://tailwindcss.com/) with `@apply` directives or plain CSS.

As an early-stage project, Ecopages is evolving. Feedback welcome via [GitHub](https://github.com/ecopages/ecopages).

## Current Features

## Architecture And Docs Map

### For contributors and agents

- [`AGENTS.md`](AGENTS.md) — coding standards for agents
- [`CONTEXT.md`](CONTEXT.md) — domain vocabulary
- [Developer pages](apps/docs/src/content/dev) — how the framework works inside, served at `/dev` on the docs site

When a change affects subsystem behavior, update the developer page whose `sources:` cover the changed file, and `CONTEXT.md` only when domain terms change. Other guides: [`e2e/README.md`](e2e/README.md), [`apps/docs/AGENTS.md`](apps/docs/AGENTS.md), package roots under `packages/*/`. User-facing guides are on the [docs site](https://ecopages.app/docs/core/architecture).

The current direction is explicit: Ecopages runs on Node or Bun through Node APIs, the CLI picks the runtime that launched it, and esbuild is no longer a strategic core dependency.

### Static Site Generation

Build fast, SEO-friendly static sites with ease.

### Lightweight Backend

Ecopages includes a type-safe, lightweight backend. Define handlers with full type inference and use explicit routing when you need dynamic features.

- **Typed Handlers**: Define API handlers with full type safety.
- **Explicit Routing**: Use `app.get`, `app.post`, etc., for dynamic routes.
- **Route API docs**: See `packages/core/README.md` for route registration patterns (`app.get`, `defineApiHandler`, `defineGroupHandler`, and API direction notes).

Use the `create-app` subpath for runtime startup and the root package for standard authoring helpers:

```ts
import { createApp } from '@ecopages/core/create-app';
import { defineApiHandler, defineGroupHandler } from '@ecopages/core';
```

### Agent-facing documentation

The public docs site publishes a discovery index at [ecopages.app/llms.txt](https://ecopages.app/llms.txt). That file is an index: follow its links to `/docs/<section>/<slug>.md` for page bodies, or start at the [Building with Ecopages skill](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md) for a progressive build guide, listed in the [Agent Skills Discovery index](https://ecopages.app/.well-known/agent-skills/index.json).

New apps do not get this automatically. [`@ecopages/docs-kit`](packages/docs-kit) adds `llms.txt`, a Markdown twin of every page and a search index to a docs site, as Generated Files, and the `docs-starter` template is built on it.

### Playground

Explore Ecopages' capabilities by running any of the available playgrounds:

```bash
# Run a specific playground (e.g. global, react, tailwind-v4)
pnpm --filter @ecopages/playground-global run dev

# Production start command
pnpm --filter @ecopages/playground-explicit-routes run start
```

Use workspace package names in the format `@ecopages/playground-<name>`.

### Templates

Templates under [templates](templates) are meant to behave like real consumer apps.

If you just want to install and run one directly, go into the template directory and run its normal scripts:

```bash
cd templates/react
pnpm install
pnpm dev
```

If you are working inside this monorepo and want a template to use the local npm-ready `dist` packages instead of the published npm packages, use:

```bash
pnpm run template:local-npm -- templates/react
```

You can also run a specific command inside the template:

```bash
pnpm run template:local-npm -- templates/react pnpm exec ecopages --version
pnpm run template:local-npm -- templates/blog-react pnpm dev
pnpm run template:local-npm -- --skip-build templates/blog-react pnpm dev
```

What this does:

- builds the local npm `dist` packages
- creates a sandbox copy of the selected template under `.templates/<template-name>`
- materializes local workspace packages as file dependencies only in that sandbox copy
- installs the template against those local packages in the sandbox copy
- runs your command

Your original template files stay untouched.

The sandbox stays in `.templates`, so you can inspect it manually after the command exits.

If you are iterating on templates and already rebuilt the local npm packages, pass `--skip-build` to reuse the existing `dist` output.

### Documentation

Learn more about using Ecopages:
`pnpm run dev:docs`

For repository-local architecture notes and subsystem maps, start with the files listed in the architecture map above.

### Testing

Verify your site's functionality:
`pnpm run test:all`

CI runs the checks of `test:ci:fast` in two parallel jobs (template checks, lint, format check, typecheck and every Vitest project, including `apps/docs`, the templates and the static-build parity oracle) and the four-shard `test:e2e` suite on every pull request. It also runs `test:e2e:docs` when the docs app or its build dependencies change. Pushes to `next` and `main` run the same sharded `test:e2e` suite.

`pnpm run check:ignored` fails when git tracks a file that an ignore rule matches, because `pnpm pack` leaves such a file out of the published package; `test:ci:fast` runs it. `pnpm run build:npm` also fails when a packed file imports a file that is not in the tarball. `pnpm run smoke:templates` builds every template under `templates/` from the workspace with its own `build` script, and the `unit` CI job runs it. `pnpm run smoke:packed [template...]` is the slower release check: it packs every public package, installs the `html`, `jsx`, `jsx-postcss`, `jsx-css-modules`, `react`, `react-postcss` and `lit-jsx` templates from those tarballs, builds each one and serves `html` with `ecopages preview`. Run it locally before a release; CI runs it only for the `changeset-release/main` pull request and on manual dispatch.

### Releases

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
- schema-engine installs the canary and its tests pass;
- the real apps (ecoshop, eco-commerce, electrobun) run on it.

The packed-template smoke (`pnpm smoke:packed`) packs the workspace and refuses registry packages, so it does not check a canary. Name the commit in the release PR, and merge nothing into `next` between the check and the release. The release builds the same source again and publishes the real version; the canary tarballs are not promoted.

`pnpm canary:dry-run` shows what a canary would publish without publishing it; the design, the gate and the recovery steps are in [Canary publish](apps/docs/src/content/dev/benchmarks-and-ci.mdx#canary-publish).

## Embracing Simplicity with a Side of Verbosity

In our quest to simplify, we've made choices that sometimes lead to more verbose code. By being a bit more explicit in our code, we aim to peel back the layers of "magic" that often obscure what's happening in many modern technologies. We believe this clarity not only aids in learning but also in debugging and customizing your projects. It's all about striking the right balance between simplicity and control.

# Breaking changes

Expect breaking changes until version one is reached.
