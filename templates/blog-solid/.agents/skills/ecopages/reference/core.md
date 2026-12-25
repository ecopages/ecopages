# Core Concepts

## Contents

- Project structure
- The eco namespace
- Pages and views
- Components
- Metadata and SEO
- Common patterns
- Best practices

## Project structure

```
project/
├── src/
│   ├── pages/          # Filesystem Routes: Pages (eco.page, MDX, .html), Endpoints (*.api.ts), Generated Files (*.<ext>.file.ts)
│   ├── views/          # Convention: handler-rendered views
│   ├── layouts/        # Convention: layouts
│   ├── components/     # Convention: components
│   ├── handlers/
│   ├── includes/       # html.* (incl. html.html), head.*, seo.*
│   ├── lib/
│   ├── public/         # Copied to dist as written
│   └── styles/
├── eco.config.ts
└── package.json
```

Semantic discovery: `src/includes/html.*` and the error pages `src/pages/<status>.*` (404 and 500; also 400, 401, 403 and 409) resolve by basename and Integration extension.

## The eco namespace

- `eco.component()` — reusable components; **required** when declaring dependencies (scripts, stylesheets, child components)
- `eco.page()` — page routes with metadata, layouts, `paths`, `props`
- `eco.file()` — Generated Files: build-time `content` written as `llms.txt`, `feed.xml`, `search.json`, ...
- `eco.layout()` / `eco.html()` — semantic aliases for layouts and document shell

Browser scripts attach only through `dependencies.scripts`. Name them `<name>.script.ts` by convention: the suffix keeps the file out of routing but injects nothing.

## Pages and views

