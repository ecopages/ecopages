# Ecopages

A file-based web framework for building HTML-first multi-page applications, with optional interactive islands and incremental static regeneration.

## Contents

- [Language](#language)
- [Relationships](#relationships)
- [Flagged ambiguities](#flagged-ambiguities)
- [Further reading](#further-reading)

## Language

**Page**:
The default export of a route file with role `page`, or a view passed to `app.static()`, `ctx.render()` or an error-page helper. An Integration decides what is valid: an `eco.page()` result, an HTML Page or an MDX module; a route file whose default export is not one fails the build. Pages declare render logic, optional data hooks (`props`, `paths`), metadata, a Layout and a Cache Strategy. A route file declares its Page with a literal `eco.page(...)` call in that file.
_Avoid_: Route, view

**Layout**:
A shell that wraps a page's content, providing structure (headers, navigation, footers) that persists across page navigations. A Layout is only what a Page passes as `eco.page({ layout })` (one, or an outer-to-inner array): a plain function typed with `LayoutProps`, or an `eco.layout()` result when it needs a wrapper. It must render its `children`. No folder or file name makes a module a Layout.
_Avoid_: Template, wrapper

**Component**:
Any reusable UI unit that can be composed into pages, layouts, or other components. Components are framework-agnostic and carry no routing semantics.
_Avoid_: Part, piece

**Html**:
The outermost document shell component that wraps the entire page (the `<html>` element and its children). There is typically one per application.
_Avoid_: Root, app shell

**Integration**:
A plugin that owns rendering for a file type (e.g., React, Solid, KitaJS, Lit, MDX). Each Integration declares a file extension, provides a renderer, and owns its hydration strategy.
_Avoid_: Plugin, adapter, template language

**Processor**:
A build-time plugin that transforms assets like stylesheets (PostCSS, Tailwind) or images. Processors are registered alongside Integrations but have distinct contracts. At most one Processor in an app declares a `stylesheet` capability; its declared extensions, plus `.css`, are what core treats as stylesheets. A `stylesheet` capability with `cssModules: true` scopes **CSS Modules**: its transform returns the scoped CSS and `exports`, the class map.
_Avoid_: Plugin, asset plugin, transformer

**Static Page**:
A page with a static cache strategy (the default). Its HTML is generated at build time and served identically to all requests.
_Avoid_: Pre-rendered page

**Dynamic Page**:
A page that opts into dynamic caching (`cache: 'dynamic'`). Its HTML is generated on every request. Only a Dynamic Page may list middleware; on any other page it is an error.
_Avoid_: Runtime page, server page

**Cache Strategy**:
How long a rendered page is cached and when it can be revalidated. Three strategies exist: `'static'` (reuse HTML until the next deploy; browsers revalidate with ETag), `'dynamic'` (cache nothing), and `{ revalidate: number, tags?: string[] }` (time-based + tag-based revalidation, also called _revalidating cache_ or _ISR_; browsers revalidate with ETag, a shared cache may keep the page for `revalidate` seconds). Any Page other than a Dynamic Page may declare a function of its Params, Query and props that returns `'static'` or `{ revalidate, tags? }`, evaluated per render, so each page of a dynamic route carries its own tags. `immutable` belongs only on content-hashed asset URLs.
_Avoid_: Cache mode, caching behavior

**Static-First Rendering**:
The architectural principle where pages are rendered as static HTML at build time by default, and only fall back to dynamic request-time rendering when necessary (e.g., when a page requires server-side data).
_Avoid_: SSG first, pre-render first

**Build-Time Rendering**:
Rendering that happens during the build phase, producing static HTML files ahead of time.
_Avoid_: Pre-rendering, static generation

**Request-Time Rendering**:
Rendering that happens when a request arrives at the server. The output depends on the request and is not pre-computed.
_Avoid_: Server-side rendering (use "dynamic page" for the cached variant), runtime rendering

**HTML Page**:
A Page authored as a plain `.html` file, a route file under `src/pages/` or an imported view anywhere in the app, rendered inside the Html shell with the app's default Cache Strategy. It has no props, data hooks, Layout, or hydration contract.
_Avoid_: Static HTML file, HTML template

**Filesystem Route**:
A route automatically discovered by scanning the pages directory. Files follow conventions (e.g., `pages/about.tsx` becomes `/about/`, `pages/blog/[slug].tsx` becomes `/blog/[slug]/`); a Page's URL ends in a slash, an Endpoint's and a Generated File's do not. Its role is `page` for a Page file, `endpoint` for an Endpoint and `file` for a Generated File. A **Role Suffix** (`.server`, `.script`) or a **Private File** is not a Filesystem Route.
_Avoid_: Automatic route, file-based route

**Endpoint**:
A Filesystem Route declared by a file under the pages directory ending in `.api.ts`, `.api.tsx`, `.api.js` or `.api.jsx`, whose method handler exports (`GET`, `POST`, ...) answer its requests. It follows the Page pathname rules with the whole `.api.*` ending as the dropped marker (`pages/api/users.api.ts` becomes `/api/users`) and is never a Page: no Layout, no Cache Strategy, no Build-Time Rendering. It always answers at request time, so it needs a server. An `app.get()` handler is an Explicit Route, not an Endpoint.
_Avoid_: API route, API page, handler file

**Generated File**:
A Filesystem Route declared by a file under the pages directory named `<name>.<ext>.file.ts` or `.file.js`, whose default export `eco.file({ paths?, content })` the build turns into the file `<name>.<ext>` (`pages/llms.txt.file.ts` becomes `/llms.txt`, `pages/docs/[...slug].md.file.ts` becomes `/docs/<slug>.md`). `content` returns a string, bytes, or a JSON value on a `.json` route. It never needs a server: a production server and a static host serve the written file, and only development runs it per request.
_Avoid_: static endpoint, exported endpoint, generated route

**Role Suffix**:
The part of a file name that declares what the file is before the build reads it: `.api.<ext>` (Endpoint), `.file.<ext>` (Generated File, `.ts` or `.js` only), `.server.<ext>` (server-only module), `.script.<ext>` (Browser Script), where `<ext>` is `.ts`, `.tsx`, `.js` or `.jsx`. It is matched before template extensions, never registered by an Integration, and a role segment anywhere else in a file name under the pages directory fails the build.
_Avoid_: File marker, naming convention

**Private File**:
A file or folder under the pages directory whose name starts with `_` (`_card.tsx`, `_layout.tsx`, `_parts/`). It is never a Filesystem Route, so it can sit next to the Pages that use it.
_Avoid_: Hidden file, ignored file

**Browser Script**:
A module a Page or Component attaches through `dependencies.scripts`, conventionally named `<name>.script.<ext>`. The suffix keeps it out of routing and says it is a browser module; the declaration still attaches it.
_Avoid_: Client script, client file

**Browser Runtime**:
A package module that holds page-wide browser state that every script of a page shares, such as the navigation coordinator, a router or an Integration's hydration state. One instance per document.
_Avoid_: global runtime, window runtime.

**Explicit Route**:
A route registered programmatically via the app API (e.g., `app.static(path, view)` for page routes or `app.get(path, handler)` for handlers), bypassing filesystem discovery.
_Avoid_: Programmatic route, registered route

**View Reference**:
A handle for an Integration-owned view imported from the server entry or an Endpoint; the view is the file's default export, so a file without one is not a view and imports as itself. The default import is not the compiled view: development loads the file through the app module loader so an edit shows without a process restart, and production reads the module from the server-modules map. Two imports of one view share one reference. Pass it to `ctx.render`, `ctx.renderPartial`, `app.static`, and error pages.
_Avoid_: view module loader, view path, server module path

**Route Registry**:
A router module that owns the canonical record of all Filesystem Routes in one application. It is responsible for route discovery, request-time matching, and reload of the route set during development.
_Avoid_: Router service, route map

**Template Route**:
The canonical route pattern declared by a Page, Endpoint or Generated File, before any dynamic params are resolved. For example, `/blog/[slug]` is a Template Route.
_Avoid_: Route path, abstract route

**Static Path Expansion**:
One concrete URL path derived from a dynamic Template Route via the `paths` hook of a Page or a Generated File. For example, `/blog/hello-world` is a Static Path Expansion of `/blog/[slug]`.
_Avoid_: Concrete route, generated route

**Params**:
Dynamic segments captured from a route's URL path; a catch-all captures an array. For example, in `/blog/[slug]`, the `slug` param captures the actual value (e.g., `{ slug: 'my-post' }`), and `/docs/[...path]` captures `{ path: ['a', 'b'] }` for `/docs/a/b`. A Page's `paths` hook lists the Params known at build; its `props` hook receives Params, from `paths` at build and from the request at run time.
_Avoid_: Path params, route params, URL segments

**Query**:
Search parameters from the URL string (the part after `?`). For example, `/search?q=typescript&sort=date` produces `{ q: 'typescript', sort: 'date' }`.
_Avoid_: Search params, query string

The HTTP QUERY method (`defineQuery`, `app.query()`) is unrelated: it carries its query in the request body, while **Query** is always the URL's search parameters, available on every method as `ctx.query`.

**Locals**:
Request-scoped data injected by middleware or the request pipeline (e.g., authenticated user, session, context from an upstream service). Locals are not part of the URL.
_Avoid_: Request context, server context

**Dependencies**:
Metadata describing what a Component needs to render correctly: stylesheets, scripts, and nested Components. Explicit declarations and supported static imports both supply this metadata, including the imports of plain function components, which belong to the nearest declared Component, Layout or Page importing them. Wrap a Component in `eco.component()` only when it needs browser scripts, stylesheet attributes, an `integration` override, or rendering by another Integration; Layouts use `eco.layout()` only for those needs, and the Html shell stays declared. The dependency pipeline decides which assets to inject. JavaScript imports retain their module execution semantics.
_Avoid_: Requirements, imports

**Foreign Child**:
A child Component encountered during render whose owning Integration differs from the current Integration. A Foreign Child cannot be rendered inline by the current Integration and must be handed off for resolution by the owning Integration.
Its owner is resolved from `config.integration`, then the Component's build-time identity, then the inherited owner. Only a declared Component can be a Foreign Child. The build catches a plain function component rendered by another Integration when the two Integrations compile JSX with different runtimes (a plain React component in a Kita or Ecopages JSX Page); Lit pages and MDX are not checked.
_Avoid_: Boundary, cross-integration child

**Foreign Subtree**:
The rendered result of a Foreign Child and any of its descendants that must be resolved by the owning Integration before control returns to the current Integration.
_Avoid_: Cross-integration boundary

**Foreign Boundary**:
What an Integration that hydrates renders in the browser where the server placed a Foreign Subtree: an element that keeps the server HTML, since the Integration cannot render the Foreign Child itself.
_Avoid_: Placeholder, foreign stub (the build module that makes boundaries)

**Page Browser Graph**:
The browser-reachable module graph derived from one Page and its lazy browser entries. It determines which browser code, chunks, and shared runtime code are emitted for that Page.
_Avoid_: Client bundle, app bundle, vendor graph

**Page Package**:
The stylesheets and scripts core injects into one render of a Page: the Dependencies of the Components route preparation reached, the Page Browser Graph, island and lazy-entry builds, and Integration runtimes. Route preparation builds it before any Component renders; rendering does not change it. An HTML Page writes its own declared assets into its markup instead.
_Avoid_: Page assets, render assets

**SSR Policy**:
Integration-owned rules that decide how a Page or Component is rendered on the server and what browser bootstrap contract that server output requires.
_Avoid_: SSR flag, hydration mode, server toggle

**Island Host**:
A hydratable component SSR root stamped with `data-eco-island` and `data-eco-island-integration` so devtools and client runtimes can discover interactive islands without integration-specific selectors.
_Avoid_: island wrapper, hydration target

**Dev Toolbar**:
A development-only in-browser inspector injected during `ecopages dev`. It surfaces navigation, dependency, island, and accessibility diagnostics without shipping to production. Extend it by replacing `devToolbar.package` with a custom client package; integrations do not register dock apps.
_Avoid_: dev overlay, debug widget

**Sitemap**:
An optional `sitemap.xml` written during static export when enabled in app config. It lists absolute URLs for successfully exported, indexable pages plus configured `extraUrls`.
_Avoid_: URL list, crawl map

**Docs kit**:
`@ecopages/docs-kit`: a documentation site described once through `defineDocs()`, its content collection, sections and the features it turns on (a **Markdown twin**, `llms.txt`, Mermaid, the home twin `/index.md`, the not-found twin `/404.md`, agent skills), wired into the build by `docsMdx()` and the `llmsTxtFile()`, `markdownTwinFile()`, `searchIndexFile()`, `collectionSearchIndexFile()`, `notFoundTwinFile()`, `homeTwinFile()`, `agentSkillsIndexFile()` and `agentSkillFiles()` Generated Files. A section's `index.mdx` is its landing page, at `/docs/<section>`. A feature left off contributes no plugin, URL or script.
_Avoid_: Docs theme, docs framework

**Markdown twin**:
The Markdown version of a docs Page, served at the Page's path with `.md`, such as `/docs/<section>/<slug>.md`, and advertised as the Page's `rel="alternate"`. It is a **Generated File** written by **Extraction**; a Page with `llms: false` has none.
_Avoid_: Markdown export, raw page

**Extraction**:
Reading an MDX page into Markdown and sections without rendering it: imports dropped, known Components turned into Markdown by import identity, other Components reduced to their text. Each section carries the id the rendered heading has.
_Avoid_: Scraping, MDX to Markdown conversion

**Search record**:
One heading section of a page as a search index stores it: `{ id, url, anchor, page, heading, text, section }`, where `anchor` is the id of the rendered heading, or `''` for the top of the page. A **Docs kit** site builds its records through **Extraction**; a page with `search: false` has none, whatever its `llms` says. A site without Extraction or heading ids, such as the llm-wiki template, writes one record per page.
_Avoid_: Search document, chunk

**Search provider**:
The engine a search index is written and searched with: `write(records)` returns the index file's content at build, and `load(content)` searches it in the browser or on a server, with the same options. MiniSearch is the **Docs kit** default; it needs no server.
_Avoid_: Search engine (for the contract), search backend

**Base Path**:
The path a site is served under, such as `/repo` for `https://user.github.io/repo/`, set with `basePath` in app config. It is `''` for a site at the origin root. A **Site Path** is a pathname relative to it (`/about`); the public URL is the Base Path followed by the Site Path (`/repo/about`). `baseUrl` stays an origin.
_Avoid_: base URL (the origin), mount path

## Relationships

- A **Page** is composed from a **Component** tree, optionally wrapped by a **Layout**, all rendered within an **Html** shell
- Each **Page** declares its **Layouts** by reference (none, one, or an outer-to-inner stack); an **HTML Page** declares none
- An **HTML Page** needs no **Integration** in app config: core appends a built-in **Integration** for `.html` unless a user **Integration** claims the extension. Its **Html** shell is the app's one `html` template (`src/includes/html.html` or another Integration's `html.*`), or a built-in shell when there is none
- Pages are discovered as **Filesystem Routes** or registered as page-owned **Explicit Routes**
- **Explicit Routes** may also register non-page handlers such as `app.get()` handlers
- An imported view becomes a **View Reference**: `ctx.render`, `ctx.renderPartial`, `app.static`, and error pages resolve it at render time
- **Filesystem Routes** are classified as exact, dynamic, or catch-all based on file naming conventions, and carry the role `page`, `endpoint` or `file`; one route belongs to one file, whatever the roles and parameter names
- Only `page` **Filesystem Routes** are rendered at **Build-Time Rendering** or appear in the **Sitemap**; `page` and `file` routes can produce **Static Path Expansions**
- A **Route Registry** owns the canonical set of **Filesystem Routes** for one application and supports reload during development
- Each **Filesystem Route** is stored as one **Template Route**; dynamic routes may also produce **Static Path Expansions** for build-time rendering
- Every **Page** has a **Cache Strategy** (default: `'static'`)
- **Static Pages** are generated at **Build-Time Rendering**; **Dynamic Pages** use **Request-Time Rendering**
- **Static-First Rendering** is the pattern: static by default, dynamic when necessary
- Each **Page** receives context: **Params** (from dynamic routes) and **Query** (from URL); only a **Dynamic Page**'s `props` hook and its layout entry factories also receive **Locals** (from middleware), and `render` reads what `props` returned
- An **Integration** owns rendering for a specific file extension; multiple Integrations coexist as peers
- A **Processor** owns transformation of non-page assets (e.g., stylesheets); Integrations and Processors are distinct
- **Dependencies** combine explicit declarations with discovery of direct local Eco Component imports (including named `export { X } from` barrels) and relative, aliased or package side-effect CSS imports, walking through plain local modules to the side-effect CSS and Eco Components they import. A CSS Module import (`import styles from './card.module.css'`) keeps its binding for the class map and delivers the scoped CSS as a stylesheet Dependency of the declaration discovery attributes it to; with no Processor that scopes CSS Modules the build fails. Inside the app root, a plain module's side-effect CSS import that no declaration reaches fails the build. Explicit asset settings take precedence; inferred stylesheet provenance stays on Component identity until collection. Scripts retain explicit server and browser loading policy. Merging Page and content Dependencies keeps each file's contribution so relative assets resolve against the file that declared them.
- When an **Integration** encounters a **Foreign Child**, it must hand off the corresponding **Foreign Subtree** to the owning **Integration** before final HTML is returned
- Each **Page** may produce one **Page Browser Graph**, including any lazy browser entries that belong to that Page
- An **Integration** may apply an **SSR Policy** per Page or Component without forcing one global browser runtime bundle for every Page
- When enabled, a **Sitemap** is written after static export hooks complete; it lists eligible **Static Path Expansions** and other exported static routes whose page metadata allows indexing
- **Page** metadata `robots.index: false` removes a route from the **Sitemap** when metadata resolves during export; metadata resolution failures omit the URL as well (fail-closed)
- `sitemap.exclude` filters eligible pathnames; `extraUrls` append other URLs, such as a feed or a **Dynamic Page**, which bypass `exclude` and page-level robots checks
- A **Docs kit** site's **Markdown twins** are **Generated Files** the build writes beside its **Static Pages**, from the same MDX source through **Extraction**
- A **Docs kit** site has one search index per content collection, each one **Generated File** (`searchIndexFile()` for the docs, `collectionSearchIndexFile()` for another collection, which a layout loads through its `searchIndex`), written by a **Search provider** from the **Search records** **Extraction** gives that collection's pages

## Flagged ambiguities

- "static" historically refers to "no server needed," but in Ecopages it means "rendered at build time and reused until the next deploy." A **Static Page** may run on a server during **Request-Time Rendering** of other pages; it just uses pre-computed HTML. Resolved: use "Static Page" (cache strategy) not "static site" (deployment model) to avoid confusion.
- "rendering" can mean the act of converting a Component to HTML, or the runtime service that does it. Resolved: "rendering" is the act; "renderer" or "rendering service" is the service.
- Component, Layout, Page, Html all have the same underlying type shape. Resolved: they are four distinct **component roles**, not four different types. The role determines what semantic contract the component fulfills (e.g., a Layout receives `children` and context; a Component does not).

## Further reading

- [AGENTS.md](./AGENTS.md) — coding standards, and documentation routing
- [Developer pages](./apps/docs/src/content/dev) — architecture, served at `/dev`
- [Sitemap](./apps/docs/src/content/docs/core/sitemap.mdx) — user guide for automatic `sitemap.xml` generation
