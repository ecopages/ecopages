---
name: building-with-ecopages
description: >-
    Guides agents building Ecopages static sites and hybrid apps — integrations,
    processors, eco.config.ts, eco.page/component, and API handlers. Use when
    scaffolding, configuring, or extending an Ecopages project.
---

# Building with Ecopages

Ecopages is a file-based web framework for HTML-first multi-page applications, with optional interactive islands, request-time Pages, API handlers and endpoint files. It runs on Node or Bun through Node APIs. It is explicit, integration-agnostic, and static by default.

## When to use this skill

Read this skill when the task involves:

- Scaffolding or configuring an Ecopages app (`eco.config.ts`, processors, integrations)
- Choosing a rendering Integration (default: Ecopages JSX; KitaJS for `.kita.tsx` / `@kitajs/html`)
- Authoring pages, components, API handlers, endpoint files (`*.api.ts`), Generated Files (`*.<ext>.file.ts`), or custom processors/integrations
- Styling with Tailwind v4 on Lightning CSS or PostCSS

For the page index, use [llms.txt](https://ecopages.app/llms.txt). Follow its links to `/docs/<section>/<slug>.md` for full page bodies. Do not treat `llms.txt` as a dump of every document.

## Stack choice

Default to **Ecopages JSX** (`ecopagesJsxPlugin()`, `.tsx`). Use **KitaJS** (`kitajsPlugin()`, `.kita.tsx`) when Pages should compile with `@kitajs/html`. Plain `.html` Pages are built into core: an app made only of HTML Pages registers no Integration.

| Integration        | Owns                    | Notes                                                                                                                                 |
| ------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Ecopages JSX**   | `.tsx` Pages (default)  | Radiant on by default; optional MDX via `ecopagesJsxPlugin({ mdx: {} })`                                                              |
| **React**          | React Pages and islands | Use `reactPlugin({ mdx: {} })` for React MDX                                                                                          |
| **Solid**          | Solid 2 Pages, islands  | `.tsx`, optional MDX via `solidPlugin({ mdx: {} })`; `solid-js` and `@solidjs/web` `~2.0.6`. Not Solid 1: `reference/integrations.md` |
| **Lit**            | Web components, SSR     | Foreign-child ownership in the renderer                                                                                               |
| **Standalone MDX** | Third-party JSX runtime | `mdxPlugin({ compilerOptions: { jsxImportSource } })` — not React, Solid, or `@ecopages/jsx`                                          |
| **KitaJS**         | `.kita.tsx` Pages       | `@kitajs/html`                                                                                                                        |
| **HTML Pages**     | `.html` Pages           | Built into core; no plugin, props, or Layout. See `reference/core.md`                                                                 |

Do not treat Ecopages as a React-only framework.

## Reference modules

Read only the modules relevant to the task. Each file is one level deep from this entry.

| Module                                                                     | Read when                                                                                           |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [reference/getting-started.md](reference/getting-started.md)               | Init, install, `eco.config.ts`, `app.ts`, scripts                                                   |
| [reference/core.md](reference/core.md)                                     | `eco.page` / `eco.component`, project structure, dependencies, metadata, layouts                    |
| [reference/integrations.md](reference/integrations.md)                     | Picking or mixing integrations, MDX ownership rules                                                 |
| [reference/processors-and-plugins.md](reference/processors-and-plugins.md) | Lightning CSS, PostCSS, images, custom processors, source transforms, plugin lifecycle              |
| [reference/server.md](reference/server.md)                                 | `defineApiHandler`, `defineGroupHandler`, `*.api.*` endpoint files, Generated Files, pages vs views |
| [reference/styling.md](reference/styling.md)                               | Tailwind v4, stylesheet processors, CSS imports                                                     |
| [reference/full-stack.md](reference/full-stack.md)                         | Better Auth, Drizzle, protected Pages                                                               |

## Critical rules

1. Component dependencies and CSS imports are auto-discovered in `eco.*` modules (relative and aliased), including named `export { X } from` barrels. Browser scripts remain explicit in `dependencies.scripts`. Author one `eco.component()` per file, and declare `dependencies.components` explicitly for `export *` barrels or external packages. Combine Page-local relative assets with content entries using `mergePageDependencies()`.
2. A route file under `src/pages` default-exports a literal `eco.page(...)` call (or is an HTML Page or MDX module). Handler-rendered views are `eco.page()` defaults the server entry imports; `src/views/` is a convention. Role is declared by name, never by folder: `.api`, `.server` and `.script` suffixes and a `_` prefix keep a file out of routing, and a layout is only what a Page passes as `eco.page({ layout })`.
3. Match MDX to the owning integration: React MDX via `reactPlugin`, Solid MDX via `solidPlugin`, Ecopages JSX MDX via `ecopagesJsxPlugin`, standalone via `mdxPlugin` with explicit `jsxImportSource`.
4. Register processors with factory functions: `lightningCssProcessorPlugin()`, `imageProcessorPlugin()`.
5. Processor and Integration build plugins are `EcoBuildPlugin` objects returned from `plugins(app)`.
6. Core owns plugin lifecycle ordering — see `reference/processors-and-plugins.md` before authoring custom plugins.
7. In mixed-integration apps, render a Foreign Child through the owning Integration's `EcoEmbed` (`@ecopages/ecopages-jsx/eco-embed`, `@ecopages/react/eco-embed`, `@ecopages/solid/eco-embed`, `@ecopages/kitajs/eco-embed`), which wraps `eco.embed()`. Plain opaque objects fail fast at core foreign-subtree queue boundaries — pass already-serialized HTML or use `EcoEmbed` instead of ad-hoc object children.
8. Type-check with `ecopages types && tsc --noEmit`. Bare `tsc` on a fresh checkout has no types for imported images or `ecopages:content/*`.

## Resources

- [Ecopages templates](https://github.com/ecopages/ecopages/tree/main/templates)