**Pages (`src/pages/`)** — Filesystem Routes, static by default (see Cache Strategy below). A route file default-exports a literal `eco.page(...)` call (no wrapper or alias), an HTML Page or an MDX module; anything else there fails the build. A file is not a route when its name has a `.server` or `.script` suffix (`.ts`, `.tsx`, `.js`, `.jsx`) or a `_` prefix on any path segment (`_card.tsx`, `_layout.tsx`). A `*.api.ts` (or `.api.tsx`, `.api.js`, `.api.jsx`) file under `src/pages` is an endpoint file instead, and a `<name>.<ext>.file.ts` (or `.file.js`) file a Generated File; see [server.md](server.md#endpoint-files) and [server.md](server.md#generated-files).

**Views** — `eco.page()` defaults imported by the server entry and rendered from handlers, in any folder (`src/views/` by convention); see [server.md](server.md#pages-vs-views).

**Layouts** — only what a Page passes as `eco.page({ layout: Base })` or `layout: [Outer, Inner]`; no folder or file name makes a layout. A section layout can sit beside its Pages as `_layout.tsx`.

```tsx
export default eco.page({
	metadata: () => ({ title: 'My Page', description: 'An example page' }),
	render: () => <h1>Hello</h1>,
});
```

**HTML Pages (`src/pages/**/*.html`)** — plain HTML routes that need no Integration or option in `eco.config.ts` (core registers its own). A file can be a body fragment, a `<head>` plus body markup, or a full document; the doctype and wrappers are dropped and the page renders inside `src/includes/html.*`, or a built-in HTML template when none exists. `src/includes/html.html` is the HTML template in plain HTML: an `<html>` with `<head>` and `<body>` and exactly one `<!-- eco:children -->` marker.

- Page `<title>`, `<base>`, canonical link, and `<meta>` with the same `name`/`property`/`http-equiv` replace the shell's in place; other head tags are added before `</head>`. `<html>`/`<body>` attributes merge (classes join).
- Relative `<link rel="stylesheet">`, `<style>`, `<script type="module" src>` (bundled), and classic `<script src>` (`.js` copied, `.ts` types stripped; no `import`/`export`, which needs `type="module"`) resolve against the file and are emitted where written. External and root-relative URLs and inline scripts stay literal. Images and fonts go in `src/public/` with root-relative URLs.
- No props, data hooks, Layout, `[param]` filenames, or SSR of custom elements; use `eco.page()` for those. `404.html` and `500.html` work as error pages. Two files for one route (`about.html` and `about.tsx`) is an error.
- A Page that sets `<title>` or description gets matching `og:title`, `og:description`, `twitter:title`, and `twitter:description` tags unless it writes them. Other social tags (`og:image`, `twitter:card`) are written by hand, usually as defaults in `html.html`.
- `html.html` cannot render `metadata`, so `eco.page()` Pages under it keep its static `<title>` and description. Mixed apps whose `eco.page()` Pages set metadata should keep a JSX or React `html.*`; HTML Pages work inside it too.

## Components and dependency discovery

In files declaring `eco.component()`, `eco.layout()`, `eco.html()`, or `eco.page()`, as well as MDX documents compiled through the `@ecopages/mdx` loader, Ecopages automatically discovers:

- **Child Components:** Direct imports of local `eco.component()` exports (relative, tsconfig aliases, and named `export { X } from` barrels) contribute dependencies transitively.
- **CSS Stylesheets:** Direct side-effect CSS imports (`import './counter.css'` or `import '@/styles/main.css'`) are extracted into the asset pipeline and stripped from server/browser modules. An explicit `dependencies.stylesheets` entry wins over a discovered import of the same file.
- **MDX Support:** In MDX files, top-level component and CSS imports are discovered while markdown code blocks and dynamic imports within functions are safely ignored. A catch-all Page that renders content entries combines its own assets with the entry's: `dependencies: async ({ props }) => mergePageDependencies({ stylesheets: ['./page.css'] }, await getEntryDependencies(props.entry.slug))`, with `getEntryDependencies` imported from `ecopages:content/<collection>/server`.

**Best practice:** Author **one `eco.component()` per file**. Co-locating multiple declared components in a single file will cause all components in that file to share discovered dependencies.

**Development vendor graph:** `ecopages dev` scans the static imports of every Page and `.script.` file before the first response and prebundles all package imports into `/assets/vendors/`; afterwards the graph changes only when a file or dependency changes, and a first page visit never reloads. A browser import nothing declares reaches the dev server with an error naming the importer: keep browser code in modules reachable from a Page or a `.script.` file, and have custom integrations declare the packages their generated or compiled browser code imports.

**What remains explicit:**

- **Browser scripts:** Declare in `dependencies.scripts`. Bundled Browser Script files can import local `.json` files as ES modules, including `with { type: 'json' }`. These imports update when the data changes in development. Use `{ src, ssr: true }` when the script registers a custom element that must SSR (Lit and Ecopages JSX Radiant hosts). `lazy` controls browser timing only. Code that must run before first paint, such as applying a stored theme, goes in `{ content }` on the Html shell: it is written into the `<head>` as an authored classic script, so it cannot import (move that to a `.script.ts` and use `src`) and cannot combine with `src`, `lazy` or `ssr`.
- **`export *` barrels & packages:** `export * from ...` and external packages are not followed. Use explicit `dependencies.components` for these. Named `export { Counter } from './counter'` barrels are discovered.

```tsx
import { eco } from '@ecopages/core';
import { Counter } from './counter';
import './my-component.css';

export const MyComponent = eco.component({
	dependencies: {
		// scripts remain explicit; Counter and my-component.css are discovered automatically
		scripts: [{ src: './my-component.script.ts', ssr: true, lazy: { 'on:visible': true } }],
	},
	render: ({ title }: { title: string }) => (
		<div>
			<h2>{title}</h2>
			<Counter />
		</div>
	),
});
```

## Metadata and SEO

Defaults in `eco.config.ts` via `defaultMetadata`. Page metadata merges automatically and flows to `html.tsx` → `Head` → `Seo`.

```tsx
export default eco.page({
	metadata: () => ({
		title: 'My Page',
		description: 'Page description',
	}),
	render: () => <div>Content</div>,
});
```

### Sitemap (opt in)

Disabled by default. Enable in `eco.config.ts`:

```typescript
import { defineConfig } from '@ecopages/core/config';

export default defineConfig({
	sitemap: {
		enabled: true,
		extraUrls: ['/rss.xml'],
		exclude: ['/admin/**'],
	},
});
```

Included URLs: successfully exported static pages whose metadata resolves and `robots.index !== false`. Omitted when metadata throws (fail-closed) or `cache: 'dynamic'`. `exclude` filters eligible pathnames; `extraUrls` always append (not filtered by exclude or page robots). Written to `dist/client/` after all pages export, during `ecopages build` only — not served by `ecopages dev`. Requires correct `baseUrl` / `ECOPAGES_BASE_URL` at build time. Output is sitemap.org 0.9 `<loc>` only (no `lastmod`). Full rules: [/docs/core/sitemap.md](https://ecopages.app/docs/core/sitemap.md).

## Common patterns

**Dynamic routes:** `src/pages/blog/[slug].tsx` sets `paths` returning `[{ params: { slug } }]` and `props` reading `params` and returning the props object. A catch-all `[...path]` captures an array.

**Cache Strategy:** `cache: 'static'` (the default; rendered at build), `cache: 'dynamic'` (rendered per request; `props` receives the request, Params, Query and Locals and returns what `render` receives, `render` never sees Locals, and Page `middleware` needs it), or `cache: { revalidate: seconds, tags }`. On any page other than a `cache: 'dynamic'` one, `cache` can be a function of `{ props, params, query }` that returns `'static'` or `{ revalidate, tags }`, evaluated per render, to tag each page of a dynamic route: ``cache: ({ params }) => ({ revalidate: 3600, tags: [`product:${params.slug}`] })``, so `services.cache.invalidateByTags(['product:a'])` drops only that page.

**Streaming:** `stream: true` on a `cache: 'dynamic'` Page sends its layout and fallbacks first and slow content when it is ready, under `ecopages start` only. Mark slow content with `<Loading fallback error>` from `@ecopages/jsx`, `<AutoSuspense>` from `@kitajs/html/suspense`, React's `<Suspense>`, or Solid's `<Loading>` from `solid-js`. Load it in a component, not in `props`. A Lit Page and an MDX Page do not stream: load the data in a component of an Ecopages JSX, Kita, React or Solid Page and pass it to the Lit component, or import the `.mdx` file into an `eco.page()` Page. Details: [/docs/core/streaming.md](https://ecopages.app/docs/core/streaming.md).

**Data fetching:** Prefer direct function calls in `paths` / `props` over HTTP to your own API during static generation.

**Type checking:** Imported images and `ecopages:content/*` get their types only when the processors set up, so a fresh checkout has none. Run `ecopages types && tsc --noEmit` (the templates' `typecheck` script) instead of bare `tsc`. It needs TypeScript 7.1.

## Best practices

1. Use `eco.page()` for routable pages
2. Author one `eco.component()` per file for clear auto-discovered dependency boundaries
3. Declare browser scripts, `export *` barrels, and external package dependencies explicitly in `dependencies`
4. Organize by feature
5. Use CSS variables with Tailwind v4 `@theme`
6. Match MDX to the owning Integration
