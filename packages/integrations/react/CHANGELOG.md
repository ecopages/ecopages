# Changelog

## 0.19.0

### Minor Changes

- [#1744](https://github.com/ecopages/ecopages/pull/1744) [`03efa8a`](https://github.com/ecopages/ecopages/commit/03efa8ac8201745a0294709dbb77c85e874acd2c) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** a build, and a render whose result is cached, now fails when a `<Suspense>` boundary of a finished React render throws, or is still pending at the time limit, where the browser does not retry it. Before, the fallback was stored and nothing replaced it. This covers a Page that does not hydrate, the HTML template, a Component in a Page of another Integration that is no island, and the `children` of another Integration's component. What the browser hydrates, a hydrating Page with its Layouts or an island, still serves the fallback. To migrate, fix what the error names, catch it in the component and render what should be stored, or hydrate the Page. Failures of finished renders are now logged by Ecopages under the name of the Page, as those of streamed Pages are.

- [#1738](https://github.com/ecopages/ecopages/pull/1738) [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** remove the `renderTimeoutMs` option of `reactPlugin()`. To migrate, delete the option: every React render of a route, streamed or not, has the 10-second time limit of Ecopages, which cannot be changed. One limit covers the whole route, React components in a Page of another Integration included, which used to get the full limit each. A finished render that passes it keeps the fallback of each unfinished `<Suspense>` boundary, and fails when content outside every boundary is still waiting, or when its HTML is cached and the browser does not hydrate the boundary.

### Patch Changes

- [#1743](https://github.com/ecopages/ecopages/pull/1743) [`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc) Thanks [@andeeplus](https://github.com/andeeplus)! - Match `@ecopages/core`, which removes `canAttachAttributes` and checks for a single root element itself.

- [#1732](https://github.com/ecopages/ecopages/pull/1732) [`c528403`](https://github.com/ecopages/ecopages/commit/c528403b6a1ee4f02bc3bf1e97884e4aa3f1e08c) Thanks [@andeeplus](https://github.com/andeeplus)! - Stop wrapping the Foreign Subtrees of a React tree that never hydrates in `<eco-foreign-subtree>`: a view returned by `ctx.renderPartial()`, and a React Layout around another Integration's Page. A `<tr>` or `<option>` now stays in its table or select.

- [#1732](https://github.com/ecopages/ecopages/pull/1732) [`624821b`](https://github.com/ecopages/ecopages/commit/624821b2d181189d78a4be17557a35310ec7bf49) Thanks [@andeeplus](https://github.com/andeeplus)! - Stop counting tag-like text in a script, style or comment when React checks that a component renders one root element. A declared Island with an inline script or JSON-LD that holds `</div>` no longer fails with "does not render one root element", and an implicit Island with such content now gets its Island Host and hydrates instead of staying static HTML.
- Updated dependencies [[`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc), [`b364f22`](https://github.com/ecopages/ecopages/commit/b364f22aa3b78bc190cbae5cae6a6ee5ed2c3245), [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315), [`412b8d6`](https://github.com/ecopages/ecopages/commit/412b8d6742c3257002df094231c6ff1ed5c5c63c), [`b63fb77`](https://github.com/ecopages/ecopages/commit/b63fb776913b6962281664d66a167401c34db489), [`bab0fee`](https://github.com/ecopages/ecopages/commit/bab0feeba8932cb5f237f1d587b19c345f411627), [`e59df83`](https://github.com/ecopages/ecopages/commit/e59df833a828ade0ab212a0ea595baea0048aa2a), [`64e4f2f`](https://github.com/ecopages/ecopages/commit/64e4f2fa775fd08c71205e93ac9021709ed16796), [`381c1d6`](https://github.com/ecopages/ecopages/commit/381c1d635a97e6fc2976b74979226fdfeaa6f7fb), [`70fd503`](https://github.com/ecopages/ecopages/commit/70fd50373b999e02652b2750281595c77c55fa13), [`7e4c874`](https://github.com/ecopages/ecopages/commit/7e4c874b347b3c498f5af3b2d9f03ef9cbdd0c02), [`3716dc4`](https://github.com/ecopages/ecopages/commit/3716dc4b6839daca839cbc4018249705a8d5c492), [`74a2a61`](https://github.com/ecopages/ecopages/commit/74a2a616e1506d4513dc9a921d65d25d9f0da280), [`7cdd661`](https://github.com/ecopages/ecopages/commit/7cdd661f5e154e326315fb6e86e520e84ff6457d)]:
    - @ecopages/core@0.19.0
    - @ecopages/mdx@0.19.0
    - @ecopages/file-system@0.19.0

## 0.18.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.18.1
    - @ecopages/file-system@0.18.1
    - @ecopages/mdx@0.18.1

## 0.18.0

### Minor Changes

- [#1613](https://github.com/ecopages/ecopages/pull/1613) [`5173ac4`](https://github.com/ecopages/ecopages/commit/5173ac4c2e4a1e9bc2280db25d7a6996db38f7d9) Thanks [@andeeplus](https://github.com/andeeplus)! - Browser code can no longer import a file that may hold secrets. `ecopages build` put the content of such a file into the scripts it wrote; it now fails, and `ecopages dev` shows the same error, which lists each import with the file it leads to.

    The files are the ones the development server never serves: `.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, a file with the extension `.pem`, `.key`, `.crt`, `.cer`, `.der`, `.p12` or `.pfx`, anything inside `.git`, and a link to or from one of these. The check covers page and layout scripts, component scripts, hydrated components and the packages they import. In a TypeScript file, an import whose value is never used is removed first and does not count. With `@ecopages/react`, `fs.readFileSync(path.resolve('.env'), 'utf8')` in browser code fails too; a read that only `props` makes still works.

    To fix the error, read the value on the server, for example in the page's `props`, and return only what the browser may see. If the content is public, rename the file: `.env.json` to `settings.json`, for example. If a package ships the file, use that package on the server only. Server code still imports these files.

    A stylesheet that a Component or an HTML file declares, or that a module imports, is refused in the same way when it is one of these files or a link to one.

- [#1615](https://github.com/ecopages/ecopages/pull/1615) [`0dcaf82`](https://github.com/ecopages/ecopages/commit/0dcaf826a3efb6f32523a3f37b4f8fca98271d17) Thanks [@andeeplus](https://github.com/andeeplus)! - A React component can be interactive on a Page that does not hydrate: `eco.component({ island: true })`. Set `reactPlugin({ hydratePages: false })` for such Pages. Before, a React Page without a `router` or `explicitGraph: true` was HTML only.

    `island` also takes one trigger, which delays the code of the component and its hydration. A click that comes too early is kept and runs once the component has hydrated, with or without a trigger. A submit that comes too early is kept only with a trigger, once the island's script has run on the page.

    ```tsx
    export const AddToCart = eco.component({
    	island: { 'on:visible': true }, // or { 'on:idle': true }, { 'on:interaction': 'mouseenter,focusin' }
    	render: ({ productId }: { productId: string }) => <AddToCartButton productId={productId} />,
    });
    ```

    An island takes JSON props and no children, and renders one root element; anything else is an error that names the component. On a Page that hydrates, the option changes nothing.

- [#1647](https://github.com/ecopages/ecopages/pull/1647) [`047fd7c`](https://github.com/ecopages/ecopages/commit/047fd7c826209bacba6d74fc0b071938906bea69) Thanks [@andeeplus](https://github.com/andeeplus)! - A `lazy` script works on React and Solid Components, Layouts and Pages, whose content became `[object Object]` or failed the build, and on every Lit template. It keeps working on a `.lit.tsx` Component whose JSX returns a string of markup that starts with an element.

    - A lazy script with `on:visible` never loaded when its trigger was on the host of a React or Solid Island. The trigger is now on the element of the Component.
    - The trigger of a Page is on the Page, no longer also on its outer Layout.
    - A Component with a lazy script that renders only text keeps its text, and the server warns once with its file: its lazy scripts do not load without an element. The same holds for a Lit Component that returns a Component of another Integration by itself, outside a template.
    - A Component with a lazy script and a `<Suspense>` as its root fails on a Page with `stream: true`, with an error that names its file: put an element around it.
    - A React Html template with a lazy script that renders `<html>` through another component fails, with an error that names its file. Return `<html>` from the template itself.
    - The trigger is never on a `<style>`, `<script>`, `<link>`, `<meta>` or `<template>`, but on the first element after it. An empty `<template>` with an attribute, such as an `id`, still fails as the first element, since frameworks leave one where content is still to come.
    - After a client navigation between React Pages, the lazy scripts of the React Components on the new Page do not load, except of those the code of a server component renders. `ecopages dev` now names them in the browser console.
    - Integrations have a new optional renderer hook, `wrapContent(content, { tag, attributes })`, which returns what a Component rendered inside that element. It returns `content` itself when no wrapper works for it, as for text, and the server then warns that the lazy scripts need an element.

- [#1707](https://github.com/ecopages/ecopages/pull/1707) [`3fe7e0e`](https://github.com/ecopages/ecopages/commit/3fe7e0e2b5d0bcc31d096a94de4742944008ec57) Thanks [@andeeplus](https://github.com/andeeplus)! - Build browser modules, integration bootstraps, and CSS for declared `eco.component({ island })` components reachable from `app.ts` or Endpoint files (`pages/**/*.api.*`), and stamp them as Island Hosts in `ctx.renderPartial()`.

    Rendering a declared `island` component in production without a built browser module now throws an error naming the component file instead of silently falling back to static HTML. If you hit this error, import the component from `app.ts`, an Endpoint, or a Page so `ecopages build` includes it, or remove `island` if it should render as static HTML. Non-island `eco.component()` modules imported only by server code are not pulled into the browser build.

- [#1712](https://github.com/ecopages/ecopages/pull/1712) [`1c22c14`](https://github.com/ecopages/ecopages/commit/1c22c143d75f97c3f0aeee2efd2928d51f446bf8) Thanks [@andeeplus](https://github.com/andeeplus)! - React Pages hydrate and navigate in the browser without any setup. The client router is now part of `@ecopages/react`, and `@ecopages/react-router` is no longer published.

    To upgrade, remove `@ecopages/react-router` from your dependencies, and in `eco.config.ts` remove its import and `router: ecoRouter()`:

    ```ts
    reactPlugin();
    ```

    - Pass the options you gave `ecoRouter()` to `router`: `reactPlugin({ router: { viewTransitions: false } })`.
    - Import `useRouter` from `@ecopages/react/router`.
    - If your app hydrates its Pages without a router, replace `explicitGraph: true` with `router: false`. `explicitGraph` is now an error.
    - If your React Pages are static, or you use React only for islands, set `hydratePages: false`. This was the default without a router.

    A custom React router can no longer be plugged in. `ReactRouterAdapter`, `EcoRouter`, `PageContent` and `PageState` are gone, and so are the entries of `@ecopages/react` that only a router used: `router-adapter`, `layout-compose`, `page-runtime`, `page-hydration`, `page-data-reader` and `serialize-page-data-script`.

- [#1672](https://github.com/ecopages/ecopages/pull/1672) [`d4071ae`](https://github.com/ecopages/ecopages/commit/d4071ae7761c572dde4b1374a1451f9c960f7d08) Thanks [@andeeplus](https://github.com/andeeplus)! - The React client router keeps the last 50 pages it fetched, as the browser router does, so a link or a step back to one shows it without a request. A static page is kept until the visitor leaves the site, and a `cache: { revalidate: N }` page for at most N seconds. A `cache: 'dynamic'` page is still fetched on every visit, and so is a view that a handler renders with `ctx.render()`: it is now sent with `Cache-Control: no-store` unless the handler sets that header. Before, the browser router kept such a view until the visitor left the site.

    A page of `app.static()` is now sent with the `Cache-Control` of its own cache strategy, as a page in the pages directory is. It was sent without one. When a part of such a page fails to render, the response is an error instead of the page with its fallback, unless the page is dynamic.

    To show a dynamic page again without a request for a short time, set `keepDynamicPages` to a number of seconds. It works in a production build; `ecopages dev` asks the server on every visit:

    ```ts
    reactPlugin({ router: { keepDynamicPages: 30 } });
    ```

    A call of a server function drops every kept page. If your app changes data another way, such as with its own `fetch`, and shows it on static or timed pages, call `clearNavigationHtmlCache()` from `@ecopages/core/client` after the change. A navigation to the page that is shown always asks the server.

    The browser router now keeps 50 pages too, where it had no limit. Both routers ask the server again for a link that redirected to another page, such as one a guard sent to the sign-in page. A page that was still loading when its URL was invalidated is no longer kept by either router.

- [#1648](https://github.com/ecopages/ecopages/pull/1648) [`e49c5a0`](https://github.com/ecopages/ecopages/commit/e49c5a084e4cb9a26841392c5792148f8dcb6236) Thanks [@andeeplus](https://github.com/andeeplus)! - React server components and server functions, as an experimental option: `serverComponent()` renders on the server only, and browser code calls a `serverFunction()` that the server runs. Both come from `@ecopages/react/server`, and `useRefresh()` and `ServerFunctionError` from `@ecopages/react/client`.

    Every function names who may call it. A guard on a Page does not protect the functions the Page uses, and a guard on a function does not check that a record belongs to the caller: do that in the handler.

    ```tsx
    export const Product = serverComponent({
    	input: z.object({ id: z.string() }),
    	render: async ({ id }) => <h2>{(await db.product(id)).name}</h2>,
    });

    export const renameProduct = serverFunction({
    	input: z.object({ id: z.string(), name: z.string() }),
    	middleware: [requireEditor],
    	handler: ({ input, locals }) => db.renameOwn(locals.user.id, input.id, input.name),
    });
    ```

    `IntegrationPlugin` has `importQuery()`, for an Integration that builds a variant of the modules some file imports.

    They render React components only: a component of another Integration fails there with an error, unless the Page passes it in as children.

    A component with a `lazy` script loads it also inside a server component and in the React a function returns.

    Server components run with React's own build for them, so `cache()` works, and a `'use client'` component of an installed package can be rendered in one. They can import `react-dom/server` too, to make an HTML string such as an email.

    Turn it on with `reactPlugin({ experimental: { serverComponents: true } })`, and install `react-server-dom-parcel` at the version of `react`, 19.3.1 or later. An app without the option needs neither and builds the same browser files as before. Browser code that imports `@ecopages/react/server` without it fails, in development and in the build.

    When a refetch of the page fails during development, the error overlay now shows what the server answered, not only its status.

- [#1685](https://github.com/ecopages/ecopages/pull/1685) [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805) Thanks [@andeeplus](https://github.com/andeeplus)! - An export that needs a Node built-in or a `.server` module is no longer `undefined` without a word when browser code uses it. A production build fails and names the export and its module, also when the import goes through a path alias. In development, calling it throws an error that says it is server-only. A server-only `import()` or `require()` counts like a static import.

    `export type * from './user.server'` and `export { type User } from './user.server'` no longer fail the browser build.

- [#1709](https://github.com/ecopages/ecopages/pull/1709) [`ec964ff`](https://github.com/ecopages/ecopages/commit/ec964ff3816c1af6a18de2d48d2ddd07a59cf6ec) Thanks [@andeeplus](https://github.com/andeeplus)! - Mount React and Solid Island Hosts when a DOM swap inserts them. Dispose detached top-level hosts and preserve nested hosts while their owner keeps them. Use `mountIslands(root)` and `unmountIslands(root)` from `@ecopages/core/client` to manage a subtree explicitly.

### Patch Changes

- [#1716](https://github.com/ecopages/ecopages/pull/1716) [`cf5f7bb`](https://github.com/ecopages/ecopages/commit/cf5f7bb5b7b158f4ed2cc8bb8587a6f7da47225c) Thanks [@andeeplus](https://github.com/andeeplus)! - Show the page of the URL when the visitor goes back or forward after a reload, before the client router has started. The URL changed and the old page stayed.

    Two more changes come with it in `browser-router`. A page that redirects when the visitor goes back to it now shows its final URL. A navigation leaves `null` in `history.state`, as the React and Solid routers do, where it left `{}`, and one that replaces the entry with the same URL keeps the state it has.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`4a548b4`](https://github.com/ecopages/ecopages/commit/4a548b41c55004f56ce82fb6bffa3fd4cd15cd38) Thanks [@andeeplus](https://github.com/andeeplus)! - A page that renders components of a large client library from a server component takes less time on the server. For each component, React got a copy of every export of the library.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`f0df6aa`](https://github.com/ecopages/ecopages/commit/f0df6aa5f17b3c58a8c9a0f23da74c4df572caac) Thanks [@andeeplus](https://github.com/andeeplus)! - `ServerFunctionError` has the `details` of the `HttpError` a server function throws, so the browser code that called it can read them.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`01a2bb6`](https://github.com/ecopages/ecopages/commit/01a2bb619226d1f35e424af567592c918467d729) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, an edit to the HTML template shows on an open page that uses the React client router, and an error page of a page that hydrates loads the page again once the error is fixed. Both needed a manual reload.

- [#1628](https://github.com/ecopages/ecopages/pull/1628) [`4aeb063`](https://github.com/ecopages/ecopages/commit/4aeb063df4fc313c1f0d57db45eb7a6e585a4161) Thanks [@andeeplus](https://github.com/andeeplus)! - A component loaded with `dynamic()` without `ssr: true` hydrates without a mismatch outside `ClientOnly`: the browser first renders nothing in its place, as the server does, then loads it. TypeScript checks the props against those of the loaded component; it refused every prop before.

    Put a `<Suspense>` close around such a component. While it loads, React shows the fallback of the nearest `<Suspense>` in place of everything inside it, so one high in the page hides content the server already rendered.

- [#1675](https://github.com/ecopages/ecopages/pull/1675) [`9df0065`](https://github.com/ecopages/ecopages/commit/9df0065999a56cff3a43c351b780c19f6be38d36) Thanks [@andeeplus](https://github.com/andeeplus)! - A Component of another Integration keeps its server HTML in a React page when the modules that import it import each other. Depending on the order of the imports, the page could load such a module without the boundary around that Component.

    The same goes for `import * as ui from './components'` when that file re-exports components of several Integrations from one other file: all of them render, not only when the first one is of another Integration. It also holds for a namespace that a second file exports under another name.

- [#1684](https://github.com/ecopages/ecopages/pull/1684) [`91d4ab3`](https://github.com/ecopages/ecopages/commit/91d4ab317e32af041884d6f5974a39a99c654a44) Thanks [@andeeplus](https://github.com/andeeplus)! - After a client navigation, `data-eco-rerun` scripts that are modules or have `defer` run after the scripts in the body, as on a page load. A script that hydrates the new page could start before the body had left the data for it. Classic `data-eco-rerun` scripts still run before the body scripts.

    A visitor who leaves a React Page before its script has loaded, for a page without React, no longer causes the error "The React Page could not start" there.

- [#1577](https://github.com/ecopages/ecopages/pull/1577) [`e764aff`](https://github.com/ecopages/ecopages/commit/e764aff246f89b9424782f35d9b41f0894f3b259) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/core/integration/browser-graph`, for an Integration that hydrates. `removeServerOnlyCode` removes server-only imports, the server-only options of `eco.page()` and the code only they used from a module before you compile it for the browser, and returns a source map. `createForeignBoundaryPlugin` replaces the Components of other Integrations that a browser module imports with a component of yours that keeps their server HTML.

    React uses both. Its browser modules now have source maps that lead back to the source as you wrote it. The build error for a foreign Component whose module changed while the build ran names the Integration as `react`.

    **Breaking:** `HmrStrategy` no longer has `ownsDevTransformEntrypoint`, which core never called. Answer `ownsModule(sourcePath, variant)` of your `DevTransformBundleContributor` instead.

- [#1678](https://github.com/ecopages/ecopages/pull/1678) [`03811a8`](https://github.com/ecopages/ecopages/commit/03811a82b7a94023be9f76ff1fbef790623a5c7b) Thanks [@andeeplus](https://github.com/andeeplus)! - A Page can throw a `Response`, such as a redirect, while it renders. It answered with a 500 before. A static build that meets one says to set `cache: 'dynamic'`.

    A cached Page that starts to redirect or answer with a 4xx no longer keeps its old HTML: the next revalidation removes it.

    The React renderer no longer logs an error that fails the whole render, which core logs or answers.

- [#1674](https://github.com/ecopages/ecopages/pull/1674) [`523f7bf`](https://github.com/ecopages/ecopages/commit/523f7bf4f9f88ff86e632e83176c54eddd972a0c) Thanks [@andeeplus](https://github.com/andeeplus)! - Clicks made on a React island before its script has run are no longer lost. A small inline script records them, only on pages with a React island, and they run once the island hydrates, with or without a trigger. A component such a click starts also keeps the events its `on:interaction` names while its code loads. A click the browser already acted on, such as on a link, a submit button or a checkbox, is not run again.

    If your site sends a `Content-Security-Policy` without `'unsafe-inline'` on pages that have no nonce, such as static ones, add `'sha256-jH40mnuTsCiEAFj6Xk3Y2QZpxdGS5S6BMB1GxFck0gg='` to `script-src` to allow the script. Without it the browser reports the script and early clicks stay lost.

- [#1680](https://github.com/ecopages/ecopages/pull/1680) [`ade935e`](https://github.com/ecopages/ecopages/commit/ade935ea3382555463076f1fc669c0e15416346b) Thanks [@andeeplus](https://github.com/andeeplus)! - A quick click away from a React Page no longer leaves an empty page. When the visitor left before React had rendered for the first time, that render still ran later and cleared the page they had moved to. A Page now renders for the first time as it starts, in the same step.

    Two rarer causes of an empty page are gone too:

    - A React Page removed a stylesheet as it left, and the next page needed it. The router puts the stylesheet back.
    - `@ecopages/browser-router` could not finish a page that a React Page handed to it. It now loads the document, also where the click did nothing before, as when the browser refused another history entry.

    An island removed while it waits for data no longer keeps its listeners. Content of another Integration in a React Page starts a search for islands only when it contains one.

- [#1684](https://github.com/ecopages/ecopages/pull/1684) [`93e4181`](https://github.com/ecopages/ecopages/commit/93e4181d8d6c7dd6b30c4961ced89a49f56edaa3) Thanks [@andeeplus](https://github.com/andeeplus)! - The server says more when a component inside a `<Suspense>` boundary cannot do what it was written for:

    - A redirect or a 4xx `HttpError` thrown inside a boundary, also by a server component and on a Page with `stream: true`, still shows the fallback with the status `200`, and now gives a warning that says where to throw it. The other Integrations that stream give the same warning. React logged it as an error with a stack before, and a server component only gave a digest.
    - A boundary that React moves out of line fails the render in an island, a Layout and a partial too, with the error a Page already gives. Before, the fallback stayed on the page under a strict Content Security Policy, and the island did not hydrate.

    In `ecopages dev`, a React component inside a component of another Integration warns once, with its file and the prop, when a prop does not travel as JSON, such as a `Date` or a function. The browser gets what JSON makes of it: a date becomes a string, and a function is left out.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`feaafb6`](https://github.com/ecopages/ecopages/commit/feaafb6da48a6fdc8f769453b5cdbc0b4cd45d22) Thanks [@andeeplus](https://github.com/andeeplus)! - A server function whose async handler returns `null` or `undefined`, or only throws, passes the type check.

- [#1626](https://github.com/ecopages/ecopages/pull/1626) [`a75873f`](https://github.com/ecopages/ecopages/commit/a75873fb393fe9824fb3a0724a1632db1b173107) Thanks [@andeeplus](https://github.com/andeeplus)! - Links to a part of the same page, such as a "Skip to content" link, no longer load the page again. The reload could take the keyboard focus away from the element the link had just moved it to. Going back from such a link does not load the page either.

- [#1713](https://github.com/ecopages/ecopages/pull/1713) [`e223705`](https://github.com/ecopages/ecopages/commit/e2237055266ecf80cc2542c796373a0965bcdf01) Thanks [@andeeplus](https://github.com/andeeplus)! - Links between Solid Pages navigate in the browser without any setup. The Layouts both Pages declare stay: their signals, elements and context live on, and their props get the values of the next Page. `useRouter` from `@ecopages/solid/router` navigates from code and tells whether a navigation is running.

    To upgrade, remove `@ecopages/browser-router` and the script that starts it when every Page of your app is a Solid Page that hydrates. Then check your styles: an `<eco-solid-outlet>` with `display: contents` stands around the children of each Layout, so a child selector such as `.layout > main` no longer matches an element the Page renders.

    - A [lazy script](https://ecopages.app/docs/core/components#lazy-browser-scripts) of a Solid Component does not load after a navigation between Pages that share a Layout. Declare it without `lazy`.
    - Pass options as `solidPlugin({ router: { viewTransitions: false } })`.
    - `router: false` loads a full page for each link, and `router: { persistLayouts: false }` renders the Layouts anew.
    - With `hydratePages: false` there is no client router, and turning it on is an error.

    For authors of a client router, `requestHandoff` gives a document to `browser-router` when the runtime it names is not on the page, and `includeBodyScripts` of `commitNavigationPage` also takes a predicate.

- [#1580](https://github.com/ecopages/ecopages/pull/1580) [`8d51b62`](https://github.com/ecopages/ecopages/commit/8d51b626502116bcafcd12847ba2396f4f23284b) Thanks [@andeeplus](https://github.com/andeeplus)! - The Foreign Boundary rewrite writes plain export names in its imports where it wrote quoted ones, since Solid's compiler reprints quoted ones as invalid code. A production start leaves `@solidjs/compiler` out, as it does other build tools. In development, an edit to a module that a hydrated Page of another Integration shows only as static HTML now reloads the page. A custom HMR strategy that sends `update` events can say which Pages they reach with `updatesPage(filePath, pageFile)`; the default is every page. `findVersionedUrl` in `@ecopages/core/dev-client` gives the URL the document preloads a module at, so an Integration's development bootstrap can import the instance that other modules use. `readJsxImportSourcePragma` in `@ecopages/core/integration` reads the JSX runtime a module names.

- [#1608](https://github.com/ecopages/ecopages/pull/1608) [`4198b0a`](https://github.com/ecopages/ecopages/commit/4198b0aeb6d59374ea0628b4135de8bab312cf97) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a memory leak in Pages with `stream: true`: the server kept about 500 bytes for each request.

- [#1628](https://github.com/ecopages/ecopages/pull/1628) [`7e957dd`](https://github.com/ecopages/ecopages/commit/7e957dde86ab3e4cf4062956a017a7430d83636a) Thanks [@andeeplus](https://github.com/andeeplus)! - `useRouter()` works while the server renders a page, without `ClientOnly`: `isNavigating` is `false`, and `navigate` throws an error that says to call it in the browser. In the browser the hook still throws where no client router runs: with `router: false`, and in a React island.
- Updated dependencies [[`b7ecd82`](https://github.com/ecopages/ecopages/commit/b7ecd82cc1550248fd96f6487d798143b19944a9), [`a4966c4`](https://github.com/ecopages/ecopages/commit/a4966c46477fea7b97ca61fd728dab856dfb7c61), [`7fd8df9`](https://github.com/ecopages/ecopages/commit/7fd8df973c5a334f8e8f498043a72dd49abbcfee), [`cf5f7bb`](https://github.com/ecopages/ecopages/commit/cf5f7bb5b7b158f4ed2cc8bb8587a6f7da47225c), [`bc06f97`](https://github.com/ecopages/ecopages/commit/bc06f97e46dce90712ccbfb4ecc8b0a181dc74d7), [`f55afde`](https://github.com/ecopages/ecopages/commit/f55afde90a4b7235cf7f0c1db0247adfabe1d949), [`fac9563`](https://github.com/ecopages/ecopages/commit/fac9563dd66f8f1ddeedf9ba692daf420af71b3c), [`9d1d8f9`](https://github.com/ecopages/ecopages/commit/9d1d8f908d167b9d15e35266f40eae380c97cf28), [`d73a733`](https://github.com/ecopages/ecopages/commit/d73a733bee990fff1029dfeaa85a486ff8b56046), [`400eb34`](https://github.com/ecopages/ecopages/commit/400eb34f4f4ad9f59ae1d2d44a77a006b49184de), [`1c7af0f`](https://github.com/ecopages/ecopages/commit/1c7af0f957eda1fad6dd6ffad15514278f49e493), [`0a0bd18`](https://github.com/ecopages/ecopages/commit/0a0bd1810fa6dcec5af1c47eaf63f295beb98592), [`bf027b2`](https://github.com/ecopages/ecopages/commit/bf027b20d2f22cfbd8249cad2dd11b6a58d60acc), [`5173ac4`](https://github.com/ecopages/ecopages/commit/5173ac4c2e4a1e9bc2280db25d7a6996db38f7d9), [`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb), [`01a2bb6`](https://github.com/ecopages/ecopages/commit/01a2bb619226d1f35e424af567592c918467d729), [`90dab0e`](https://github.com/ecopages/ecopages/commit/90dab0e38ccd8e9fef5eb833376161453d60f6eb), [`bd5e290`](https://github.com/ecopages/ecopages/commit/bd5e29007198e087863b5ef83fa0dde4872879cf), [`e3665e8`](https://github.com/ecopages/ecopages/commit/e3665e8c54f47c0041145483e0072c2dfd9d03f9), [`271cb19`](https://github.com/ecopages/ecopages/commit/271cb1963539faf0fb39e42dcf8a3a7eeea02985), [`9df0065`](https://github.com/ecopages/ecopages/commit/9df0065999a56cff3a43c351b780c19f6be38d36), [`ef34709`](https://github.com/ecopages/ecopages/commit/ef3470944b28705ff205febe30456e5d4ce16257), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`cde62f5`](https://github.com/ecopages/ecopages/commit/cde62f559cc35b1709f6b3ad5666f9db17682b89), [`91d4ab3`](https://github.com/ecopages/ecopages/commit/91d4ab317e32af041884d6f5974a39a99c654a44), [`5154741`](https://github.com/ecopages/ecopages/commit/5154741877b187d642054cee0041f4e4822a6d90), [`02cabb3`](https://github.com/ecopages/ecopages/commit/02cabb34878c9e12ecd50403942d9866d0c0b2d2), [`5591a8e`](https://github.com/ecopages/ecopages/commit/5591a8e0d2993d13081f309c37b324652fd5aedb), [`e764aff`](https://github.com/ecopages/ecopages/commit/e764aff246f89b9424782f35d9b41f0894f3b259), [`91bae98`](https://github.com/ecopages/ecopages/commit/91bae984383028a47488f555295e885d5536013e), [`6981602`](https://github.com/ecopages/ecopages/commit/6981602fa40b18c7e19d43843b7e3bfd307d36ca), [`0dcaf82`](https://github.com/ecopages/ecopages/commit/0dcaf826a3efb6f32523a3f37b4f8fca98271d17), [`f6b61cd`](https://github.com/ecopages/ecopages/commit/f6b61cd057e1d7d0cd18a6a4b9c418bd368ef3fc), [`179280d`](https://github.com/ecopages/ecopages/commit/179280d8ad3bd69e48de2dfdfb16f61697b5bc09), [`b2e38a7`](https://github.com/ecopages/ecopages/commit/b2e38a7a7220f59b362337cc09c87b9bbc52b227), [`047fd7c`](https://github.com/ecopages/ecopages/commit/047fd7c826209bacba6d74fc0b071938906bea69), [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805), [`f6ecb96`](https://github.com/ecopages/ecopages/commit/f6ecb96c130068dbf4d6d58b954c97f1cbcd576b), [`3dcd9e1`](https://github.com/ecopages/ecopages/commit/3dcd9e13aec939a6c41ad556160c603886d490dc), [`bb739fb`](https://github.com/ecopages/ecopages/commit/bb739fb350dad7f85d0ef378222faa185a484b6a), [`94e71f9`](https://github.com/ecopages/ecopages/commit/94e71f97499ee25e59fa2f70ca79b7d722316ebd), [`489d085`](https://github.com/ecopages/ecopages/commit/489d085d3e987c0d6912f5d5c309223a396d665a), [`c2e3ea6`](https://github.com/ecopages/ecopages/commit/c2e3ea6f6d6fda5bead8d588af1eadfd85aa3562), [`2ba428d`](https://github.com/ecopages/ecopages/commit/2ba428d2279fc33382b5f968f1b19e8f0532c4d6), [`448c73b`](https://github.com/ecopages/ecopages/commit/448c73b6ce47f9aa428b360cd2823313b80c54ff), [`03811a8`](https://github.com/ecopages/ecopages/commit/03811a82b7a94023be9f76ff1fbef790623a5c7b), [`3fe7e0e`](https://github.com/ecopages/ecopages/commit/3fe7e0e2b5d0bcc31d096a94de4742944008ec57), [`e763c8a`](https://github.com/ecopages/ecopages/commit/e763c8acdbb8812b3de9122e8f95f948ba088077), [`68c67f4`](https://github.com/ecopages/ecopages/commit/68c67f46139d032691a61b1823fd6e16ce62dadf), [`99942db`](https://github.com/ecopages/ecopages/commit/99942db5cd64578bcfc069936f90e70fd40ff040), [`71807bc`](https://github.com/ecopages/ecopages/commit/71807bc00f8e1d2e17415ed7da3daadd622e61f5), [`e425ae7`](https://github.com/ecopages/ecopages/commit/e425ae7c23857c641b910ccfadd1db28b23207bf), [`1c22c14`](https://github.com/ecopages/ecopages/commit/1c22c143d75f97c3f0aeee2efd2928d51f446bf8), [`523f7bf`](https://github.com/ecopages/ecopages/commit/523f7bf4f9f88ff86e632e83176c54eddd972a0c), [`ade935e`](https://github.com/ecopages/ecopages/commit/ade935ea3382555463076f1fc669c0e15416346b), [`d4071ae`](https://github.com/ecopages/ecopages/commit/d4071ae7761c572dde4b1374a1451f9c960f7d08), [`e49c5a0`](https://github.com/ecopages/ecopages/commit/e49c5a084e4cb9a26841392c5792148f8dcb6236), [`93e4181`](https://github.com/ecopages/ecopages/commit/93e4181d8d6c7dd6b30c4961ced89a49f56edaa3), [`42ea6ce`](https://github.com/ecopages/ecopages/commit/42ea6cefc215407ac701bb8489b1e5ea70eab4ef), [`016aaa4`](https://github.com/ecopages/ecopages/commit/016aaa40c9249cc62600dc9971e4a9391549ff01), [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805), [`ec964ff`](https://github.com/ecopages/ecopages/commit/ec964ff3816c1af6a18de2d48d2ddd07a59cf6ec), [`a75873f`](https://github.com/ecopages/ecopages/commit/a75873fb393fe9824fb3a0724a1632db1b173107), [`e223705`](https://github.com/ecopages/ecopages/commit/e2237055266ecf80cc2542c796373a0965bcdf01), [`8d51b62`](https://github.com/ecopages/ecopages/commit/8d51b626502116bcafcd12847ba2396f4f23284b), [`ba1ea3e`](https://github.com/ecopages/ecopages/commit/ba1ea3e48625e7a3301b7c73477583093140ecfc), [`acf7f6f`](https://github.com/ecopages/ecopages/commit/acf7f6f7d957267d9e0c1395ffa42beec7be05b8), [`7584104`](https://github.com/ecopages/ecopages/commit/758410475642f563230f5555df006432c1099f4b), [`9007d90`](https://github.com/ecopages/ecopages/commit/9007d90d11af19c73c0ff555daaca54d075220ed), [`2dac476`](https://github.com/ecopages/ecopages/commit/2dac476e2fa31c0b900eb43f5385d5100fcf1cf8), [`81a7631`](https://github.com/ecopages/ecopages/commit/81a76314a5d7b6029fd5fcc66759f1dab4466eae), [`dffb625`](https://github.com/ecopages/ecopages/commit/dffb62566dcbb0bfe253a8f5d149ca441a91b7c7), [`d7dfecd`](https://github.com/ecopages/ecopages/commit/d7dfecd753524c9bbf30c9f7dcb9684e2069dc90), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67), [`02f388b`](https://github.com/ecopages/ecopages/commit/02f388b8f6ff0166fded32cbaa3e0c268d5621f0), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`f5fb152`](https://github.com/ecopages/ecopages/commit/f5fb1524523b6e07109bd95d13d4e0ff1d58d632)]:
    - @ecopages/core@0.18.0
    - @ecopages/mdx@0.18.0
    - @ecopages/file-system@0.18.0

## 0.17.1

### Patch Changes

- [#1608](https://github.com/ecopages/ecopages/pull/1608) [`4198b0a`](https://github.com/ecopages/ecopages/commit/4198b0aeb6d59374ea0628b4135de8bab312cf97) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a memory leak in Pages with `stream: true`: the server kept about 500 bytes for each request.
- Updated dependencies [[`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb)]:
    - @ecopages/core@0.17.1
    - @ecopages/mdx@0.17.1
    - @ecopages/file-system@0.17.1

## 0.17.0

### Minor Changes

- [#1579](https://github.com/ecopages/ecopages/pull/1579) [`7128cdf`](https://github.com/ecopages/ecopages/commit/7128cdf153ac7a50eb96f7fda18b268a3fb35357) Thanks [@andeeplus](https://github.com/andeeplus)! - A React Page hydrates when `reactPlugin` has `router: ecoRouter()` or `explicitGraph: true`. Ecopages now writes the page data script of every such Page itself. Before, with a router, `src/includes/html.tsx` had to render `<EcoPropsScript>`, and an app without it, such as one made from the `react`, `react-postcss` or `react-shadcn` template since 0.11.0, showed Pages where no control responded.

    To migrate, run this from the project root:

    ```bash
    npx @ecopages/codemod migrate-react-html-template
    ```

    It removes `EcoPropsScript`, as below. It does not edit `<body>`: move that by hand, as the second step shows.

    **Breaking:** `EcoPropsScript` and the `pageModuleUrl` prop of the HTML template are gone. The codemod removes the script, its import and the parameters nothing else reads from `src/includes/html.tsx`, and names each place it leaves to you:

    ```diff
    -import { EcoPropsScript } from '@ecopages/react-router';

    -	render: ({ children, metadata, headContent, pageProps, pageModuleUrl }) => (
    +	render: ({ children, metadata, headContent }) => (
     		<html>
     			<Head metadata={metadata}>
     				{headContent}
    -				<EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />
     			</Head>
    ```

    **Breaking:** a React Page that hydrates, and its layouts, can no longer render `<body>` or `<html>`. Either froze the browser tab as soon as a visitor typed in a text field, and is now an error that names the page and its layouts. Every app made from one of the three templates needs this change by hand. Render `<body>` in `src/includes/html.tsx`:

    ```diff
     		<html lang={language}>
     			<Head metadata={metadata}>{headContent}</Head>
    -			{children}
    +			<body>{children}</body>
     		</html>
    ```

    Return a fragment from each layout of those pages, such as `src/layouts/base-layout/base-layout.tsx`:

    ```diff
    -		<body>
    +		<>
     			<header className="site-header">...</header>
     			<main>{children}</main>
    -		</body>
    +		</>
    ```

    - Move the class and other attributes of the layout's `<body>` to the new `<body>`, or to an element inside the layout when layouts differ.
    - Take `<html>` and `<body>` out of HTML you insert with `dangerouslySetInnerHTML`, such as a full document from a CMS. It fails like a layout does, although the browser ignores the tags there. Insert only what is inside `<body>`. Tags in escaped text, such as a code sample, are fine.
    - Open every page with `cache: 'dynamic'` and every view you render with `ctx.render` in `ecopages dev`. `ecopages build` does not render those, so it passes, and they fail on request.

    An HTML template with no `<head>` is also an error around a React Page that hydrates.

    **Breaking:** the `documentShellProps` hook of a custom Integration no longer takes `documentProps`. It returns only `pageProps`.

- [#1573](https://github.com/ecopages/ecopages/pull/1573) [`3217630`](https://github.com/ecopages/ecopages/commit/3217630c5464b955690bb1cd11a8b07735d0f183) Thanks [@andeeplus](https://github.com/andeeplus)! - `request.signal` aborts when the client closes the connection before the response was sent in full, on Node and Bun. Route handlers, endpoint files, middleware and the `props` hook of a Dynamic Page can pass it to `fetch` or a query, so the work stops with the visitor. An error the abort caused is not logged and does not reach `app.onError`.

    The render stops waiting too, also before its first bytes and for a Dynamic Page that does not stream. `ctx.render()` and `ctx.renderPartial()` can then reject once the client has left, so put work that must happen either way before them. Pass `request.signal` to your queries to stop them as well. A render whose result is cached always finishes.

    A response body that fails with a code such as `ECONNRESET` while the client is still connected is now logged.

    An Integration that waits by its own rules reads the new `RenderDelivery.clientSignal`, which aborts only when the client leaves.

### Patch Changes

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`39dbeff`](https://github.com/ecopages/ecopages/commit/39dbeff2f4744d98f57cf7f483456b1219f59b40) Thanks [@andeeplus](https://github.com/andeeplus)! - Put the CSP nonce of a request on every tag core writes: scripts with a `src`, module preloads, stylesheet links and `<style>`, not only inline scripts. A policy with `'strict-dynamic'`, with a nonce alone, or with a nonce in `style-src` no longer blocks them.

    A link followed with `browser-router` or `react-router` between two pages with a nonce now runs the scripts and styles of the next page. When only one of the two pages has a nonce on its tags, or the open one only reports violations and the next enforces its policy, the router loads the whole document. For that, a document whose nonce belongs to a `Content-Security-Policy-Report-Only` header alone carries a `Server-Timing` entry, `eco-csp-report-only`.

    A link that redirects to another site always loads as a document. When that site allowed cross-origin requests, the routers showed its page inside the open one and ran its scripts there.

    The nonce of a `<style>` or `<link>` in the body no longer becomes readable from its attribute after a navigation with `browser-router`.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`807581b`](https://github.com/ecopages/ecopages/commit/807581b8609082d4f04f95c23e3b1f1f2a5f225b) Thanks [@andeeplus](https://github.com/andeeplus)! - `dynamic()` without `ssr: true` no longer renders its component on the server in an app that also uses Radiant, whose server DOM defines `window`. App tests that run in Node with a simulated DOM, such as jsdom or happy-dom, get the server version too, so `dynamic()` renders nothing there without `ssr: true`: run such a test in a real browser, for example with Vitest browser mode, or mock `@ecopages/react/utils/dynamic` with a `dynamic` that returns `React.lazy()`.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`163b0ee`](https://github.com/ecopages/ecopages/commit/163b0ee87073a55babe484db4ef873a2644ba5cd) Thanks [@andeeplus](https://github.com/andeeplus)! - Stop a collection entry that fails to load in the browser from being requested again without end. The entry of `createLazyCollectionComponents()` now keeps its error until the next client navigation, so the router falls back to one full navigation, or your own error boundary shows the error. Resetting that boundary does not load the entry again: a retry button should call `location.reload()`.

- [#1586](https://github.com/ecopages/ecopages/pull/1586) [`8797193`](https://github.com/ecopages/ecopages/commit/8797193663e5db220108d63ef57ca71e50baf9e3) Thanks [@andeeplus](https://github.com/andeeplus)! - Leave the code for hot updates out of the production scripts of React Pages and islands, so they are smaller. In development, an island's component module now loads once, where it could load twice when another module imported it too, with its module state held twice. An edit saved while no island of the module is on the page could be missed; it now shows in the next island, and in a React Page that imports the module.

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`72acfe9`](https://github.com/ecopages/ecopages/commit/72acfe9511b0909d0ca9b79bce6b388ee7c5df67) Thanks [@andeeplus](https://github.com/andeeplus)! - Hydrate the React islands of a React Page. An island inside a component of another integration, such as a Kita component that a React Page renders, shipped no script, so its buttons did nothing, with and without a router.

    In development, a React Page now reloads when a component of another integration on it imports the edited module, such as a constant both print. That component kept its old HTML before. An edit to an island whose module exports only components applies in place and keeps the state of the island.

    A handler of hot updates, registered with `registerHmrHandler`, can now answer `'partial'` when it updated its part of the page and another part can show the module too. The rest of the page is then updated as well.

- [#1574](https://github.com/ecopages/ecopages/pull/1574) [`9314bb3`](https://github.com/ecopages/ecopages/commit/9314bb39824863bb11e44da25fa3b8caf24116e1) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a Page whose Integration has a `buildIslandClientAssets` hook, such as a React Page, now also loads the islands of other Integrations that have the hook. Before, core called only the hook of the Page's Integration, so an island of a custom Integration on a React Page was never hydrated.

    **Breaking:** a `buildIslandClientAssets` hook now returns only `{ processedAssets }`. Core resolves the lazy triggers from the assets of every hook, so the `applyPendingLazyTriggers` option of a renderer hook factory is gone. In a custom Integration, remove `lazyTriggers` from the returned object and the call that made it.

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`bbe8181`](https://github.com/ecopages/ecopages/commit/bbe8181ee894d004f0d0f811e5bf3e7b5ab804bf) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep what the visitor filled in when a React Page fails in the browser, such as when a lazy chunk is gone after a new deployment. The server HTML that then replaces the page had empty fields. This covers inputs, checkboxes, selects, files and text areas, in a form or not, and not a `contenteditable` element. When the page added or removed fields or forms with the same name, those fields stay empty, since their old place is not certain.

- [#1582](https://github.com/ecopages/ecopages/pull/1582) [`c754fec`](https://github.com/ecopages/ecopages/commit/c754fec07d80e7320b35e73e379ab7a9b1a99421) Thanks [@andeeplus](https://github.com/andeeplus)! - Show a change saved while a page is loading or reconnecting to the dev server. The page learned of a change only over an open connection, so such a save stayed invisible until the next one or a manual reload. A page that missed a change now reloads when it connects. Saving a file twice in quick succession also keeps the state of the page: the second save could make the browser reload in place of applying the first.

- [#1598](https://github.com/ecopages/ecopages/pull/1598) [`faffd35`](https://github.com/ecopages/ecopages/commit/faffd35acb4a24609ebc04ebfdcdf624cfab245f) Thanks [@andeeplus](https://github.com/andeeplus)! - Preload the module of a React island only on a page that shows the island. A page that declares an island and does not render it, such as one behind a condition, made the browser download the island's JavaScript for nothing. A page with `stream: true` still preloads every island it declares while its content is on the way, since a late part can show any of them.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - The error for a `<Suspense>` boundary that React moves out of line now also names an image inside a `<ViewTransition>`, which causes it from React 19.3: give the image `loading="lazy"`. A boundary that renders a `<link rel="stylesheet" precedence>` fails the render in React 19.2 only: update to 19.3, or declare the stylesheet as a Dependency.

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`26878dc`](https://github.com/ecopages/ecopages/commit/26878dc1bfb61c05f97153fb0ee520dba4266822) Thanks [@andeeplus](https://github.com/andeeplus)! - Make the ids of React's `useId` unique in the document. Every island started from the same ids, so two islands with a label and a field pointed at each other's elements. An island kept with `data-eco-persist` shares no id with the islands of the next page either, also when only the query of the URL differs. A static page has the same ids on every build.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - Update dependencies, with security fixes in `ws` (`@ecopages/core`) and `sharp` (`@ecopages/image-processor`).
- Updated dependencies [[`cccf6bd`](https://github.com/ecopages/ecopages/commit/cccf6bdf6b92b008c275faae35314f950114cc92), [`242bbcb`](https://github.com/ecopages/ecopages/commit/242bbcb9bb896d353c101141dcbdfebd708f0759), [`39dbeff`](https://github.com/ecopages/ecopages/commit/39dbeff2f4744d98f57cf7f483456b1219f59b40), [`b8f2f39`](https://github.com/ecopages/ecopages/commit/b8f2f39424c1a9c002626b4a4e377f02f79ef08c), [`53e597f`](https://github.com/ecopages/ecopages/commit/53e597f5fddb48f76ce4a24c82840e389f8753aa), [`72acfe9`](https://github.com/ecopages/ecopages/commit/72acfe9511b0909d0ca9b79bce6b388ee7c5df67), [`9314bb3`](https://github.com/ecopages/ecopages/commit/9314bb39824863bb11e44da25fa3b8caf24116e1), [`3bdaa69`](https://github.com/ecopages/ecopages/commit/3bdaa6903e916dafa6b61b286295eb5a0876f397), [`cb6fd5c`](https://github.com/ecopages/ecopages/commit/cb6fd5c7f31fabdbd04aa0e4be61164e0651ee0f), [`c754fec`](https://github.com/ecopages/ecopages/commit/c754fec07d80e7320b35e73e379ab7a9b1a99421), [`6fe9b5c`](https://github.com/ecopages/ecopages/commit/6fe9b5c0bd348f80a86833e7177dfa7d1703cb1a), [`483683c`](https://github.com/ecopages/ecopages/commit/483683c378f7c74c210f4b5b6f8f71c95d7b5916), [`c4a7e19`](https://github.com/ecopages/ecopages/commit/c4a7e19399289b02b35c03f89207a94c0d284826), [`faffd35`](https://github.com/ecopages/ecopages/commit/faffd35acb4a24609ebc04ebfdcdf624cfab245f), [`753a950`](https://github.com/ecopages/ecopages/commit/753a950e14effc64358734a97c954ba3e07b0891), [`7128cdf`](https://github.com/ecopages/ecopages/commit/7128cdf153ac7a50eb96f7fda18b268a3fb35357), [`f159089`](https://github.com/ecopages/ecopages/commit/f159089bed147bb5d4b1ecadd7b3b40c0acf26aa), [`57068a0`](https://github.com/ecopages/ecopages/commit/57068a0ec1e35d344c7c573e0d951e858b12a321), [`4c8df5a`](https://github.com/ecopages/ecopages/commit/4c8df5a20d40b74037d4bfcdef9868a26c9f7d9f), [`1d1e504`](https://github.com/ecopages/ecopages/commit/1d1e504f005a9e995dfd0bb1173a3ab15309f451), [`3217630`](https://github.com/ecopages/ecopages/commit/3217630c5464b955690bb1cd11a8b07735d0f183), [`18e2084`](https://github.com/ecopages/ecopages/commit/18e208488861368225cbc53a91056b2a4d33b937), [`f9eabdd`](https://github.com/ecopages/ecopages/commit/f9eabdd3e1bd964d224309f1a515cfcb060a4c4f), [`26878dc`](https://github.com/ecopages/ecopages/commit/26878dc1bfb61c05f97153fb0ee520dba4266822), [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781), [`11c0bc8`](https://github.com/ecopages/ecopages/commit/11c0bc82567eb1748dacde708f1b86fe363157c6)]:
    - @ecopages/core@0.17.0
    - @ecopages/file-system@0.17.0
    - @ecopages/mdx@0.17.0

## 0.16.2

### Patch Changes

- Updated dependencies [[`434db87`](https://github.com/ecopages/ecopages/commit/434db87be64dc6e3e762ea79898457667dbb7b1d)]:
    - @ecopages/core@0.16.2
    - @ecopages/mdx@0.16.2
    - @ecopages/file-system@0.16.2

## 0.16.1

### Patch Changes

- [#1561](https://github.com/ecopages/ecopages/pull/1561) [`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6) Thanks [@andeeplus](https://github.com/andeeplus)! - Update `@ecopages/logger` to 0.3.0 and `@ecopages/scripts-injector` to 0.1.6. `npm install` no longer warns about a TypeScript 5 peer dependency or installs a second TypeScript.

    - Logged errors show their cause and properties.
    - Output that goes to a file or a pipe has no color. Set `FORCE_COLOR` to keep it, or `NO_COLOR` to turn color off everywhere.
    - A click, key press or touch on a component whose lazy script is still loading runs once the script is ready, with the modifier keys it was made with. This also works for labels in Firefox and for touch in Safari.

- Updated dependencies [[`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6)]:
    - @ecopages/core@0.16.1
    - @ecopages/mdx@0.16.1
    - @ecopages/file-system@0.16.1

## 0.16.0

### Minor Changes

- [#1546](https://github.com/ecopages/ecopages/pull/1546) [`dd019ee`](https://github.com/ecopages/ecopages/commit/dd019ee35595a63c8c4680e0655d048174163f0a) Thanks [@andeeplus](https://github.com/andeeplus)! - Stream React Pages. With `cache: 'dynamic'` and `stream: true`, a Page sends each `<Suspense>` fallback first and its content when it is ready, then hydrates. Ecopages does not send the data of a slow component to the browser, so a Page that hydrates must be able to load it there too. A streamed Page has the 10-second limit of Ecopages instead of `renderTimeoutMs`. A streamed Page that hydrates needs React Layouts.

    Finished React HTML changes in two ways:

    - A Page and its React Layouts now render as one tree when they contain Components of another Integration too, so a Layout's context reaches the Page. The `useId` values of these Pages change.
    - The script React adds for a form whose `action` is a function carries the nonce of the request.

- [#1522](https://github.com/ecopages/ecopages/pull/1522) [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove API nothing used:

    - `assertIsViewReference` from `@ecopages/core/view-reference`; use `isViewReference`.
    - `assertContentEntryOwnerLane` from `@ecopages/content-processor/ownership`; `invokeContentEntry` applies the same check.
    - `normalizePageLayoutComponents` from `@ecopages/react/layout-compose`.
    - The `ECOPAGES_ROLLDOWN_BUILD_METRICS` variable, which logged nothing; set `ECOPAGES_REQUEST_PIPELINE_METRICS` for request measurements.

- [#1523](https://github.com/ecopages/ecopages/pull/1523) [`dd07d46`](https://github.com/ecopages/ecopages/commit/dd07d4679f122b759f830f516717defbac40d8ea) Thanks [@andeeplus](https://github.com/andeeplus)! - Ecopages writes one types entry, `.eco/types.d.ts`, from `eco.config.ts`. It types CSS, MDX, image, content and env imports, and it works on TypeScript 7, which no longer loads generated `@types` packages.

    To update an app:

    1. Add `"include": [".eco/types.d.ts", "**/*"]` to `tsconfig.json`, and remove `.eco` from `exclude`.
    2. Delete `modules.d.ts`. Move declarations of your own to another file, such as `src/env.d.ts`.
    3. Delete `node_modules/@types/ecopages-content-processor` and `node_modules/@types/ecopages-image-processor`.
    4. Run `ecopages types` before `tsc`.

    Other changes:

    - A content `entryType` outside `src/` now types its entries, which were `any`. One inside `src/` no longer needs the `@/` alias.
    - An MDX import has the component type of the Integration that owns its extension, `.md` included. `@ecopages/mdx/declarations` and `@ecopages/react/declarations` are removed.
    - `ImageSpecifications` and the other image types are no longer global. Import them from `@ecopages/image-processor`.
    - A Processor or an Integration declares types by returning them from `appTypes()`. `writeGeneratedTypesPackage` and `serializeStylesheetModuleDeclarations` are removed from `@ecopages/core/processor`; core types the stylesheet extensions a Processor's capabilities declare.

### Patch Changes

- [#1553](https://github.com/ecopages/ecopages/pull/1553) [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, saving a React MDX Page updates the page in place. Before, the first save after its assets were processed could reload it.

- [#1549](https://github.com/ecopages/ecopages/pull/1549) [`78736a0`](https://github.com/ecopages/ecopages/commit/78736a0263de739f0a572070459f50bc20c627b8) Thanks [@andeeplus](https://github.com/andeeplus)! - A React Page whose module loads after the visitor has moved to another page no longer replaces that page, nor reloads it in `ecopages dev` when the dev server refuses the module. Leaving a page before its React Page or islands hydrate no longer logs a hydration error for each of them.
- Updated dependencies [[`69a6d14`](https://github.com/ecopages/ecopages/commit/69a6d1440ebddc137f504a8ddef28e83b8b76b94), [`dd019ee`](https://github.com/ecopages/ecopages/commit/dd019ee35595a63c8c4680e0655d048174163f0a), [`5d57318`](https://github.com/ecopages/ecopages/commit/5d57318fc02d2189da9282b2e54ff2836ee4c933), [`ecffedd`](https://github.com/ecopages/ecopages/commit/ecffedd2873b555e6e1a50454bed2c1d282a93aa), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900), [`aa33dd2`](https://github.com/ecopages/ecopages/commit/aa33dd2f70770e5d553672fe4078aeef3d38da70), [`0db8e5c`](https://github.com/ecopages/ecopages/commit/0db8e5c5c1e14a6add463f51b1f1626d3e0cc07e), [`dd07d46`](https://github.com/ecopages/ecopages/commit/dd07d4679f122b759f830f516717defbac40d8ea)]:
    - @ecopages/core@0.16.0
    - @ecopages/mdx@0.16.0
    - @ecopages/file-system@0.16.0

## 0.15.1

### Patch Changes

- Updated dependencies [[`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1)]:
    - @ecopages/core@0.15.1
    - @ecopages/file-system@0.15.1
    - @ecopages/mdx@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.15.0
    - @ecopages/mdx@0.15.0
    - @ecopages/file-system@0.15.0

## 0.14.1

### Patch Changes

- Updated dependencies [[`e84cde4`](https://github.com/ecopages/ecopages/commit/e84cde43d269c3cdd57185e29591ef83098377ee)]:
    - @ecopages/core@0.14.1
    - @ecopages/mdx@0.14.1
    - @ecopages/file-system@0.14.1

## 0.14.0

### Patch Changes

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - Builds no longer print `Invalid input options` for `experimental.nativeMagicString`. Rolldown 1.4 removed the option and made native MagicString the default, so Ecopages no longer sets it and now requires `rolldown` 1.5.
- Updated dependencies [[`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01)]:
    - @ecopages/core@0.14.0
    - @ecopages/mdx@0.14.0
    - @ecopages/file-system@0.14.0

## 0.13.1

### Patch Changes

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768) Thanks [@andeeplus](https://github.com/andeeplus)! - `build.pageFormat`, added in 0.13.0, is removed: every Page is written as `<page>/index.html` and addressed as `/<page>/`. A config that still sets it fails with an error naming it. `toPagePath()` no longer reads a build define or process state, so it also works in a browser test that has none. Everything 0.13.0 added for the option goes with it:

    - the `PageFormat` type, exported from `@ecopages/core`;
    - `formatPagePath()`, exported from `@ecopages/core/integration`; use `toPagePath()`;
    - `build` on the public `EcoPagesAppConfig`, which held only `pageFormat`;
    - the `pageFormat` option of `remarkBasePathLinks()` and `contentLinkUrl()` from `@ecopages/mdx/core/base-path-links`, and of the MDX loader plugin options of `@ecopages/mdx`, `@ecopages/react` and `@ecopages/ecopages-jsx` (`createMdxLoaderPlugin()`); a Page link is always spelled with a trailing slash.

- Updated dependencies [[`5ab7364`](https://github.com/ecopages/ecopages/commit/5ab7364a50191b42ca372ced7c9a1eb278d46d33), [`c9235a8`](https://github.com/ecopages/ecopages/commit/c9235a84c10b2cfbac0d808f14bdcc9ed6fd5cba), [`34d5468`](https://github.com/ecopages/ecopages/commit/34d54689b5e2e62c566a42b67d0652403c42fc71), [`1bb5481`](https://github.com/ecopages/ecopages/commit/1bb548155c3accf68de9591f76f958f96b7bdfd9), [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768)]:
    - @ecopages/core@0.13.1
    - @ecopages/mdx@0.13.1
    - @ecopages/file-system@0.13.1

## 0.13.0

### Minor Changes

- [#1468](https://github.com/ecopages/ecopages/pull/1468) [`2a2b756`](https://github.com/ecopages/ecopages/commit/2a2b75699d0cd6492d0a479cd0dca7082481f49d) Thanks [@andeeplus](https://github.com/andeeplus)! - Spell root-relative Page links in MDX content in the app's `build.pageFormat`, as well as under its `basePath`. A Markdown link, link definition or literal JSX `<a href>` whose last path segment has no file extension, such as `[Routing](/docs/core/routing#paths)`, is written `/docs/core/routing/#paths` by default and `/docs/core/routing#paths` with `pageFormat: 'file'`, so it links the URL the build writes instead of one the server redirects. Images, links with a file extension (`/llms.txt`), absolute URLs, relative paths, fragments, JSX expressions and Component props are written as before. docs-kit Markdown twins and the Markdown its search index reads follow the same rule. `remarkBasePathLinks` from `@ecopages/mdx/core/base-path-links` applies the rule and takes an optional `pageFormat` beside `basePath`, `'directory'` when omitted; `contentLinkUrl()` there gives the URL it writes.

### Patch Changes

- Updated dependencies [[`4924107`](https://github.com/ecopages/ecopages/commit/4924107282d34ddb3c292762bc6834470898eb35), [`8583087`](https://github.com/ecopages/ecopages/commit/85830879363ecf0bcf313be75ee484de1dddc231), [`27a441b`](https://github.com/ecopages/ecopages/commit/27a441bb459062d76509674c24c39b24717f0884), [`2a2b756`](https://github.com/ecopages/ecopages/commit/2a2b75699d0cd6492d0a479cd0dca7082481f49d)]:
    - @ecopages/core@0.13.0
    - @ecopages/mdx@0.13.0
    - @ecopages/file-system@0.13.0

## 0.12.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.12.3
    - @ecopages/file-system@0.12.3
    - @ecopages/mdx@0.12.3

## 0.12.2

### Patch Changes

- Updated dependencies [[`ac3628f`](https://github.com/ecopages/ecopages/commit/ac3628f4166a53d75e465a86d00851b9a52821bb)]:
    - @ecopages/core@0.12.2
    - @ecopages/mdx@0.12.2
    - @ecopages/file-system@0.12.2

## 0.12.1

### Patch Changes

- [#1456](https://github.com/ecopages/ecopages/pull/1456) [`bd6b413`](https://github.com/ecopages/ecopages/commit/bd6b413987c54d1e62f9d076758c27dc4e776db5) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix root-relative links in MDX content ignoring `basePath`. A Markdown link or image such as `[llms.txt](/llms.txt)`, and the literal `href` of an `<a>` or `src` of an `<img>`, now gets the prefix when the page compiles, under every Integration that compiles MDX; a URL that already starts with the prefix, an absolute URL, a relative path and a fragment stay as written. A Docs kit Markdown twin links the same way as its page.
- Updated dependencies [[`e5c095a`](https://github.com/ecopages/ecopages/commit/e5c095a7bf49526806c256b7892ada92e20ba6df), [`7223b97`](https://github.com/ecopages/ecopages/commit/7223b979351b3138e116171b7922e51ed1cf696e), [`bd6b413`](https://github.com/ecopages/ecopages/commit/bd6b413987c54d1e62f9d076758c27dc4e776db5)]:
    - @ecopages/core@0.12.1
    - @ecopages/mdx@0.12.1
    - @ecopages/file-system@0.12.1

## 0.12.0

### Patch Changes

- Updated dependencies [[`7e99314`](https://github.com/ecopages/ecopages/commit/7e99314726ceef0f5f8441b88f9013e6cae670a4), [`e530bb8`](https://github.com/ecopages/ecopages/commit/e530bb87e2b9c0e341c71c0b34451b14971ee80e), [`9151f61`](https://github.com/ecopages/ecopages/commit/9151f61da8acefd709055da0d3588f0d310ef33c), [`ad54287`](https://github.com/ecopages/ecopages/commit/ad5428735f5629744252922762c2cedcd501e981), [`42a958c`](https://github.com/ecopages/ecopages/commit/42a958c4bcf3612d1b4e71a745ec12cabee48624), [`80a3792`](https://github.com/ecopages/ecopages/commit/80a37921691f70cfee4f1600b66e662f47d3c5be), [`801a6ee`](https://github.com/ecopages/ecopages/commit/801a6eeec61c2030cfc61467b9c6ed06b023bf81), [`1389029`](https://github.com/ecopages/ecopages/commit/13890292fe364bb2f3529fdaa5fa3752ffa9d40f), [`7069844`](https://github.com/ecopages/ecopages/commit/7069844ece2696cc851d6bc72724251e11154ab9), [`7589e6b`](https://github.com/ecopages/ecopages/commit/7589e6b3ca746bc35cb41935f2245f2b3a84f491), [`4ec0ffd`](https://github.com/ecopages/ecopages/commit/4ec0ffd1e3c75e87cd117cba9bb786f3aebfa841), [`bedd43e`](https://github.com/ecopages/ecopages/commit/bedd43eb5efcd54a26abf6c138a6f0f296286e63), [`4b329c6`](https://github.com/ecopages/ecopages/commit/4b329c664f19ba724d73f50bb45b69cbf851413a), [`4735982`](https://github.com/ecopages/ecopages/commit/4735982a288c241712431b6138ccbcb2710df423), [`de9dc07`](https://github.com/ecopages/ecopages/commit/de9dc07360ca9503184c69515477ed049d4efb07), [`c66b786`](https://github.com/ecopages/ecopages/commit/c66b7861634ddbc581491afddf61c0df9a8c7730), [`1e4fae0`](https://github.com/ecopages/ecopages/commit/1e4fae0280cb5a991276226d4264ebeb1126afbf)]:
    - @ecopages/core@0.12.0
    - @ecopages/mdx@0.12.0
    - @ecopages/file-system@0.12.0

## 0.11.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.11.3
    - @ecopages/file-system@0.11.3
    - @ecopages/mdx@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies [[`7259574`](https://github.com/ecopages/ecopages/commit/72595744afe1cb5e4b0192278444d52185cdbddd)]:
    - @ecopages/core@0.11.2
    - @ecopages/mdx@0.11.2
    - @ecopages/file-system@0.11.2

## 0.11.1

### Patch Changes

- [#1398](https://github.com/ecopages/ecopages/pull/1398) [`c63bdc0`](https://github.com/ecopages/ecopages/commit/c63bdc0d619cba7d8aeeb5967c0b0eff97b6c6b1) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a React vendor bundle now reads inlined `fs.readFileSync` files through the dev server's access policy, as a project module does. A linked workspace package that inlines a denied file, such as `.env`, fails the vendor build, naming the module and the file, instead of serving its contents to the browser. `getVendorBundlePlugins` receives the dev server's `DevTransformFileAccess`.
- Updated dependencies [[`48bbc3f`](https://github.com/ecopages/ecopages/commit/48bbc3fad96e9d47d0986befe1e83e6ee7a5b405), [`c63bdc0`](https://github.com/ecopages/ecopages/commit/c63bdc0d619cba7d8aeeb5967c0b0eff97b6c6b1)]:
    - @ecopages/core@0.11.1
    - @ecopages/mdx@0.11.1
    - @ecopages/file-system@0.11.1

## 0.11.0

### Minor Changes

- [#1342](https://github.com/ecopages/ecopages/pull/1342) [`83e3c60`](https://github.com/ecopages/ecopages/commit/83e3c608dd23a2ee995e7c7f6f014004dfbddaa3) Thanks [@andeeplus](https://github.com/andeeplus)! - The production build runs one app-wide browser build and emits shared `vendor-ecopages-*` chunks for Ecopages packages. Remove per-script `minify`, `treeshaking`, `define` or `excludeAppBuildPlugins` options that differ from the app defaults. The build also fails if it reaches two installed copies of an Ecopages package, or if two Integrations declare one package script from two installed folders, and reports both package roots so you can align their versions.

    The production build gives each Ecopages package a dedicated `vendor-ecopages-*` chunk, so its Browser Runtime module state survives a script rerun after navigation. That guarantee is for Ecopages packages: another installed package can share a chunk and keep state there, but only where the bundler happens to place it. A third-party Integration that needs a script to run again after navigation calls `registerRerunScript(id, callback)` instead of relying on module state surviving a rerun.

    `IHmrManager.tryHandleAssetRequest` is removed. Development vendor requests go through `tryHandleDevClientRequest`.

    After a deploy, the first link an open tab follows into the new build loads the full page. Custom navigation runtimes can compare documents with `isSameBrowserBuild` from `@ecopages/core/client`.

    The HMR client and the Dev Toolbar load from `/assets/vendors/` and share core's Browser Runtimes. Update CSP and proxy rules that named either fixed script URL. The Dev Toolbar declares core as a peer dependency, and the dev vendor graph reports conflicting Ecopages package roots as build errors.

    `getEcoNavigationRuntime()` from `@ecopages/core/client` now takes no arguments and returns the shared navigation coordinator for the document. Use `registerRerunScript(id, callback)` from the same subpath to register a callback for a matching `data-eco-rerun` script. It returns an unregister function. These APIs replace `window.__ECO_PAGES__.navigation` and `window.__ECO_PAGES__.rerunScripts`.

    Use `isHmrConnected()` from `@ecopages/core/client` to check the HMR connection. Integrations and custom navigation runtimes can publish the active Page module for HMR with `setActivePageModule(url)` and clear it with `setActivePageModule(undefined)`.

    Call `createRouter()` from `@ecopages/browser-router/client` to get the document's active router. This replaces `window.__ecopages_browser_router__`.

    React hydration and React Router share Page state through Browser Runtime modules. `window.__ECO_PAGES__` is removed. Read serialized Page data from `#__ECO_PAGE_DATA__` and wait for React Page hydration with `body[data-eco-hydrated]`. The Dev Toolbar reads Island Host hydration from the DOM.

    Custom toolbars subscribe to build errors with `subscribeToBuildErrors(listener)` from `@ecopages/core/client` and call `claim()` to take the messages. The `ecopages:build-error` window events, `BUILD_ERROR_EVENT`, `BUILD_ERROR_CLEAR_EVENT`, `BUILD_ERROR_REQUEST_EVENT` and `BuildErrorDetail` are removed. The Dev Toolbar no longer sets `window.__ECO_DEV_NAV_TELEMETRY__`, so read the JSON in `#__ECO_DEV_NAV_TELEMETRY__`, and it drops the `window.__ECO_DEV_TOOLBAR_APPS__` registry along with the `DevToolbarApp` and `DevToolbarPanelContext` types: use your own `devToolbar.package`.

    In `ecopages dev`, a request that crosses a rebuild of the vendor graph is refused and never made again: the server does not render or resolve a second time to reach a consistent answer, so a middleware or an Endpoint handler runs once. A document that holds the files of an earlier vendor graph is refused every file of the new one with `409` until it reloads, so a Browser Runtime that moved into another chunk never loads twice, and a document made while the graph moved is an uncached error document that reloads itself. Dev module, vendor entry and vendor chunk URLs carry a `g` query naming the graph version, and a request is refused for the version it asked for even when it waited across a commit. A small classic script the dev server adds to each document (`/assets/__eco_dev__/@recover.js`) reloads a document whose module scripts were refused because the server holds another graph version, or a module version the document can no longer load, and the HMR client and the React Page import ask it for the same reload, at most three times in 30 seconds for all of them and only where `sessionStorage` can count them; update the Content Security Policy only if it blocks same-origin classic scripts. The `?v=` of a dev module URL is the change generation of the module's import closure, so data a plugin inlined, such as a collection's entries, gives every importer a new URL and the modules of an import cycle share one; the server refuses a request for any other `v` of a module with `409`. A custom `ClientBridgeEvent` `update` carries the `moduleUrl` the server issues. A dynamic `import()` whose URL a module builds at run time names the graph version of the module that imports it, so it is refused and recovers like any other URL; an inline script of the document is not stamped.

    `EcoReloadRequest`, the argument of `reloadCurrentPage()` on the navigation runtime from `@ecopages/core/client`, no longer has `moduleUrl`, and `@ecopages/react-router` no longer takes a module URL override when it navigates: a navigation always imports the Page at the URL its fetched document names. A custom navigation runtime that read `moduleUrl` should read the document instead.

    The `BrowserForeignChildHost` type is removed from `@ecopages/core`: nothing reads a browser host any more.

    In `ecopages dev`, a failed build of the HMR client no longer turns HMR off, which sent each script to its own bundle with its own copy of core: the failure is a build error. The dev server still starts, logs the cause, and answers each HTML response with an uncached error document that names it. The next change or install, and the next request once the retry cooldown has passed, builds the client again, so fixing the cause recovers with no restart.

    `window.__ECO_HMR_CONNECTED__` is removed, which the Navigation panel of the Dev Toolbar and tests read: call `isHmrConnected()` from `@ecopages/core/client`.

    In production, a link into an HTML document with no build identity, such as a response written with `ctx.html(...)` or a file in `public/*.html`, loads as a full page, since the router cannot tell it belongs to the build it holds.

    `@ecopages/react` has a new public subpath, `@ecopages/react/page-runtime`, that exports `cleanupPageRoot`, `getPageState` and `setPageState`. It is a contract between Integrations, there so `@ecopages/react-router` reads and writes the Page state React hydration holds through the one module instance of the production `vendor-ecopages-*` chunk; an application does not import it, and it can change in any minor release before 1.0.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`ef06237`](https://github.com/ecopages/ecopages/commit/ef06237b8b69a1c2b3ec2d4a86e47a03ead4e36f) Thanks [@andeeplus](https://github.com/andeeplus)! - Build the dev vendor graph before the response that needs it, so a cold first visit no longer reloads. `ecopages dev` crawls the browser module closure of every `.script.` file at startup, and of every module a render registers, such as a hydrated Page module or an island, before that render's HTML is sent, using the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, a dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files. Startup loads no Page module. The crawled packages join the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, which is versioned, drops an entry that fails while the others build, and keeps every entry through a failure of the whole graph, which can be transient. A page seen before costs no build. A first visit compiles each module once, a compile or vendor build that an edit, an install or an Integration setup made stale while it ran is redone rather than served, a dev module whose source no longer exists answers `404`, and React registers all the islands of a page in one call so their packages join one build. An edit that adds a bare import, or a change to installed packages, still rebuilds the graph. A rebuild that changes or drops a file of the previous build moves the graph to a new version and reloads every connected page, including pages that loaded none of the changed files; a rebuild that only adds files reloads nothing. Every dev page carries the vendor graph version it was rendered at in `<meta name="eco-browser-build">`: a page whose version is no longer current reloads when its HMR socket connects, and the browser and React routers make a full navigation to a page of another version, or to one with a version from one without, instead of swapping it in; `isSameBrowserBuild` is exported from `@ecopages/core/client` for a custom navigation runtime to make the same check. A rebuild that lands after a router accepted a page but before that page's modules load never mixes two vendor builds: the dev server refuses each request that names the earlier version with `409`, and the reload that the version change triggers replaces the page. `devPrewarmPaths` renders the listed Pages in the background after startup, which builds the packages their browser modules import, so their first visit is fast. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`2582fa7`](https://github.com/ecopages/ecopages/commit/2582fa76ba87100a1e1832a0907adca6003f1fc4) Thanks [@andeeplus](https://github.com/andeeplus)! - A script entry with `content` is an authored classic script, and a script entry with `src` is the only way to ship a module. `content` is written into the `<head>` exactly as authored, so it runs before first paint, and it can no longer import: core rejects `import`, `export`, `import()`, `import.meta`, a top-level `await` and a `type` attribute when it resolves the declaration, naming the file. `content` excludes `src` and `lazy` in the types and at runtime, and `ssr` in the types, so a lazy script is always a `.script.ts` file (`{ src: './idle.script.ts', lazy: { 'on:idle': true } }`).

    Breaking behaviour change, acceptable before 1.0: a `content` script was an unbundled inline script that could be a module or a lazy entry, and every one of those now fails with a message that names the replacement. The theme scripts of the templates stay `content`; drop a `defer` attribute from them, since it does nothing on an inline classic script. A node-module script whose `importPath` is a package specifier is served in development at the URL an import of the package gets, instead of a bundle of its own, and core boots the global lazy injector from `@ecopages/core/global-injector-bootstrap`, one package script, instead of generating a bundle for every page.

- [#1377](https://github.com/ecopages/ecopages/pull/1377) [`4784c6e`](https://github.com/ecopages/ecopages/commit/4784c6ef11cbef8b9ced58d6dc891703c7c401e7) Thanks [@andeeplus](https://github.com/andeeplus)! - Split every Integration into a serve entry and a build entry, so a production server can render without loading bundlers, compilers or development code. `@ecopages/react`, `@ecopages/ecopages-jsx`, `@ecopages/mdx`, `@ecopages/lit` and `@ecopages/kitajs` each export `./serve`, whose `createServeIntegration(options)` holds the renderer, the extensions and the global assets. Their main entries, which `eco.config.ts` registers, name that module and its options and add build plugins, HMR and static export. Registering an Integration in the config is unchanged.

    For custom Integrations:

    - `@ecopages/core/integration` now holds only what a renderer needs, plus `defineServeIntegration()`. `IntegrationPlugin`, `defineIntegration`, `mergeIntegrationOptions`, `requireBuildRuntime`, `AssetProcessingService`, `HmrStrategy`, `HmrStrategyType`, the dev transform contributor types and the build plugin and static export types move to `@ecopages/core/integration/build`.
    - An Integration ships a `./serve` entry whose `createServeIntegration(options)` returns `defineServeIntegration({ name, extensions, renderer, bundlesPageDependencies, acceptsParams, integrationDependencies })`, with `renderer` a function that creates the renderer. The options must be JSON-serializable.
    - `defineIntegration()` takes `{ module, createServeIntegration, jsxImportSource }`, where `module` names the serve entry, instead of `{ name, extensions, renderer }`. An `IntegrationPlugin` subclass passes `{ serve: { module, options }, serveIntegration }` to its constructor, and drops its `renderer` field, its `acceptsParams` field and any `createRenderer()` override.
    - The Kita.js, Lit, MDX and Ecopages JSX Integrations no longer accept a `jsxImportSource` option.

    Before, one entry held the renderer and the build Integration:

    ```ts
    // src/my.plugin.ts
    import { defineIntegration } from '@ecopages/core/integration';

    export const myPlugin = defineIntegration({ name: 'my', extensions: ['.my.tsx'], renderer: MyRenderer });
    ```

    After, `./serve` holds the renderer, and the main entry names it:

    ```ts
    // src/serve.ts, exported as "./serve"
    import { defineServeIntegration, type ServeIntegration } from '@ecopages/core/integration';

    export function createServeIntegration(options: { extensions?: string[] } = {}): ServeIntegration {
    	return defineServeIntegration({
    		name: 'my',
    		extensions: options.extensions ?? ['.my.tsx'],
    		renderer: (base) => new MyRenderer(base),
    		bundlesPageDependencies: false,
    		acceptsParams: true,
    		integrationDependencies: [],
    	});
    }

    // src/my.plugin.ts, the main entry
    import { defineIntegration } from '@ecopages/core/integration/build';
    import { createServeIntegration } from './serve.ts';

    export const myPlugin = defineIntegration({ module: '@acme/my-integration/serve', createServeIntegration });
    ```

    See the upgrade guide for the Kita.js Integration as a worked example.

- [#1367](https://github.com/ecopages/ecopages/pull/1367) [`01c861f`](https://github.com/ecopages/ecopages/commit/01c861f501b90e0e942a633d059ad9730aac1209) Thanks [@andeeplus](https://github.com/andeeplus)! - Close gaps in `ecopages dev` module serving and in the Bun entry view scan.

    - A dev module URL keeps its source extension (`/assets/__eco_dev__/pages/index.tsx`), so two modules of one base name, such as `a.ts` and `a.tsx`, each have a URL that leads back to their own file. Before, every `.ts`, `.tsx`, `.jsx`, `.js`, `.mdx` and `.md` module was served at a `.js` URL, and two of one base name shared it. Every module is still served as JavaScript.
    - A named import of a project `.cjs` module links in the browser in `ecopages dev`: the import reads the module's `module.exports`, as an import of a CommonJS package already does and as the production build does.
    - React's client graph reads a file an `fs.readFileSync(path.resolve('...'), 'utf8')` call inlines only when the browser module keeps that call, after the server-only code such as a Page's `props` is removed, so a file only `props` reads is no longer read or watched. In `ecopages dev` it reads the file through the dev server's access policy: a file the server may not read, such as `.env` or a file outside the allowed roots, fails the compile naming the module and the file, and is never opened.
    - `DevTransformBundleContributor.getModulePlugins` receives the dev server's access policy as a third argument (`DevTransformFileAccess`), for a plugin that reads a file other than the module it compiles.
    - In a Bun process launched with `--tsconfig-override`, builds resolve tsconfig `paths` from the override file, as Bun resolves the app's own modules, so the entry view scan finds a view imported through an alias only the override defines.

- [#1327](https://github.com/ecopages/ecopages/pull/1327) [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32) Thanks [@andeeplus](https://github.com/andeeplus)! - Apply React component edits in place in `ecopages dev` with React Fast Refresh, keeping each component's state. It works in a React Page with or without `@ecopages/react-router`. A module refreshes only when it exports components and nothing else, top-level `eco.component` declarations included; a module that also exports a constant, a hook or a context, and a Page, Layout or MDX file update the Page instead. An edit that changes a component's hooks remounts it. An edit that changes the page's head, such as a component that starts importing a stylesheet, applies the new head in place too: before the component renders again, the page refetches its server render, skipping every cache, and merges its head as a soft navigation does, without touching unchanged stylesheets or the elements scripts inserted at runtime, such as CSS-in-JS styles. A foreign child of a refreshed component shows its new props. A refetch that fails keeps the page and shows the error in the overlay. After a render error, saving the fix renders the Page again with no reload. A React island on a page that another Integration renders still reloads the page on an edit. `react-refresh` is now a dependency of `@ecopages/react`, loaded only in development.

    An edit to a React Page, or to a component it imports, no longer reloads the document when the Page has no router: the Page is updated in place.

    `@ecopages/core/client` exports `reportBuildError`, which shows a message in the build error overlay, `DEV_PAGE_REFETCH_HEADER`, the header that makes the dev server render a page past its page cache, and `recordServerHead`. A head update, on a client navigation or after a hot update, keeps a stylesheet that a CSS edit refreshed instead of loading it again. Once a runtime calls `recordServerHead()` at start, as browser-router, react-router and the HMR client now do, a head update removes only the elements a server render put there, so a client navigation keeps the styles a CSS-in-JS library inserted. A navigation runtime can register its `persistAttribute`, which `getOwnerState()` now reports. The Page HMR handler of `@ecopages/react` and the code it imports load only in development, so production browser builds no longer carry them.

- [#1330](https://github.com/ecopages/ecopages/pull/1330) [`330eb4a`](https://github.com/ecopages/ecopages/commit/330eb4ab43095c76598796e190bb1407a2f44d03) Thanks [@andeeplus](https://github.com/andeeplus)! - A React island on a page that another Integration renders, such as a Kita page, now takes an edit to its module in place in `ecopages dev`, with React Fast Refresh, and keeps its state, when the module exports only components, the Html template does not import it, and no route that reads it rendered React as plain HTML, whether a server-only React Page or a React component outside an island. Other edits still reload the page. An HMR strategy answers this for its Integration with `appliesInPlaceOnForeignPages(filePath)`, which `HmrStrategy` defaults to `false`. Breaking for a custom `IHmrManager` or a strategy that implements `HmrStrategyContract` without extending `HmrStrategy`: each now requires `appliesInPlaceOnForeignPages`.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`c32a2ee`](https://github.com/ecopages/ecopages/commit/c32a2ee7cde6d77f596cf1509f4349c0a8e2c4fb) Thanks [@andeeplus](https://github.com/andeeplus)! - Hydrate React from two static bootstraps and data, with no JavaScript generated per Page or island. Every hydrating Page links `@ecopages/react/page-bootstrap` (or the router's bootstrap) and its own module; every Page with React islands also links `@ecopages/react/island-bootstrap` and each island's module. The bootstraps read `__ECO_PAGE_DATA__` and the attributes of each Island Host, import the module they name, and hydrate it. The Page and island modules are entries of the app-wide browser build, excluded from the HTML and preloaded with `<link rel="modulepreload">` for the module and the static chunks the build recorded for it.

    Breaking changes, acceptable before 1.0:

    - `ReactRouterAdapter` is `{ name, bootstrap, options? }`. `importPath`, `components` and `getRouterProps` are removed: a router ships one static bootstrap that calls `bootPage<TOptions>({ runtime: { hydrateRoot }, createTree(Page, data) })` from `@ecopages/react/page-hydration`, and its JSON `options`, typed by `ReactRouterAdapter<TOptions>`, reach it as `data.router`. `ecoRouter()` returns `bootstrap: '@ecopages/react-router/page-bootstrap'`, and `reactPlugin` fails with a message that names the missing `bootstrap` for an adapter written against the old shape.
    - `__ECO_PAGE_DATA__` is `schemaVersion: 2`, `{ moduleUrl, props, tiers?, router? }`, and a hydrating Page always carries `moduleUrl`, router or not. Nothing reads a flat or `schemaVersion: 1` payload. `EcoPropsScript` and `@ecopages/react/serialize-page-data-script` write the new envelope.
    - `createAppBrowserClientEntry` is removed from `@ecopages/core/integration`; declare a grouped file entry with `AssetFactory.createFileScript({ filepath, groupedBundle })`. A script asset can set `preload` to get `<link rel="modulepreload">` instead of a `<script>`, and `AssetPackageRole` gains `page-module`.
    - The client navigation of `@ecopages/react-router` no longer reads the Page module from the bootstrap tag, which is the same module on every Page. The bootstrap tag is found by `data-eco-page-bootstrap`.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`a97f2a3`](https://github.com/ecopages/ecopages/commit/a97f2a322bb7fcb6ef118c62829d60df2170c9a4) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `dependencies.modules`. A package reaches the browser only through a module that imports it, so load one from a Browser Script (`scripts: ['./chart.script.ts']` with `import 'pkg/define'`) and keep a browser-only package an island needs behind a literal `import()` in an effect. A config that still sets `modules`, including an untyped MDX `export const config`, fails when core resolves its declarations, with a message naming this replacement.

    Breaking behaviour change, acceptable before 1.0:

    - The `ecopages:` virtual imports a module made were shipped as a generated `export { x } from 'ecopages:images'` script, so a Kita Component importing `ecopages:images` counted as shipping a script and was stamped as an Island Host. Neither happens now: the module that imports a virtual module resolves it in its own graph.
    - A React Page hydrates only when a router adapter is configured or `explicitGraph` is set. Declaring `modules` no longer opts a Page in.
    - The React client-graph boundary no longer reads `pkg{Name}` declarations or lets a declared server-only specifier through. Reachability still removes server-only imports the browser render does not reach, and an import it does reach still fails the build.

- [#1371](https://github.com/ecopages/ecopages/pull/1371) [`aec86af`](https://github.com/ecopages/ecopages/commit/aec86afaca1c4192a0d88d7aafdb62b2b62530e4) Thanks [@andeeplus](https://github.com/andeeplus)! - Resolve assets at `ecopages start` from the asset ledger alone, without loading the Processors or the bundler. Renderers now depend on an `AssetResolver`: a sealed start gives each Integration one that reads the ledger, and `ecopages build` and `ecopages dev` give it the `AssetProcessingService`, which runs the Processors.

    Breaking changes, acceptable before 1.0:

    - The renderer option and hook-factory field `assetProcessingService` is now `assetResolver`, typed `AssetResolver` (exported from `@ecopages/core/integration` and `@ecopages/core/serve`), with `processDependencies()` and `processDependenciesInDeclarationOrder()`.
    - `IntegrationRenderer.setHmrManager()`, `AssetProcessingService.setHmrManager()` and `AssetProcessingService.getHmrManager()` are removed. Renderers read the HMR manager from `appConfig.appRuntime.build?.hmr`.
    - An app finalized for serving only, whose asset ledger is not sealed, fails Integration `setup()` with `Missing build runtime` instead of processing assets on request.

- [#1370](https://github.com/ecopages/ecopages/pull/1370) [`08e574f`](https://github.com/ecopages/ecopages/commit/08e574f4b9ffc81161d5f350e5b9719f16acb91c) Thanks [@andeeplus](https://github.com/andeeplus)! - A script now names its build plugins by bundle profile, so serving a React Page or island never constructs a bundler plugin.

    **Breaking:**

    - `AssetDefinition.bundleOptions.plugins` is replaced by `bundleOptions.profile`, `{ integration, id, input? }`, with a JSON `input` that holds no absolute path. The dependency key hashes the profile instead of each plugin's name and `cacheKey`.
    - An Integration that names a profile maps it to plugins with `bundleProfiles(profile)`, which only the build calls. The default knows no profile, and a profile of an unregistered Integration fails the build. React provides `react-page` and `react-island`.
    - `processed-assets.json` moves to format 10: `ecopages start` on an older build fails and asks you to run `ecopages build` again.
    - React drops `ReactRendererConfig.getMdxLoaderPlugin`, the `ReactRenderer.bundleService` getter and the `mainFields` bundle option: the React profiles supply the MDX loader, and the renderer no longer holds a bundler.

### Patch Changes

- [#1345](https://github.com/ecopages/ecopages/pull/1345) [`3f6a255`](https://github.com/ecopages/ecopages/commit/3f6a2557405255c91266d135edfb7fb0b0e5b6ea) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` loads views, assets and islands of a linked workspace package by the source key the build recorded, so a sealed start works with the package's folder gone, and a key never resolves to a folder found by searching `node_modules`. `ecopages build` and `ecopages dev` record the folder of every package they compile, and fail when one `<name>@<version>` is installed in two folders, naming both. A path a component declares that climbs out of the app root or its package, or an absolute path, is keyed as the build keyed it, so a sealed start reads no file for it. `ProcessedAsset.sourceFilepath` and `bundledSourceFilepaths` are renamed `sourceKey` and `bundledSourceKeys`; `FileScriptAsset.filepath` and `FileStylesheetAsset.filepath` are optional, since a file asset may name its source by `sourceKey` alone; `@ecopages/core/integration` exports the `FileAssetSource` type and `locateFileAssetSource`; `collectComponentConfigFilePaths` takes the app runtime's `SourceKeys` as `keys` in place of `rootDir`, and `@ecopages/core/build` exports `SourceKeys` in place of `resolveSourceKey`. A package stylesheet a Component imports is named by the file its import resolved to in the build, so it names the version that build compiled, an npm alias resolves, and nothing searches `node_modules` for it; `fromPackage` no longer keys it. An `ssr: true` script is assigned, imported and invalidated by its source key: `CustomElementScriptPreloader` takes `resolveScriptKey` in place of `resolveDependencyPath`, and `invalidateCustomElementScriptPreload` takes the script's key. An HTML Page's stylesheets and module scripts, and its identity, carry their source keys, so `ecopages start` serves a built HTML Page with no source deployed. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.

- [#1380](https://github.com/ecopages/ecopages/pull/1380) [`4a3b84a`](https://github.com/ecopages/ecopages/commit/4a3b84aa5bfcfd0add4e79d4159677b777c531b3) Thanks [@andeeplus](https://github.com/andeeplus)! - The development browser API moves from `@ecopages/core/client` to the new `@ecopages/core/dev-client`, so a server-rendered package that imports the client navigation helpers, such as `@ecopages/react-router`, no longer loads HMR or dev toolbar code at a production start. `@ecopages/core/client` keeps the navigation, scroll, view transition and rerun script helpers, `IS_PRODUCTION_BUILD` and `setActivePageModule`.

    Breaking, acceptable before 1.0: import these from `@ecopages/core/dev-client`: `registerHmrHandler`, `HmrHandler`, `isHmrConnected`, `reportHydrationDuration`, `readHydrationDuration`, `reportBuildError`, `subscribeToBuildErrors`, `BuildErrorListener`, `BuildErrorSnapshot`, `recoverRefusedImport`, `getHmrUpdateBatch`, `defineDevTool`, `DefineDevToolOptions`, `DEV_MANIFEST_ELEMENT_ID`, `DevManifestAsset`, `DevManifestPageBrowserGraph` and `EcoDevManifest`.

    Before:

    ```ts
    import { defineDevTool, registerHmrHandler, subscribeToBuildErrors } from '@ecopages/core/client';
    ```

    After:

    ```ts
    import { defineDevTool, registerHmrHandler, subscribeToBuildErrors } from '@ecopages/core/dev-client';
    ```

- [#1341](https://github.com/ecopages/ecopages/pull/1341) [`a1cc4ad`](https://github.com/ecopages/ecopages/commit/a1cc4ad3a879a023a1de855a3a402cabc62a163f) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages start` of a build moved to a folder at another depth when the app links a workspace package outside its root. The build named such files by a path that climbed out of the app root, so after the move it no longer found the scripts, server modules and components it had recorded. It now names a file outside the app root by its package (`package:<name>@<version>/<path>`), and `ecopages build` and `ecopages dev` both fail with a message naming any file that is outside the root and outside every package with a name, including a folder linked into the app from elsewhere, where dev used to accept it. A package a deploy copied into `node_modules` inside the root is named by its package too. Server output names such a module by its package too, in its file name and its sourcemap, so a stack trace reads `package:<name>@<version>/<path>`, and it no longer carries `// <module id>` comments. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.

- [#1362](https://github.com/ecopages/ecopages/pull/1362) [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0) Thanks [@andeeplus](https://github.com/andeeplus)! - `dist/` alone is the deploy. `ecopages build` copies every package the server imports, core and the Integrations included, into `dist/server/node_modules/`, so a copy of `dist/` runs with `node dist/server/app.mjs` or `bun --no-install dist/server/app.mjs`, with no `node_modules`, source or install beside it. Packages with native addons are copied for the platform that built them; `dist/server/manifest.json` records it, and the server and `ecopages start` fail at once on another platform, naming the package. `build.standalone: { include }` copies packages no import names literally, such as one generated into `node_modules` at install, and `build.standalone: false` keeps the server loading packages from the app's `node_modules`. A package copied from a source folder rather than an install, such as a workspace package or a `link:` dependency, leaves its dotfiles and dot-folders behind, so its `.env` or `.git` never reaches `dist/`. Type declarations and source maps of the copied packages stay behind too, and a package brings the peers it declares only when its code loads modules by a computed name, such as with `createRequire`, and does not already import them, so a `typescript` peer kept for types copies no compiler.

    A plain `node dist/server/app.mjs` is a production run from its first module: the server entry sets `NODE_ENV` to `production` when the environment leaves it unset, before any module of the app runs, so a package that picks its build as it is imported, such as React, loads its production build. `ecopages start` on Bun runs `bun run --no-install`, so a package missing from `dist/` fails instead of being installed from the registry. The React Integration loads React from the server graph's folder.

    `@ecopages/file-system` adds `fileSystem.cloneFile()`, which copies a file as a clone where the file system supports it.

    Breaking, acceptable before 1.0: a deploy that copied `node_modules` beside `dist/` still runs, but no longer needs it; remove it, or set `build.standalone: false`. The server loads no `.env` file itself: `ecopages start` still loads them, and a direct run takes them from the runtime, as `node --env-file=.env dist/server/app.mjs`.

- Updated dependencies [[`9650c6f`](https://github.com/ecopages/ecopages/commit/9650c6f305ec0ecfd81da0a0c94c9e976c0282ef), [`59d1b34`](https://github.com/ecopages/ecopages/commit/59d1b34b547c05084037cd630e4c71b3a8355198), [`814ff91`](https://github.com/ecopages/ecopages/commit/814ff91c028e6f63352525bfab81b31f294455d6), [`83e3c60`](https://github.com/ecopages/ecopages/commit/83e3c608dd23a2ee995e7c7f6f014004dfbddaa3), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`ed87519`](https://github.com/ecopages/ecopages/commit/ed87519a54333fa7f2b0b0ab570eb7a5df37e2e2), [`b0f4473`](https://github.com/ecopages/ecopages/commit/b0f4473d98cfb958f749efb25bbe9fd0c7c968a9), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`7dafb6c`](https://github.com/ecopages/ecopages/commit/7dafb6c77060de4895de5b034b134ecd244e92bd), [`3f6a255`](https://github.com/ecopages/ecopages/commit/3f6a2557405255c91266d135edfb7fb0b0e5b6ea), [`9ce1c90`](https://github.com/ecopages/ecopages/commit/9ce1c9046789f6a16abdbac7704d670c6ab42f27), [`4a3b84a`](https://github.com/ecopages/ecopages/commit/4a3b84aa5bfcfd0add4e79d4159677b777c531b3), [`2e2d3bb`](https://github.com/ecopages/ecopages/commit/2e2d3bb2977ccc8321cd4ae70d767641b43d1621), [`9499bb1`](https://github.com/ecopages/ecopages/commit/9499bb194fe20289148e0bbea4f79ab85c04b5d5), [`566f2ac`](https://github.com/ecopages/ecopages/commit/566f2ac0d7ad74ccd4c0c2075e3b32d6dbe3e831), [`2dcb357`](https://github.com/ecopages/ecopages/commit/2dcb357a391f3a8c4f55d9e9b2f684eaa1da227f), [`2a95d66`](https://github.com/ecopages/ecopages/commit/2a95d6638844fe46d7d4a689a33c742816f7456e), [`3615038`](https://github.com/ecopages/ecopages/commit/3615038d1ade8c22c638aa4ce7edeb6005c26695), [`9899529`](https://github.com/ecopages/ecopages/commit/9899529a9b17431b9df67bd3ee5b5ad1392285f5), [`ef06237`](https://github.com/ecopages/ecopages/commit/ef06237b8b69a1c2b3ec2d4a86e47a03ead4e36f), [`0ae770a`](https://github.com/ecopages/ecopages/commit/0ae770a14c89d95d756e53ad86851ab8ed8d06e4), [`5002fae`](https://github.com/ecopages/ecopages/commit/5002fae27d2584f3c77b0271b81f4997f751999b), [`e154ed2`](https://github.com/ecopages/ecopages/commit/e154ed2bc543c630c1e477ceb7ffc7942f391bfc), [`e984a32`](https://github.com/ecopages/ecopages/commit/e984a32e1479a0308e7dfa2d8a2471b7185ac429), [`2c69f79`](https://github.com/ecopages/ecopages/commit/2c69f799535e66d4b015824bcbb0b0e5fa14ce6e), [`80d9e0a`](https://github.com/ecopages/ecopages/commit/80d9e0a347945c1a44cc9a2e88bd2ba062886897), [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32), [`40c95fa`](https://github.com/ecopages/ecopages/commit/40c95fab7744f0c0a221d577fc80851eb94c230a), [`41a55c6`](https://github.com/ecopages/ecopages/commit/41a55c6ba20f91dd742c54d56d43c9770bc2f331), [`2582fa7`](https://github.com/ecopages/ecopages/commit/2582fa76ba87100a1e1832a0907adca6003f1fc4), [`4784c6e`](https://github.com/ecopages/ecopages/commit/4784c6ef11cbef8b9ced58d6dc891703c7c401e7), [`22f1df3`](https://github.com/ecopages/ecopages/commit/22f1df3dc22ad67c33a972322e8ed7ab764792bc), [`6d784ce`](https://github.com/ecopages/ecopages/commit/6d784ce8a1ca636ac5f1822350346557beeb91ed), [`fc91f47`](https://github.com/ecopages/ecopages/commit/fc91f478d53f2851858937651d41abb0b89859a0), [`1cef2ec`](https://github.com/ecopages/ecopages/commit/1cef2ec951ce6009735d47f9a549aa722e733691), [`2a2128a`](https://github.com/ecopages/ecopages/commit/2a2128a5aefbe2fb040efba9e6936e5f30293260), [`9dc8f48`](https://github.com/ecopages/ecopages/commit/9dc8f48f58d943a5de06b6e3574b2e11942a339e), [`01c861f`](https://github.com/ecopages/ecopages/commit/01c861f501b90e0e942a633d059ad9730aac1209), [`b2fe5d4`](https://github.com/ecopages/ecopages/commit/b2fe5d4ca1502adb278bd53325349549f3379662), [`a1cc4ad`](https://github.com/ecopages/ecopages/commit/a1cc4ad3a879a023a1de855a3a402cabc62a163f), [`753dc13`](https://github.com/ecopages/ecopages/commit/753dc130ccfdb3ae8fe837f97e7e6fb11f9e83cc), [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32), [`330eb4a`](https://github.com/ecopages/ecopages/commit/330eb4ab43095c76598796e190bb1407a2f44d03), [`c32a2ee`](https://github.com/ecopages/ecopages/commit/c32a2ee7cde6d77f596cf1509f4349c0a8e2c4fb), [`a97f2a3`](https://github.com/ecopages/ecopages/commit/a97f2a322bb7fcb6ef118c62829d60df2170c9a4), [`5ca2ced`](https://github.com/ecopages/ecopages/commit/5ca2cedbfe1b0494bb5fd90ff0012f6e4d01d493), [`b1b21f7`](https://github.com/ecopages/ecopages/commit/b1b21f772c680d38d45107b45248a32a5ca10677), [`d303338`](https://github.com/ecopages/ecopages/commit/d30333816105a818eb16a09e1b5fff50e9d59cce), [`f3edc5a`](https://github.com/ecopages/ecopages/commit/f3edc5ac45cdeeab1c52666b1274f31d0c12fe40), [`f35b13d`](https://github.com/ecopages/ecopages/commit/f35b13d45ff6c79fac977f1b349f33fe13cbb028), [`22118c5`](https://github.com/ecopages/ecopages/commit/22118c52da5542964f464aef4eb4e0fb830d1a11), [`7fecff2`](https://github.com/ecopages/ecopages/commit/7fecff2d9f7c047aa4f06e481ae71f4ff171d876), [`aec86af`](https://github.com/ecopages/ecopages/commit/aec86afaca1c4192a0d88d7aafdb62b2b62530e4), [`31d6f47`](https://github.com/ecopages/ecopages/commit/31d6f47053c202408ecad5b9bd3d20a60aac6190), [`08e574f`](https://github.com/ecopages/ecopages/commit/08e574f4b9ffc81161d5f350e5b9719f16acb91c), [`0f9e454`](https://github.com/ecopages/ecopages/commit/0f9e45422f3165a01edf41aca453c1a3001cf2d8), [`ab59aa1`](https://github.com/ecopages/ecopages/commit/ab59aa12d247994e77b0428c3f26ee2f648acbf2), [`54005e4`](https://github.com/ecopages/ecopages/commit/54005e4d1663513b655caebb28495627951dbbe8), [`02caa4a`](https://github.com/ecopages/ecopages/commit/02caa4a95aa0e3bd75316fef5b82608473e3785c), [`b0666ec`](https://github.com/ecopages/ecopages/commit/b0666ec4a8de482285f0215d216b7bf5da325879), [`98d6240`](https://github.com/ecopages/ecopages/commit/98d62402edacbcd2d06d16f0343d0f5eeda7902a), [`9b56de7`](https://github.com/ecopages/ecopages/commit/9b56de7cbf4c16aa5d07d3fe8086d750cdd995b6), [`aef80cf`](https://github.com/ecopages/ecopages/commit/aef80cf6b403c026dbb7f4b4bd271a0cb9211669), [`ab4ca9e`](https://github.com/ecopages/ecopages/commit/ab4ca9e3448742f8f4bc1ed24036be7e705eaaa0), [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aea7e28`](https://github.com/ecopages/ecopages/commit/aea7e280a68961b7429a4980680e08d1e60b4045), [`76cc3f1`](https://github.com/ecopages/ecopages/commit/76cc3f15b7e3afab9f59bb17d24d997be4f1bebf), [`777e67c`](https://github.com/ecopages/ecopages/commit/777e67cc8b13efa1541f65649fd7c5105e4ee815), [`59c038d`](https://github.com/ecopages/ecopages/commit/59c038dbc462210f062ed50da96692957a9df344), [`03e8335`](https://github.com/ecopages/ecopages/commit/03e83353d3908eb2c03b4daa0f7ec9c23bfab6d5)]:
    - @ecopages/core@0.11.0
    - @ecopages/mdx@0.11.0
    - @ecopages/file-system@0.11.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`8ca08ea`](https://github.com/ecopages/ecopages/commit/8ca08ea8648fcc067ee818e10d735b1018bb390c)]:
    - @ecopages/core@0.10.3
    - @ecopages/mdx@0.10.3
    - @ecopages/file-system@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`a4c2a5a`](https://github.com/ecopages/ecopages/commit/a4c2a5a8de2f9e82fdde5b62ade3717abaee2362)]:
    - @ecopages/core@0.10.2
    - @ecopages/mdx@0.10.2
    - @ecopages/file-system@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.10.1
    - @ecopages/file-system@0.10.1
    - @ecopages/mdx@0.10.1

## 0.10.0

### Minor Changes

- [#1248](https://github.com/ecopages/ecopages/pull/1248) [`bfdcc19`](https://github.com/ecopages/ecopages/commit/bfdcc19a2bf016dacc07a9115a52acd6dd1db454) Thanks [@andeeplus](https://github.com/andeeplus)! - Middleware now provides typed request locals. `createMiddleware` and `composeMiddleware` are new exports: a stage passes what it provides to `next({ session })`, a later stage reads it from `ctx.locals`, and the route, group or Page that lists the middleware reads the same typed `locals` in its handler or `props`. A later entry overrides an earlier key, and a list typed as a plain array provides nothing. Plain `(ctx, next)` functions keep working and provide no types.

    Breaking: `EcoMiddleware<Context>` and the form where middleware adds fields to `ctx` (`ctx.session = ...`) are removed, since a stage now provides locals through `next`. `EcoMiddleware<TLocals>` is now the type of what `createMiddleware` returns. `Middleware` and `FileRouteMiddleware` no longer take a context type parameter, and `RouteOptions` no longer takes `TRequest` and `TServer`. Listing the same middleware stage twice in one list or composition now throws when the route or Page is defined. A stage continues the chain at most once, also from a later stage it started, and `next` throws once its stage has returned. A stage that calls `next()` without awaiting, returning or catching its promise does not hide a failure of the rest of the chain: the failure propagates, while `try { await next() } catch { ... }` answers with the fallback. A middleware is listed only as `createMiddleware` or `composeMiddleware` returned it; a copy throws when the route or Page is defined.

    A Page that lists a typed `middleware` array gets its `locals` from the list.

    A Page with `cache: 'dynamic'` now runs `props` per request with `{ request, params, query, locals, appConfig, runtimeOrigin }`, `locals` typed from the Page's `middleware` list. `props` of a static or revalidating Page keeps the build context (`params`, `appConfig`, `runtimeOrigin`) and is not called on a cache hit. The production build never calls a dynamic Page's `props`: every dynamic Page is planned from its module, and a dynamic Page's `dependencies` can no longer read `props`, only `params` and `query`. `EcoPageComponent` is now a union discriminated on `cache`, so code that reads `props` must branch on `cache`. A dynamic `props` hook called without a request throws. A `props` hook can no longer return a `params` or `query` key: `render` receives the route's Params and Query under those names, which overwrote the prop while `metadata` saw it. Returning either is a type error, and a hook that escapes the type check, such as one that returns `any`, fails when it runs.

    Breaking: a Page's `render` no longer receives `locals`. A dynamic Page reads them in `props` and `render` reads what `props` returned, for example `props: ({ locals }) => ({ user: locals.session.user })` with `render: ({ user }) => ...`; `render` keeps `params` and `query`. `requires` is removed from `eco.page()`, with `PageRequires`, `PagePropsForWithLocals`, `RequestPageContext` and `WithLocals`, and `LayoutProps` and `PageProps` no longer carry `locals`. `ctx.require` is removed from API handler and middleware contexts: check `ctx.locals` and return the response yourself. `ctx.render` and `ctx.renderPartial` no longer merge the handler's `locals` into the view's props. The React hydration payload now carries only what `props` returned, with the Params, Query and layout tiers, and never `locals`; return only what the browser may see. The `migrate-middleware-locals` codemod moves simple `render` reads into `props`.

    Breaking: the global `RequestLocals` interface is removed, so middleware is the only source of locals types. A Page's `locals` are exactly what its `middleware` list provides, and a Dynamic Page or route without one has no locals keys. An app that augments `RequestLocals` in `modules.d.ts` deletes the augmentation, provides each local with `createMiddleware`, and annotates the locals a shared layout entry reads on its factory parameter, for example `props: ({ locals }: { locals: { session: Session } }) => ...`; a Page that does not list the middleware then fails the type check. `LayoutPropsContext` keeps optional `params` and `query` and a `locals` with no keys. A plain `(ctx, next)` function receives the new `ApiMiddlewareContext` (`FileRouteMiddlewareContext` on a Page), whose `locals` is an untyped `Record<string, unknown>`: writing a key still works at runtime, and nothing after it sees that key in its types. The `migrate-middleware-locals` codemod reports each `RequestLocals` augmentation it finds. A plain `(ctx, next)` function may still write a new key to `ctx.locals`, untyped, but overwriting or deleting a key an earlier stage provided with `next` now throws when it continues. A route list annotated `MiddlewareList` by hand keeps none of its group's keys typed, since any of its entries may overwrite them.

    A Page declares its Cache Strategy only on its own `eco.page()` call: a Page module that still exports `cache` now fails to load, naming the file, and `EcoPageFile` no longer has a `cache` field. A Page that sets no `cache` is not dynamic, even under `cache.defaultStrategy: 'dynamic'`: it gets no `request` or `locals`, and a `middleware` list on it throws `LocalsAccessError`; set `cache: 'dynamic'` on the Page instead.

    Views rendered without a request now fail instead of being served wrong: an `app.static()` view or an explicit static route that declares `middleware`, or has `cache: 'dynamic'` and `props`, fails the build and the request, naming the route and the view's file. A custom error page that declares `middleware`, or has `cache: 'dynamic'` and `props`, throws when it renders, including the 404 page the build exports.

- [#1250](https://github.com/ecopages/ecopages/pull/1250) [`99047f0`](https://github.com/ecopages/ecopages/commit/99047f0421f426db290b717c4ffec4658948ccd8) Thanks [@andeeplus](https://github.com/andeeplus)! - A layout entry's `props` factory now reads typed `locals`. Written inline in `eco.page({ layout })` on a dynamic Page, `locals` is typed from the Page's `middleware` list, like the Page's `props` hook. A layout entry shared by many Pages annotates the locals it reads on the factory parameter, such as `({ locals }: { locals: { session: Session } })`, and a Page whose middleware does not provide them is a compile error. On a static or revalidating Page the factory receives `LayoutBuildContext`, without `locals`, so an entry that reads them does not compile there; at runtime its `locals` is an empty object instead of `undefined`. `LayoutRequestContext` and `LayoutBuildContext` are new exported types, and `EcoPageLayoutEntrySpec`, `EcoPageLayoutSpec` and `EcoPageLayouts` take the factory context as an optional second type parameter.

    The React browser build removes the `props` factory of a layout entry written inline in `eco.page({ layout })`, with the `.server` imports only it uses, since the browser renders every tier from the server's `tiers`. A layout entry imported from another module keeps its factory in the browser bundle, so a `.server` import that factory uses now fails the browser build instead of turning the tier into `undefined`.

- [#1245](https://github.com/ecopages/ecopages/pull/1245) [`374c6d7`](https://github.com/ecopages/ecopages/commit/374c6d7883e51c794bb1ea22fe69fb2634e48a96) Thanks [@andeeplus](https://github.com/andeeplus)! - A Layout no longer receives request `locals` as a prop. It renders with what its entry's `props` factory returns, so request data reaches a Layout only through `eco.page({ layout: { component, props: ({ locals, params, query }) => ({ ... }) } })`. The server runs each factory, renders every Layout tier from the result, and writes the same objects into the `__ECO_PAGE_DATA__` envelope as `tiers`. The browser composes the Layouts from `tiers` and runs no Layout factory, so a Layout cannot render differently in the browser than it did on the server, and a Layout receives nothing but what its factory returns. A document without `tiers` still falls back to running the factories. `EcoRouter` takes an optional `tierProps`, carries it through navigation, and keeps a Layout that two consecutive Pages share mounted, with its state, while it receives the new props. `composeLayoutPageTree` takes `tierProps`. `resolveLayoutShellProps` and `resolveLayoutContextFromShell` are removed.

    To migrate a Layout that read `locals`, move the read into the factory of the Layout entry on the Pages that have request data, and return only what the browser may see, for example the user and not the session token. A Layout on a static page has no `locals`, so its props must be optional.

### Patch Changes

- [#1240](https://github.com/ecopages/ecopages/pull/1240) [`be912d4`](https://github.com/ecopages/ecopages/commit/be912d46e41f3b4544e72e60ce67468988b40368) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep the modules of foreign Eco Components out of React islands. A React island that rendered an Eco Component another Integration owns bundled that Component's module and everything it imported, compiled with React's JSX runtime, even though React only keeps the Component's server HTML. A Radiant controller the Component rendered then shipped eagerly with the island, ignored `lazy`, and rendered `[object Object]` if it contained JSX. In React's browser build, an import or re-export of a file another Integration owns now takes the file's static Components, exports that are an `eco.*()` call, from a generated stub module that holds only their identities, whether the island imports the file directly, through a barrel, through `export *`, or from MDX. The Component's browser scripts reach the Page through its own `dependencies`. A value that is not statically a Component, such as a Component a function returns, still comes from the file, and so does a namespace import of a file that exports such values. Core leaves the plain-module Component imports of its attribution out of browser builds, where nothing reads them, and exports `readExportedComponentIdentities` from `@ecopages/core/build`.

- [#1237](https://github.com/ecopages/ecopages/pull/1237) [`95599dc`](https://github.com/ecopages/ecopages/commit/95599dcc4475b67176b344505b45526fa833698b) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep a script that a Page bundles with other scripts on its own JSX runtime in an app that also has React. Core bundles a Page's scripts through one generated entry that imports each script by absolute path, and React's foreign-JSX scan did not follow absolute imports, so it compiled such a `.tsx` script with the React runtime. A Radiant host in the script then rendered `[object Object]` unless the file carried a `@jsxImportSource` pragma. The scan now follows absolute imports, and the script keeps its owner's runtime. A production build where a React island and such a script import the same foreign `.tsx` file now fails with a message that names it, as it already did for an ungrouped script, instead of compiling that file for React.
- Updated dependencies [[`bfdcc19`](https://github.com/ecopages/ecopages/commit/bfdcc19a2bf016dacc07a9115a52acd6dd1db454), [`99047f0`](https://github.com/ecopages/ecopages/commit/99047f0421f426db290b717c4ffec4658948ccd8), [`374c6d7`](https://github.com/ecopages/ecopages/commit/374c6d7883e51c794bb1ea22fe69fb2634e48a96), [`be912d4`](https://github.com/ecopages/ecopages/commit/be912d46e41f3b4544e72e60ce67468988b40368), [`10ee483`](https://github.com/ecopages/ecopages/commit/10ee4831bf55fc3b2c91c805ded41a76b5c9de68)]:
    - @ecopages/core@0.10.0
    - @ecopages/mdx@0.10.0
    - @ecopages/file-system@0.10.0

## 0.9.0

### Minor Changes

- [#1195](https://github.com/ecopages/ecopages/pull/1195) [`04c44ea`](https://github.com/ecopages/ecopages/commit/04c44ea1bb59e3c68d75cc333c502f632886d94f) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep bare side-effect imports (`import 'x'`) in every browser module of a React build. The client graph dropped them from any file under a `pages` or `layouts` folder (a match on any folder of the absolute path) and from every entry, so a layout script such as `import '@scope/pkg/define-element'` shipped no code from the package and its custom elements never upgraded; the same file under `components/` worked. Pages, layouts, entries, components, scripts and helpers now behave alike. Stylesheet imports are still delivered by core, not bundled, and `.server` modules and Node built-ins, with or without the `node:` prefix, are still removed.

    Breaking: a bare import that only server code needed, left in a page, layout or `dependencies.scripts` entry and previously dropped, now reaches the browser.

    Migration:

    1. Find bare imports in browser-bound modules: search `src` for lines that match `^import ['"]` (an import with no binding), mainly in files under `pages/` and `layouts/` and in scripts listed in `dependencies.scripts`.
    2. For each one the browser does not need (server setup, database or logging registration), move it into a module named `*.server.ts` and import that from server code only. A `.server` module referenced from browser code fails the build with the file and binding.
    3. After upgrading, a `[browser-build] Node builtin "<x>" cannot be bundled for the browser (imported from .../node_modules/<pkg>/...)` error means a bare import of `<pkg>` in a page, layout or script now reaches the browser. Move it to a `.server` module (step 2). A pure-JS server package such as `dotenv/config` now bundles silently, so search for those too.
    4. Files you moved out of `layouts/` or `pages/` only to keep their bare imports can move back.
    5. Verify: run `ecopages build`, then check that the browser output under `dist/client/assets` contains the code of each package you meant to keep, and that no server-only package (for example a database driver) appears in it.

- [#1198](https://github.com/ecopages/ecopages/pull/1198) [`3163124`](https://github.com/ecopages/ecopages/commit/3163124422c410cce2815374cdf70e44137d9f53) Thanks [@andeeplus](https://github.com/andeeplus)! - Rename the `eco.page()` data hooks `staticProps` and `staticPaths` to `props` and `paths`, and drop the envelopes they returned. `staticProps` also runs for dynamic and revalidating pages, and `staticPaths` also plans Page Browser Graphs for Dynamic Pages, so the Cache Strategy, not the name, decides when they run. `paths` lists the Params known at build; `props` receives Params, from `paths` at build and from the request at run time. A table in the Data Fetching docs shows what each Cache Strategy does with them.

    Breaking:

    - `staticProps` is `props` and returns the props object, not `{ props }`. `staticPaths` is `paths` and returns `[{ params }]`, not `{ paths }`.
    - `eco.page()` throws on a page that still passes `staticProps` or `staticPaths`, naming the `migrate-data-hooks` codemod, instead of dropping the option.
    - `GetStaticProps<T>` is `GetProps<T>` and resolves to `T`. `GetStaticPaths` is `GetPaths` and resolves to `PagePath[]`.
    - `StaticPath` is `PagePath`, one page that `paths` lists at build.
    - The `props` context passes `params` where it passed `pathname: { params }`, so write `props: async ({ params }) => ...` and read `params.slug`, not `pathname.params.slug`.
    - `RouteRendererOptions.skipStaticProps` is `skipPropsHook`.
    - `@ecopages/react` strips `props` and `paths` from browser code, where it stripped `staticProps` and `staticPaths`.

    A static dynamic route no longer needs a `props` hook: a page with `paths` only builds, and its render receives `params`. `paths` is still required there.

    ### Migration
    1. Run the codemod from your project root: `npx @ecopages/codemod migrate-data-hooks src` (add `--dry --print` to preview). It renames both options inside `eco.page({ ... })`, unwraps the `{ props }` and `{ paths }` returns, and renames the `GetStaticProps`, `GetStaticPaths` and `StaticPath` imports from `@ecopages/*`, and rewrites `{ pathname: { params } }`, `{ pathname }` and `ctx.pathname.params` in `props` to `params`. A hook it cannot unwrap, such as one imported from another file, is left unchanged and reported; a return value it cannot see through becomes `(await value).props` or `(await value).paths` and is reported too. Then run your formatter, since the raw output indents rewritten lines with extra tabs.
    2. By hand, for what it reported or missed: search the project for `staticProps`, `staticPaths`, `GetStaticProps`, `GetStaticPaths`, `StaticPath`, `pathname.params` and `skipStaticProps`, in `.ts`, `.tsx`, `.md` and `.mdx` files. Rename each, read `params` where `props` read `pathname.params`, and return the value directly: `return { title }` for `props`, `return posts.map((post) => ({ params: { slug: post.slug } }))` for `paths`. Update code that reads `Page.staticProps` or `Page.staticPaths`, and prose or `.agents` skill files that name them.
    3. Verify. Run your type check, which fails on any leftover `GetStaticProps`, `GetStaticPaths`, `StaticPath` or `pathname` in typed TypeScript hooks (JavaScript pages are not checked, so read the codemod's report for them), then `ecopages build`. A page that still declares an old option fails with a message that links to the migration steps in the Data Fetching docs. Open one dynamic route and confirm it renders the same props as before.

- [#1229](https://github.com/ecopages/ecopages/pull/1229) [`1f026d9`](https://github.com/ecopages/ecopages/commit/1f026d9b58d4186f558bceae4e799802a460fd51) Thanks [@andeeplus](https://github.com/andeeplus)! - Render pages that mix Integrations faster. Each component's declared assets are resolved once instead of on every render, a route's shell assets are processed once per page in production, and Foreign Subtrees are placed in one pass over the host HTML. The rendered HTML is unchanged.

    Breaking, for custom Integrations only: the `renderQueuedChildren` Integration hook now receives a single `resolveTokens(html)` callback as its third argument, in place of the token map and the per-token `resolveToken` callback. `resolveQueuedTokens` is no longer exported from `@ecopages/core/integration`; call `resolveTokens` instead.

    Migration: in a custom Integration's `renderQueuedChildren`, replace the per-token lookup and `resolveQueuedTokens(...)` with one call to the `resolveTokens(html)` argument on the HTML that holds the queued tokens. First-party Integrations are already updated.

### Patch Changes

- [#1213](https://github.com/ecopages/ecopages/pull/1213) [`a73a4a7`](https://github.com/ecopages/ecopages/commit/a73a4a7d53ee83fa35229bf83cb976ee4227ab69) Thanks [@andeeplus](https://github.com/andeeplus)! - Make `ecopages build` and browser bundling faster. The build resolves each module's real path once instead of on every comparison, and starts Integration static exports, such as the Lit render worker, while the browser graph prebuild runs. The built pages are unchanged.

    `ecopages build` now finds `ssr: true` scripts in the first server build, from the literal `src` beside `ssr: true` in a Component's `dependencies.scripts`, instead of importing the built modules and building again. A `src` that is not a string literal fails the build with a message that says so.

- [#1219](https://github.com/ecopages/ecopages/pull/1219) [`0aa8a2a`](https://github.com/ecopages/ecopages/commit/0aa8a2a7370c896bf25c5c7cf0cec26ce94ef5dc) Thanks [@andeeplus](https://github.com/andeeplus)! - Run the React foreign-boundary build plugin once per production browser build instead of once per React page. The build output is unchanged.

- [#1220](https://github.com/ecopages/ecopages/pull/1220) [`85641c0`](https://github.com/ecopages/ecopages/commit/85641c049ff104026fff6bbbe3b7148b1802f88b) Thanks [@andeeplus](https://github.com/andeeplus)! - Node built-ins written without the `node:` prefix (`fs`, `fs/promises`) are now removed from React browser modules like `node:fs`. A React module whose browser code still uses a removed server-only import fails the build naming the module, the binding and the `.server` fix, and the browser guard reports the import chain from the app module to the Node built-in it rejects. The foreign JSX scan reads imports from the parsed module, so specifiers inside comments and strings are no longer followed.
- Updated dependencies [[`fb32d97`](https://github.com/ecopages/ecopages/commit/fb32d97ff2be69bee94fa06ada9e42d8b5e6f553), [`71c7dc6`](https://github.com/ecopages/ecopages/commit/71c7dc6939f3c2e21d90f9e63727a4802f115026), [`57371af`](https://github.com/ecopages/ecopages/commit/57371af9e22874988af90faa066d9bf779586e9d), [`62b92c8`](https://github.com/ecopages/ecopages/commit/62b92c827af1a97c4c9fad2ad990fd2b07128430), [`a73a4a7`](https://github.com/ecopages/ecopages/commit/a73a4a7d53ee83fa35229bf83cb976ee4227ab69), [`be4c717`](https://github.com/ecopages/ecopages/commit/be4c7175d57740d4d9747d9756805c928af37e33), [`3163124`](https://github.com/ecopages/ecopages/commit/3163124422c410cce2815374cdf70e44137d9f53), [`3eae52c`](https://github.com/ecopages/ecopages/commit/3eae52ce2220641d3fc1766c0e7ea6ba46aee483), [`85641c0`](https://github.com/ecopages/ecopages/commit/85641c049ff104026fff6bbbe3b7148b1802f88b), [`38f33f8`](https://github.com/ecopages/ecopages/commit/38f33f8bfa1aef3a80a3dec765eb47e53dd90e9e), [`a5dbfb8`](https://github.com/ecopages/ecopages/commit/a5dbfb8f66cfc69421284d78999e36db74a4c82e), [`1f026d9`](https://github.com/ecopages/ecopages/commit/1f026d9b58d4186f558bceae4e799802a460fd51), [`3add6c6`](https://github.com/ecopages/ecopages/commit/3add6c62678d8234ee1ca00542e93ce7630a236c), [`d4cf50d`](https://github.com/ecopages/ecopages/commit/d4cf50dd72245369834793313aefea9ae1b3a9b4)]:
    - @ecopages/core@0.9.0
    - @ecopages/mdx@0.9.0
    - @ecopages/file-system@0.9.0

## 0.8.0

### Patch Changes

- [#1176](https://github.com/ecopages/ecopages/pull/1176) [`749990e`](https://github.com/ecopages/ecopages/commit/749990ea8f40fdeedcaaf7719dfa6edf69554a32) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep a standalone script entry on its own JSX runtime in a build shared with React. A `.tsx` file another Integration owns, bundled as its own browser entry and imported by no React entry, fell through the foreign-JSX scan as a file it did not find, so React's override compiled it with the React runtime. A Radiant host in such a script then rendered `[object Object]` unless the file carried a `@jsxImportSource` pragma. A foreign entry file now stays with its owner. If a React island also imports such a file, the build now fails with a message that names it, since one module cannot compile two ways.
- Updated dependencies []:
    - @ecopages/core@0.8.0
    - @ecopages/mdx@0.8.0
    - @ecopages/file-system@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.7.1
    - @ecopages/file-system@0.7.1
    - @ecopages/mdx@0.7.1

## 0.7.0

### Minor Changes

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`f954560`](https://github.com/ecopages/ecopages/commit/f954560fb61f92da1ed68bc55a03987c64bcb14c) Thanks [@andeeplus](https://github.com/andeeplus)! - The React client-graph boundary now strips server-only `eco.page()` options from every module in the client graph, not only from files under `pages/` and `layouts/`. It also removes top-level code the browser module does not need when only those options used it or when it uses a stripped import. An exported name keeps its binding, set to `undefined`. Removed declarations lose their side effects, so code that must run in the browser belongs in a top-level statement of its own.

    Breaking: a browser build now fails when code the browser module needs still uses a binding whose import the boundary removes. That covers a Node built-in, a `.server` module, an `ecopages:content/*/server` module, or a named import outside the declared `pkg{name}` rules. Needed code means a top-level statement, the default export, a client root or an export a browser importer requests. The error names the binding, its import specifier and its `file:line:column`. Before, the build emitted a bundle that threw a `ReferenceError`.

- [#1137](https://github.com/ecopages/ecopages/pull/1137) [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require Node.js `^24.22.0 || >=26.0.0`, declared in `engines.node`. Node 24 releases before 24.22 and Node 25 are no longer supported, because older Node 24 releases report file deletions unreliably in the Linux recursive watcher. Upgrade Node.js before updating.

- [#1037](https://github.com/ecopages/ecopages/pull/1037) [`719419c`](https://github.com/ecopages/ecopages/commit/719419c1229af6ace2f8d747c25fa5be57d5c9c9) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` writes its emitted browser assets to one file, `dist/server/processed-assets.json`: each processed stylesheet and script file, and each script the app-wide browser build bundled, recorded once by dependency key with paths relative to the app root, plus the HTML module-script URLs. `dist/server/browser-client-manifest.json` is gone, and a script many routes share is recorded once instead of once per route. Any request whose scripts the build recorded links them, including params the build did not plan. Run `ecopages build` again before `ecopages start` with a build from an earlier version.

    React MDX scripts marked `lazy` and `ssr: true` are now bundled in the app-wide build, so they share chunks with the other component scripts.

    Breaking for Integration authors: a `collectPageBrowserGraphContribution` hook must not process component dependencies, because the production prebuild calls it before the app-wide build exists. Return the components in `components` and any other scripts in `bundledScripts`; core processes both when it resolves the Page Browser Graph and plans their scripts for the app-wide build. `prebuildProductionPageBrowserGraphsFromManifest` is renamed `restoreProductionPageBrowserGraphs`.

- [#1047](https://github.com/ecopages/ecopages/pull/1047) [`f6deeef`](https://github.com/ecopages/ecopages/commit/f6deeef6871846009748ad85e5ed95fc0f71890a) Thanks [@andeeplus](https://github.com/andeeplus)! - Accept plain layout functions. `eco.page({ layout })` takes an `eco.layout()` result or a plain function typed with `LayoutProps`; its CSS and component imports are discovered, so `eco.layout()` is only needed for browser `scripts`, `modules`, stylesheet attributes or an `integration` override. `@ecopages/react-router` persists layouts by function reference: a layout module has one URL in development and production, so pages that import a layout share one function and React keeps its state. React HMR refreshes a layout through the pages that import it instead of matching component identity.

    Breaking:

    - `layout` accepts only layout-shaped components. A component whose props lack `children`, such as an `eco.component()` that takes other props, is a type error; use `eco.layout()` or a function typed with `LayoutProps`. `EcoPageLayoutEntry` is now the normalized entry stored on page config, and `EcoPageLayoutEntrySpec` is the `{ component, props }` entry written in `eco.page()`. `eco.layout<E, P>()` takes the layout's props as an optional second type argument; extra props must be optional to be passed as `layout`.
    - A layout that renders without its `children` fails `ecopages build` with `Layout <name> (<file>) did not render its children`, in every Integration. A development request logs it as a warning; a production request returns the layout's HTML unchanged.
    - `@ecopages/react-router` no longer exports `clearLayoutCache`. With `persistLayouts: false`, layouts now remount on every page change.
    - Every Lit component, not only layouts: children passed to a component whose template has no children slot marker are now dropped instead of appended after its markup. Only a document shell (a template with `</html>`) without a marker still gets them before `</body>`.

- [#1067](https://github.com/ecopages/ecopages/pull/1067) [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd) Thanks [@andeeplus](https://github.com/andeeplus)! - A build copied or moved to another folder now starts and serves every page. Server modules and `processed-assets.json` hold no path of the machine that built them: component identity files, discovered stylesheets, imported views and content entries are written relative to the app root, and a package stylesheet by its package name, version and subpath, such as `some-lib@1.2.0/css/style.css`, resolved at load from the folder of the module that imports it, so another store layout or a linked workspace package's own dependency keeps working too. Node-module scripts are keyed by package path the same way. React page, island and lazy entries key their generated text with the files they import written relative to the app root, and no build plugin `cacheKey` holds an absolute path.

    `processed-assets.json` moves to version 4; run `ecopages build` again before `ecopages start`. For Integration and plugin authors: `identity.file` is root-relative; a package stylesheet's `fromPackage` is its package path (`some-lib@1.2.0/css/style.css`) instead of `true`; `collectComponentConfigFilePaths` now requires its options, with `rootDir`; `createViewReference` keeps a relative path and resolves it against the app root at render instead of the working directory; `@ecopages/core/build` exports `toRootRelativePath`; and a plugin `cacheKey` must not contain an absolute path.

    Under Node, `ecopages start` of a workspace app whose PostCSS processor is linked from source no longer fails to load `postcss-import`.

- [#1063](https://github.com/ecopages/ecopages/pull/1063) [`a13ca81`](https://github.com/ecopages/ecopages/commit/a13ca81cfa488ab9fe65830ccc2329cbb6a0c8a9) Thanks [@andeeplus](https://github.com/andeeplus)! - React, React DOM, the React router and `@ecopages/react/layout-compose` now load as ordinary packages of the browser graph. Production bundles them into the app-wide build, so they are content-hashed chunks served `immutable` instead of fixed `/assets/vendors/` URLs revalidated on every load, and a page loads one copy of React whether it hydrates a Page, islands or both. `ecopages dev` serves each from its one vendor URL, and imports of a CommonJS vendor such as React get the interop the production build applies: named imports read `module.exports`, `default` is `module.exports.default` when the module sets `__esModule` and `module.exports` otherwise, and `import()` resolves to the same namespace. Browser builds now define `process.env.NODE_ENV` from the current Node environment.

    Breaking changes:

    - `ReactRouterAdapter.bundle` is replaced by `importPath`, the package of the router's browser entry: `{ name, importPath: '@my/router/browser', components, getRouterProps }`. `ecoRouter()` already returns the new shape.
    - `IntegrationPluginConfig.browserRuntimeManifest`, `AppBuildManifest.browserRuntimeManifest`, the browser runtime manifest and plugin exports of `@ecopages/core/build` (`createBrowserRuntimeManifest`, `createBrowserRuntimePlugin`, `getBrowserRuntimeSpecifierMap` and related types), and `buildBrowserRuntimeAssetUrl`, `createBrowserRuntimeScriptAsset` and `createBrowserRuntimeModuleAsset` from `@ecopages/core/integration` are removed. A browser package an Integration's generated scripts import needs no declaration; import it by name.
    - The `runtime` asset package role and `DevTransformBundleContributor.getRuntimeSpecifierMap` are removed. A contributor can declare the packages its generated modules import with `getVendorEntries`.
    - `IHmrManager` gains a required `rewriteModuleImports(code, importerPath)`, which rewrites the imports of an unbundled module script the way the dev transform rewrites a module. A custom HMR manager must implement it.
    - `@ecopages/react/runtime/use-sync-external-store-with-selector` is removed; `use-sync-external-store/shim/with-selector` resolves as a normal package.

- [#1060](https://github.com/ecopages/ecopages/pull/1060) [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa) Thanks [@andeeplus](https://github.com/andeeplus)! - Pages declare their data only through the `staticPaths`, `staticProps` and `metadata` options of `eco.page({ ... })`. Core no longer reads the module-level `getStaticPaths`, `getStaticProps` and `getMetadata` exports, and `eco.staticPaths()`, `eco.staticProps()` and `eco.metadata()` are removed. A page module that still exports one of them fails in `ecopages dev` and `ecopages build` with an error that names the file and points to the `migrate-to-eco-page` codemod, which now also migrates `export function` declarations, export lists, the removed wrappers and pages that already call `eco.page()`. MDX pages keep their `getMetadata` export, since they cannot call `eco.page()`. The React client-graph boundary no longer special-cases the legacy exports.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`e63b4af`](https://github.com/ecopages/ecopages/commit/e63b4afa476ecb4509f2310c1573202ac72f3427) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the `runtimeModules` option of `reactPlugin()`. A package that several Pages, Layouts or islands import is now one browser module without configuration: production builds every browser entry in one app-wide build, and development serves each package from one vendor URL. Delete `runtimeModules` from your config; the packages it listed stay shared.

- [#1039](https://github.com/ecopages/ecopages/pull/1039) [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` from a complete build no longer plans routes at boot: it restores the asset ledger, seals it, and serves every Page, explicit view (`ctx.render`) and error page from what `ecopages build` recorded. Boot runs no route data hook and does not grow with the number of routes. A request compiles and writes nothing; a dependency the build did not record fails with "Run `ecopages build` again". A start from the source tree restores no ledger, so it never serves outputs older than its sources.

    To make that complete, `ecopages build` now records every dependency it processes, content scripts and stylesheets included, plans the views the server entry imports, bundles a hydrated React Page without the router in the app-wide build, and processes each planned route's dependencies before it writes the ledger. Static export renders each Page with the preparation its plan made, so data hooks still run once per Page, and a route instance that fails to plan fails the build unless the build keeps going past page failures (a route template or an imported view, planned without request props, logs a warning instead). Under a sealed start, a `cache: 'dynamic'` Page whose dependencies appear only at render time, or depend on per-request props, fails with "Run `ecopages build` again" instead of compiling. `processed-assets.json` is now version 3 and no longer lists route instances; run `ecopages build` again before `ecopages start`.

    The Lit static-render worker restores the ledger of the build it renders for, so an earlier build in the configured `distDir` no longer breaks Lit Pages.

    Breaking for Integration authors: `restoreProductionPageBrowserGraphs` from `@ecopages/core/build` is now `restoreProductionBrowserBuild(appConfig, { seal })`; `IntegrationRenderer.buildGroupedGraphBuildPlan` and `prebuildProductionPageBrowserGraph` are replaced by `planProductionRoutes`, which returns the plan, a `prepare` step and each instance's preparation, and `execute` accepts that preparation; `resolvePageBrowserGraphForFile` and `resolvePageBrowserGraphForRoute` are removed. A `collectPageBrowserGraphContribution` hook now returns a `PageBrowserGraphDeclaration`, which has no `assets`. A `prepareAssetDependencies` hook should return new dependency objects named from their own content, so every batch keys a script the same. `loadEcoPagesConfig` accepts `directories` to replace the configured `distDir` and `workDir`.

### Patch Changes

- [#1066](https://github.com/ecopages/ecopages/pull/1066) [`43c3a42`](https://github.com/ecopages/ecopages/commit/43c3a42dad0f1d6899f4e87fc54f3cd6694a6cc7) Thanks [@andeeplus](https://github.com/andeeplus)! - Resolve each bare import in `ecopages dev` from the module that imports it, as Node and the production build do. A dependency that only an integration package declares, such as `@lit-labs/ssr-client` for `@ecopages/lit`, now resolves under pnpm's strict layout, so Lit pages hydrate in development with a fresh cache. Two installed versions of one package get two vendor URLs; importers that resolve a package to the same file still share one URL. A package install during the session now moves each importer to the file it reaches. When one package resolves to more than one installed copy, such as a second React from a pnpm peer variant, `ecopages dev` logs a warning naming each copy and the directories that import it.

    **Breaking:** `DevTransformBundleContributor.getVendorEntries()` returns `{ resolveFrom, specifiers }` (`DevTransformVendorEntries`) instead of a list of specifiers. `resolveFrom` is a directory inside the contributing package, such as `import.meta.dirname` of the contributor's module, and the specifiers resolve from it. To migrate, return `{ resolveFrom: import.meta.dirname, specifiers: [...] }`.

- [#1119](https://github.com/ecopages/ecopages/pull/1119) [`e3cabca`](https://github.com/ecopages/ecopages/commit/e3cabcaf9033acf1f3fa924842dd9ce7a1ce0ee4) Thanks [@andeeplus](https://github.com/andeeplus)! - Fixed a hot update of a React Page without a router: a Foreign Child such as a Lit Component whose props changed no longer renders empty, and a hydrated Lit element keeps its server render instead of rendering again on the client.

- [#1122](https://github.com/ecopages/ecopages/pull/1122) [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449) Thanks [@andeeplus](https://github.com/andeeplus)! - Discover the extensions the stylesheet Processor declares in MDX documents. An `.mdx` page that writes `import './card.scss'` now links the processed stylesheet when the registered Processor declares `*.scss`, as a `.tsx` page already did. `createMdxLoaderPlugin` of `@ecopages/mdx/core` takes the app's stylesheet kinds as `stylesheets`; build them with the new `getStylesheetKinds` of `@ecopages/core/integration`. A side-effect import of a package file with a declared non-`.css` extension, such as `some-lib/theme.scss`, now fails the build naming the importer and the file, because packages must ship built CSS.

- [#1061](https://github.com/ecopages/ecopages/pull/1061) [`2608e0a`](https://github.com/ecopages/ecopages/commit/2608e0ad83cb684711579703983306da779cf6cb) Thanks [@andeeplus](https://github.com/andeeplus)! - Each `EcoBuildPlugin` handler now runs as its own Rolldown plugin with a native filter, so Rolldown does the matching, the first-wins resolve and load, the transform source-map chaining and the plugin names in errors.

    Breaking changes to the build plugin contract:

    - Namespaces are removed: `onResolve` and `onLoad` take no `namespace` option, their callbacks get no `namespace` argument, and an `onResolve` result has no `namespace` field. Return a path starting with `\0` for a virtual module, or use `build.module(specifier, callback)`, which now resolves to `\0<specifier>`.
    - The `kind` argument of `onResolve` and the `EcoBuildImportKind` type are removed.
    - `parseCollectionSpecifier()` no longer accepts the namespace-split `content/<collection>` form; pass the full `ecopages:content/<collection>` specifier.
    - The `object` loader and the `exports` field of an `onLoad` result are removed. Return `{ contents: \`export default ${JSON.stringify(value)};\`, loader: 'js' }` instead.
    - `BuildSuccess.loadedInputs` and `loadedInputsByModule` are removed. A file a plugin read joins `dependencyGraph.entrypoints` when the plugin declares it with the new `build.addWatchFile(path)`, called inside an `onLoad` or `transform` callback.

    `onResolve`, `onLoad` and `transform` accept an optional native `exclude` pattern, and `build.resolve(specifier, importer)` resolves a specifier the way the build does from inside an `onLoad` or `transform` callback. A `transform` filter is tested against the module id with its query and hash stripped, so `/\.ts$/` matches `page.ts?v=1`, and a module id with `:` in its query is now transformed. The React client-graph boundary registers one handler per build, skips `node_modules` natively, parses each module once, declares the files it inlines so editing one rebuilds the module in development, and prunes a shared module the same way whichever importer loads first.

- [#1071](https://github.com/ecopages/ecopages/pull/1071) [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/file-system/path`, path operations that always return forward slashes, with converters from native paths and `file:` URLs. `fileSystem.realpath`, `glob`, `readdir`, `readlink`, `mkdtemp` and watcher events now return paths in that form on Windows.

    Ecopages now holds every path in that form, so on Windows paths no longer leak backslashes into URLs, cache keys and generated imports, and a separator difference no longer breaks a path comparison. On Windows, resolved config paths (`rootDir` and `absolutePaths.*`) and the paths build plugins receive in `onResolve`, `onLoad` and `transform` are now forward-slash paths such as `D:/app/src/page.tsx`. A server build with `preserveModules` also names a module on another drive than its root instead of failing.

- [#1044](https://github.com/ecopages/ecopages/pull/1044) [`98115a8`](https://github.com/ecopages/ecopages/commit/98115a8c7cabd1c494f27c712a9a11de23a9cd7e) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `EcoBuildPlugin.bundleGroupKey`. Browser entries now share a build whenever `define`, `minify`, `treeshaking` and plugin exclusions match, whatever plugins they declare, so the key no longer changes anything; delete it from your plugins. Each plugin of a shared build applies to every module its filters match, so a module compiles the same way whichever entry imports it.

    In a production build shared with other Integrations, React compiles a file another JSX Integration owns with React's JSX runtime only when React's islands or Pages import it. A file only another Integration's browser entries import keeps its own runtime, and a file both import fails the build with the file and both Integrations named.

- [#1134](https://github.com/ecopages/ecopages/pull/1134) [`6b73375`](https://github.com/ecopages/ecopages/commit/6b73375c7acdedad3c0b5e0d0ddc8098dfdc1e7a) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a direct HMR update of a React Page rendering with the old props. The props (and the module URL, when the page data carries one) now come from the document the update fetched, so a changed `staticProps` result reaches the React tree and its foreign Components. A foreign Component boundary with no server HTML now warns once per key outside production, naming the Component file.

    Fix a hydrating React Page without a router hydrating with empty props: its document now carries `__ECO_PAGE_DATA__`, which a router's Html shell used to be the only source of.

- [#1126](https://github.com/ecopages/ecopages/pull/1126) [`a91d95f`](https://github.com/ecopages/ecopages/commit/a91d95f0a4d058a3da443f4044d3bd7542a7c242) Thanks [@andeeplus](https://github.com/andeeplus)! - Internal fix: a Component another Integration owns no longer renders as a React element when its own Integration's browser code calls it on a page that also has a React Island. React now swaps the boundary in when it builds its own modules, and the browser `eco.component` factory renders inline for every caller. Nothing changes for how Components are written or imported.

- [#1099](https://github.com/ecopages/ecopages/pull/1099) [`4499261`](https://github.com/ecopages/ecopages/commit/449926197fa2bc41e7e4b180c5c4a491d89a7cea) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a hydrated React Page or Island that renders a Component another Integration owns, such as a Lit Component imported into React MDX. React now keeps that Component's server HTML in an `<eco-foreign-subtree>` element instead of calling its `render` in the browser, which crashed hydration ("Objects are not valid as a React child"). A Lit element keeps its declarative shadow root and stays interactive, also after a React router navigation and an HMR update. In a tree that hydrates, React wraps each Foreign Subtree in the body in this `display:contents` element, so CSS that targets the foreign element as a direct child must account for it.

- [#1132](https://github.com/ecopages/ecopages/pull/1132) [`855fd8c`](https://github.com/ecopages/ecopages/commit/855fd8ca569b62f8619d3a7b4c174bb596a343b8) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix the foreign Eco Component import rewrite wrapping bindings that are not values. A type imported without the `type` keyword no longer fails the build, an unused foreign import is tree-shaken again, and a React-only name of a barrel that also `export *`s a foreign module is left untouched.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`23adabc`](https://github.com/ecopages/ecopages/commit/23adabc6597455a4de6e6e41b4dfd57d6d3cf76f) Thanks [@andeeplus](https://github.com/andeeplus)! - Build MDX and TSX Pages in one production browser build group, so a Layout or module they share is loaded and evaluated once when the browser router navigates between them.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`2edfe0d`](https://github.com/ecopages/ecopages/commit/2edfe0d17f266748097dce59f9ec4d966c6b9f1a) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages start` exiting at boot for a React app with an island. The island and Page hydration lifecycles now ship as `@ecopages/react/island-hydration` and `@ecopages/react/page-hydration`, so the bundled production server no longer compiles them from the package source.

- [#1110](https://github.com/ecopages/ecopages/pull/1110) [`a8cb035`](https://github.com/ecopages/ecopages/commit/a8cb0355a62aa5d7e46bcaaef4d33055355ef1d6) Thanks [@andeeplus](https://github.com/andeeplus)! - A React router navigation into a Page with a Lit Component now hydrates the element's server-rendered shadow root. Before, the navigation did not load Lit's hydration support before the Page module, which imports `lit-element`, so the element rendered itself on the client and Chrome logged "Found declarative shadowrootmode attribute on a template". The router now loads the next document's global scripts, Lit's hydration support among them, before it imports the Page module, and the React boundary of a Foreign Subtree inserts its server HTML with `setHTMLUnsafe()`, which keeps declarative shadow roots.

    An Integration's global scripts are now tagged with `data-eco-global-script` in the page head, and `@ecopages/core/client` exports `loadNavigationGlobalScripts()` for a router that needs them in place before it imports a Page.

- [#1115](https://github.com/ecopages/ecopages/pull/1115) [`6ab279d`](https://github.com/ecopages/ecopages/commit/6ab279d3a5bd036960569a2bc9a0ed846dd0d03d) Thanks [@andeeplus](https://github.com/andeeplus)! - Scope React's Foreign Subtree boundary to the trees that hydrate. React wraps a Component another Integration owns in `<eco-foreign-subtree>` only in a hydrating React Page or a React Island that gets an Island Host, so a foreign `<tr>`, `<td>` or `<option>` in a React tree that never hydrates stays in its table or select and child-combinator CSS no longer sees an extra element.
- Updated dependencies [[`0711bb7`](https://github.com/ecopages/ecopages/commit/0711bb77bdc1c7af2df3ce363e1a5083f1c30565), [`abb8396`](https://github.com/ecopages/ecopages/commit/abb8396523f41fc62969e0f3f0cce0880f2dc88a), [`171663f`](https://github.com/ecopages/ecopages/commit/171663fca1b0e171478d0677b0ec71f7e3d53000), [`604d6b6`](https://github.com/ecopages/ecopages/commit/604d6b6117e0225edf583c8575d9022fb0247350), [`80fd65e`](https://github.com/ecopages/ecopages/commit/80fd65ee261384646ee59b7686df52cd74ba8992), [`4773d85`](https://github.com/ecopages/ecopages/commit/4773d8583d2ef74f795ddf2c7f045be339c90b2d), [`ecaf79f`](https://github.com/ecopages/ecopages/commit/ecaf79f2f0bf6dd9892e517d244c0afff8127ff6), [`9957081`](https://github.com/ecopages/ecopages/commit/9957081efba5a8fb98abedc2e31d2fc990b7809b), [`014087b`](https://github.com/ecopages/ecopages/commit/014087bb4149841fbdde98d0e0751aef2680040b), [`57c8af2`](https://github.com/ecopages/ecopages/commit/57c8af26ec775fa886c8bc3553a7741ce27d4d98), [`423a59b`](https://github.com/ecopages/ecopages/commit/423a59bbb66dc8c5aba5f33acdc62430d88df189), [`5afc28d`](https://github.com/ecopages/ecopages/commit/5afc28df3bb7f45f15950e53daf0f969229b0ab4), [`f26326d`](https://github.com/ecopages/ecopages/commit/f26326dbd1aaa44fbde18047ea321caf9921330e), [`66fde2f`](https://github.com/ecopages/ecopages/commit/66fde2fde0e6893e07cdc408f4e3e96f4a5fbd7a), [`43c3a42`](https://github.com/ecopages/ecopages/commit/43c3a42dad0f1d6899f4e87fc54f3cd6694a6cc7), [`f5ec852`](https://github.com/ecopages/ecopages/commit/f5ec852827eaaa8fca00c74b35192822ce1af145), [`90cb9ea`](https://github.com/ecopages/ecopages/commit/90cb9eaa22f847c5860748b0654f1b1b05530731), [`5e56009`](https://github.com/ecopages/ecopages/commit/5e56009967d6e84b57f03856da45b3feff1e85ad), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`883a20c`](https://github.com/ecopages/ecopages/commit/883a20cd8320e5e23c35b46320f02d990e2ecc70), [`f3fdb55`](https://github.com/ecopages/ecopages/commit/f3fdb55f7b061b3624aa66778e7b2d2042faab65), [`f887c63`](https://github.com/ecopages/ecopages/commit/f887c6394398d7580190ace4218661ba6bbd7022), [`58f59ab`](https://github.com/ecopages/ecopages/commit/58f59ab2b4caa8388439aba2a433ca7a80f50d10), [`af37fe8`](https://github.com/ecopages/ecopages/commit/af37fe8bc0faf3d632ef328b13c8b376a22105b8), [`bdd5c06`](https://github.com/ecopages/ecopages/commit/bdd5c06d404a8d58e5776508a8d7c6b3511443f1), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`efa15e8`](https://github.com/ecopages/ecopages/commit/efa15e8f5aab9479c7aa86dd3118b4b6ee43eb8b), [`f74dd62`](https://github.com/ecopages/ecopages/commit/f74dd62fb0a714ddf398b9683e4113b6466e3e9d), [`a0c9373`](https://github.com/ecopages/ecopages/commit/a0c9373acab41b6c75a245e4530e5fb21708b449), [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449), [`cf135b1`](https://github.com/ecopages/ecopages/commit/cf135b1a02e5bc61b4e297a84d7435fd3304396c), [`2608e0a`](https://github.com/ecopages/ecopages/commit/2608e0ad83cb684711579703983306da779cf6cb), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`719419c`](https://github.com/ecopages/ecopages/commit/719419c1229af6ace2f8d747c25fa5be57d5c9c9), [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2), [`e0e8cb6`](https://github.com/ecopages/ecopages/commit/e0e8cb646a282055bad038c2fed98ede3f0d478c), [`121be12`](https://github.com/ecopages/ecopages/commit/121be12940d6c3e68c602178b6f4e4a9c1756ba9), [`f14c921`](https://github.com/ecopages/ecopages/commit/f14c9213b440f535e0261810440911921671bb35), [`0a0e9cd`](https://github.com/ecopages/ecopages/commit/0a0e9cdeff94077bf63d20678db3dd54c195b221), [`3573a51`](https://github.com/ecopages/ecopages/commit/3573a51150f36202228b6982bc0506f2b0168858), [`631d8de`](https://github.com/ecopages/ecopages/commit/631d8de32a3f46ea4d36a87c1015295895c53baf), [`b8d7d41`](https://github.com/ecopages/ecopages/commit/b8d7d418befab0cba03dffc34cb4f2b815bc0803), [`f6deeef`](https://github.com/ecopages/ecopages/commit/f6deeef6871846009748ad85e5ed95fc0f71890a), [`823234c`](https://github.com/ecopages/ecopages/commit/823234cf54364d857b6844a12ac74ad15c08d368), [`98115a8`](https://github.com/ecopages/ecopages/commit/98115a8c7cabd1c494f27c712a9a11de23a9cd7e), [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd), [`3e17c88`](https://github.com/ecopages/ecopages/commit/3e17c88cea628005d1db0e69f5d3545db983962e), [`a918f0c`](https://github.com/ecopages/ecopages/commit/a918f0c46eebb59d80e3e8eea4c7d684edd64770), [`c9cd54a`](https://github.com/ecopages/ecopages/commit/c9cd54ab0554239ea55dea3395c263067fa2f5f5), [`a91d95f`](https://github.com/ecopages/ecopages/commit/a91d95f0a4d058a3da443f4044d3bd7542a7c242), [`4499261`](https://github.com/ecopages/ecopages/commit/449926197fa2bc41e7e4b180c5c4a491d89a7cea), [`a13ca81`](https://github.com/ecopages/ecopages/commit/a13ca81cfa488ab9fe65830ccc2329cbb6a0c8a9), [`57f6c2a`](https://github.com/ecopages/ecopages/commit/57f6c2a262ab0b1b01d41f9e557ea0581d09f4cf), [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa), [`bbb8bdd`](https://github.com/ecopages/ecopages/commit/bbb8bdd3a740df1fe4fd3af6331ecf482f6f5ab6), [`a8cb035`](https://github.com/ecopages/ecopages/commit/a8cb0355a62aa5d7e46bcaaef4d33055355ef1d6), [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6), [`a80bb61`](https://github.com/ecopages/ecopages/commit/a80bb61aabae07909a96fc67e42cb3c81ae18549), [`378442a`](https://github.com/ecopages/ecopages/commit/378442a0666b6a8a5a587f7791706a10ea4c0e35), [`c904fb2`](https://github.com/ecopages/ecopages/commit/c904fb207ffcd8cb14c6127264cb5fb7ebc48979), [`2f09819`](https://github.com/ecopages/ecopages/commit/2f098197dc4cdc5e20ba92c97130630c200280f3), [`a1306ca`](https://github.com/ecopages/ecopages/commit/a1306cab979d7974d04722877b6406af30cb1cc9), [`59b51d2`](https://github.com/ecopages/ecopages/commit/59b51d269019d8ee7db74686ace6fab11b0d373f), [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26), [`b5d5a82`](https://github.com/ecopages/ecopages/commit/b5d5a8225577ceda27bd78befac6421e7d89ac45), [`8cda72b`](https://github.com/ecopages/ecopages/commit/8cda72bb22410679b850924eccd7230d9b1fcfda), [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a), [`c060354`](https://github.com/ecopages/ecopages/commit/c060354edb128cd9c76959f61f7259715a21e4ee), [`71b8166`](https://github.com/ecopages/ecopages/commit/71b81664c98516027522afe5285697b3eaccc966), [`a038b9b`](https://github.com/ecopages/ecopages/commit/a038b9b3845fc1b7644fe5c3b468cf7b162b68b9)]:
    - @ecopages/core@0.7.0
    - @ecopages/mdx@0.7.0
    - @ecopages/file-system@0.7.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`e5c1162`](https://github.com/ecopages/ecopages/commit/e5c1162e3dd59d624d8ef72d9f4152e0b664c2e0), [`c3ba059`](https://github.com/ecopages/ecopages/commit/c3ba0598653139c9cde15bcb6164847017ba5009)]:
    - @ecopages/core@0.6.1
    - @ecopages/mdx@0.6.1
    - @ecopages/file-system@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies [[`a059041`](https://github.com/ecopages/ecopages/commit/a0590417e2e9909eecd0db7873597965aded52c8), [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8), [`9652bc3`](https://github.com/ecopages/ecopages/commit/9652bc34afb2f092360bfd57c68350419ff29cd7), [`0d8d251`](https://github.com/ecopages/ecopages/commit/0d8d251dd38991277e454dcdddd6f9faf5b3ef98), [`e8e4344`](https://github.com/ecopages/ecopages/commit/e8e4344aaf001403b77aa9a4946ff9e9ea20c748), [`3b74da3`](https://github.com/ecopages/ecopages/commit/3b74da3e25f64004e1098e25b1ca5ad63ace5e7a), [`0a9c069`](https://github.com/ecopages/ecopages/commit/0a9c0692dee75708854b20d0bad19c7b671bc2b1), [`a79e6f9`](https://github.com/ecopages/ecopages/commit/a79e6f9ed70e135f489ba4d728af7b52f62ff738), [`b5f1c8b`](https://github.com/ecopages/ecopages/commit/b5f1c8bdd7d466783f0df9e2ca145fa89636aba9), [`cfd553a`](https://github.com/ecopages/ecopages/commit/cfd553a4faa19c494c8c39d28e86d3b841d5eb93), [`73e4a03`](https://github.com/ecopages/ecopages/commit/73e4a03df266f1272882a90f0a60fe15e85996f4), [`253b702`](https://github.com/ecopages/ecopages/commit/253b702a7622e69af6b6d5c19ea92a2de5358ba0), [`40c661d`](https://github.com/ecopages/ecopages/commit/40c661d3841d3117a261efc181fb9af4ba63707e), [`ea0d42d`](https://github.com/ecopages/ecopages/commit/ea0d42d4eb0368bfd2d93e5bb5e8a706d32eaa95), [`fbacb7c`](https://github.com/ecopages/ecopages/commit/fbacb7cd1a9d73c13776fa570d1fe53b84cd2d96), [`2d92e9f`](https://github.com/ecopages/ecopages/commit/2d92e9f9c81f5f993ea8b7f61342365f0aafa7d8), [`6b8b8ac`](https://github.com/ecopages/ecopages/commit/6b8b8acf46f0853930aeb25370bce38674ef623e)]:
    - @ecopages/core@0.6.0
    - @ecopages/file-system@0.6.0
    - @ecopages/mdx@0.6.0

## 0.5.0

### Minor Changes

- [#888](https://github.com/ecopages/ecopages/pull/888) [`c143a6e`](https://github.com/ecopages/ecopages/commit/c143a6e3a6c039954c9d094ededb27034c1bddc7) Thanks [@andeeplus](https://github.com/andeeplus)! - Route render errors are wrapped only by core, as `Error rendering page`, keeping the original error as `cause` and passing an `HttpError` through. React no longer prefixes `Failed to render component`; Ecopages JSX no longer prefixes `Error rendering component`.

- [#887](https://github.com/ecopages/ecopages/pull/887) [`09da5cf`](https://github.com/ecopages/ecopages/commit/09da5cf45c20d5cb155c13123f396e98fd4d9d1c) Thanks [@andeeplus](https://github.com/andeeplus)! - A page's stylesheets and scripts are now collected once, before the page renders, from the Dependencies of every component the route declares and from the Page's `dependencies`. Rendering no longer adds assets.

    **Breaking for apps:** a Foreign Child the route never declares now renders in production without its stylesheets and scripts; a development render fails for it when its parent has a declared Foreign Child descendant. To migrate, import the component statically from the module that declares it with `eco.component()`, list it in its parent's `dependencies.components`, or return it in `components` from the Page's `dependencies` function.

    **Breaking for Integration authors:**

    - `ComponentRenderResult` no longer has `assets`. A `renderComponent` hook returns the component's HTML, `canAttachAttributes`, `integrationName` and optional `rootAttributes`; declare the component's files in its Dependencies instead of returning them.
    - `DocumentShellComposeChildrenResult` is now `{ children }`, and `DocumentShellComposeChildrenContext` no longer has `primaryRender`.
    - `PageClientBrowserAssets` no longer has `islandRenderAssetsByFile`, and `PageClientBuildEntry` no longer has `islandFile`; a `buildIslandClientAssets` hook returns its island and lazy-entry assets in `processedAssets` only.
    - The hook factory no longer receives `resolveComponentDependencies()`.
    - `@ecopages/core/integration` no longer exports `mergePageBrowserGraph()`; the page package is final once prepared, so there is nothing to merge a page browser graph into.
    - For `IntegrationRenderer` subclasses: `appendProcessedDependencies()`, `getActiveIslandRenderAssets()` and `collectIslandRenderAssets()` are removed, as are `dedupeProcessedAssets()`, `injectPageAssets()` and `applyAttributesToFirstBodyElement()` on `this.htmlTransformer`, `resolveQueuedForeignSubtrees()` resolves to the HTML string, and `transformRouteResponse()` reads the page package from its render options instead of a separate argument.

- [#896](https://github.com/ecopages/ecopages/pull/896) [`3f9ec27`](https://github.com/ecopages/ecopages/commit/3f9ec275f1b1c3f2c7812dd31c4592bf5d69e2d6) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep one lazy collection lookup per collection across Page HMR, so a loaded entry renders again without the Suspense fallback. An edited MDX file re-renders that entry without a document reload. The `/component` loader now carries its collection name as `loadComponent.collection`.

- [#895](https://github.com/ecopages/ecopages/pull/895) [`b43860d`](https://github.com/ecopages/ecopages/commit/b43860d973792b3161d0ca0c0f3c8b0ef6caea67) Thanks [@andeeplus](https://github.com/andeeplus)! - Put the server HTML back when the React Page root fails on the first-loaded Page, such as a `React.lazy` chunk that fails to load while the Page hydrates. React tears the root down and would leave the body empty; the restored Page is readable but no longer interactive, the chunk is not retried, and in development the next edit to the Page reloads the document. This covers any uncaught error on that Page until it re-renders or the router has navigated. A Page-level error boundary around the entry still catches first and shows its fallback. The component stack of the uncaught error is logged.

- [#883](https://github.com/ecopages/ecopages/pull/883) [`63fee34`](https://github.com/ecopages/ecopages/commit/63fee34629467ff52a97f6d06a921feafe6d34a1) Thanks [@andeeplus](https://github.com/andeeplus)! - Render collection MDX in a hydratable React Page through `React.lazy`. `createLazyCollectionComponents(loadComponent)` from `@ecopages/react/lazy-collection-components` returns one lazy component per slug; the Page reads `const Content = posts.get(slug)` and renders `<Content />` inside a `<Suspense>` boundary. The server sends the MDX in the HTML, hydration keeps it, and a client navigation to another entry keeps the current Page on screen until the next entry has loaded. An edited MDX file in development updates the Page without a full reload.

    Breaking: `createCollectionComponentCache()` and the `@ecopages/react/collection-component-cache` export are removed, and so is the Page `preload` export. Hydration, HMR and `@ecopages/react-router` no longer call it.

    `@ecopages/react-router` now falls back to a full navigation to the destination URL when rendering the Page throws after a client navigation, such as when a `React.lazy` chunk fails to load, instead of leaving the document empty. It does not reload for an error while the first Page hydrates.

    To migrate a collection Page: replace `createCollectionComponentCache(loadComponent)` with `createLazyCollectionComponents(loadComponent)`, delete the `preload` export and the `posts.prime(...)` call in `staticProps`, drop the `getComponent` import from `/server` if nothing else uses it, and wrap `<Content />` in a `<Suspense>` boundary that stays at a fixed place in the Page. Load anything else a Page needs before render in `staticProps`.

- [#890](https://github.com/ecopages/ecopages/pull/890) [`82191bb`](https://github.com/ecopages/ecopages/commit/82191bb9b5ff9b00de23b3a37f0b14a032b123c1) Thanks [@andeeplus](https://github.com/andeeplus)! - Fail the React server render when a Suspense boundary renders a `precedence` stylesheet. React moves that boundary out of line; declare the stylesheet as a Dependency instead.

- [#889](https://github.com/ecopages/ecopages/pull/889) [`314cf32`](https://github.com/ecopages/ecopages/commit/314cf3212de36e4f4febf50cd75cbe4121e36af2) Thanks [@andeeplus](https://github.com/andeeplus)! - Server rendering stops waiting for Suspense after 10 seconds by default, one limit for the whole Page render. Unfinished boundaries stay in their fallback for the browser to retry, the rest of the Page is served, and one warning names the Page. A tree still waiting outside every boundary when the limit fires fails the render instead of serving an empty page. Pass `reactPlugin({ renderTimeoutMs })` to change the limit, a whole number of milliseconds from 1 to 2147483647.

- [#873](https://github.com/ecopages/ecopages/pull/873) [`b26117e`](https://github.com/ecopages/ecopages/commit/b26117e41f49f34c0437bf322d975e1023f2008e) Thanks [@andeeplus](https://github.com/andeeplus)! - Wait for `<Suspense>` on the server. React Pages, Layouts and Island Hosts now render a `React.lazy()` component, or any other suspending child, into the HTML instead of its fallback, so `React.lazy()` and `<Suspense>` can be used in `eco.page()` and `eco.layout()` trees. The response is still one complete document; it is not streamed.

    A component that throws, or a `React.lazy()` import that rejects, inside a `<Suspense>` boundary still serves that boundary's fallback and the browser retries it. React now also logs the error on the server.

### Patch Changes

- Updated dependencies [[`febb034`](https://github.com/ecopages/ecopages/commit/febb0347326a0a985c8c1ede038cd325810723f6), [`c143a6e`](https://github.com/ecopages/ecopages/commit/c143a6e3a6c039954c9d094ededb27034c1bddc7), [`d551580`](https://github.com/ecopages/ecopages/commit/d55158002bf16b02057eb8b434d60a34a0dd1149), [`bf42314`](https://github.com/ecopages/ecopages/commit/bf42314d5369348a99cae49ebb0680505c0fe3d4), [`7a2649d`](https://github.com/ecopages/ecopages/commit/7a2649ddf4500f6c9b205ad68b3fb89cd79ba789), [`fbc00ac`](https://github.com/ecopages/ecopages/commit/fbc00ac4c2d4fdbd856f1fd3bb0d4f4d3ed90f77), [`09da5cf`](https://github.com/ecopages/ecopages/commit/09da5cf45c20d5cb155c13123f396e98fd4d9d1c), [`92c017e`](https://github.com/ecopages/ecopages/commit/92c017ea24cf86d56c315e0cc56f1b9fef228115)]:
    - @ecopages/core@0.5.0
    - @ecopages/mdx@0.5.0
    - @ecopages/file-system@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [[`711ae17`](https://github.com/ecopages/ecopages/commit/711ae174bab888f316d7de402174f95620558859), [`fd88c3a`](https://github.com/ecopages/ecopages/commit/fd88c3ab8a07a4c7248b6fbcd8d35a71cb176ac1), [`43e3d43`](https://github.com/ecopages/ecopages/commit/43e3d43d43e5fd585231c84f0f2c2690a2047ad4), [`4e4c1c4`](https://github.com/ecopages/ecopages/commit/4e4c1c4a6a55a0b4005e727274b8eb32665e7a5a), [`2db3a30`](https://github.com/ecopages/ecopages/commit/2db3a30bc9666b2896d30be3ec623602d2d488ea), [`9370261`](https://github.com/ecopages/ecopages/commit/9370261c7e68b321b6ccad5feec57e2b1a276857)]:
    - @ecopages/core@0.4.0
    - @ecopages/mdx@0.4.0
    - @ecopages/file-system@0.4.0

## 0.3.2

### Patch Changes

- [#824](https://github.com/ecopages/ecopages/pull/824) [`c9e99d6`](https://github.com/ecopages/ecopages/commit/c9e99d6dd7caf30bc39549b3b037fbb247041c93) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix four development and lifecycle edge cases:

    - Calling `stop()`, then `start()`, then `stop()` again before the first stop finishes now leaves nothing running. Before, the queued `start()` brought the server back after the last `stop()` had resolved.
    - In preview mode, the `start()` callback no longer runs, and the server-running notice is no longer logged, when `stop()` is called while the static build is still running.
    - Editing a file that declares several React islands now hot-updates all of them, not only the last one. When an edit renames an island's declaration so the updated module no longer exports it, the page reloads instead of rendering another export of the file in its place.
    - A build error from a script change now stays visible when the same save reloads the page: the browser shows it again after the reload, and on every later page load until the file is fixed. The error is sent once instead of twice.

    Correction to 0.3.1: that release removed `IHmrManager.handleFileChange` and the `graphIdentities` fields from the integration contract, although it shipped as a patch. Integrations that implement or call them must adapt: call `handleFileChanges()` with a one-item list, and stop reading or setting `graphIdentities`.

- Updated dependencies [[`4026351`](https://github.com/ecopages/ecopages/commit/40263519401705b54e90efc8ce93c2bf70cdb9e5), [`a7e4217`](https://github.com/ecopages/ecopages/commit/a7e42178e12300d0bdb19fe1ac89b67c6c197a76), [`3db914f`](https://github.com/ecopages/ecopages/commit/3db914f33894366b48a011c78b326d59d1f668a9), [`c9e99d6`](https://github.com/ecopages/ecopages/commit/c9e99d6dd7caf30bc39549b3b037fbb247041c93), [`e8985f1`](https://github.com/ecopages/ecopages/commit/e8985f10b5434c191e8308368fb119390aa53c1c)]:
    - @ecopages/file-system@0.3.2
    - @ecopages/core@0.3.2
    - @ecopages/mdx@0.3.2

## 0.3.1

### Patch Changes

- [#797](https://github.com/ecopages/ecopages/pull/797) [`6d58f32`](https://github.com/ecopages/ecopages/commit/6d58f32800199fb5e6dbc15cbdc2309bbdd5ea34) Thanks [@andeeplus](https://github.com/andeeplus)! - Give each component, layout and page declared in one file its own identity. Before, every `eco.*` declaration in a file shared one `config.identity.id`, so a second React island from that file hydrated as the first, an SPA navigation between two layouts exported from one file kept the first layout, and a layout stack built from one file rendered its outer layout twice.

    `config.identity.id` is now distinct for each declaration and stays the same while unrelated code in the file changes; `config.identity.file` is still the module path shared by every declaration in the file. Integrations that tell components apart by `identity.file` should use `identity.id` instead, and keep `file` for per-module work such as bundling and watching.

- [#814](https://github.com/ecopages/ecopages/pull/814) [`0857ed4`](https://github.com/ecopages/ecopages/commit/0857ed44eb12f0cba2e47c257a56491ba3448021) Thanks [@andeeplus](https://github.com/andeeplus)! - Smaller packages. The published tarballs no longer include browser test files, test helpers and test fixtures, which imported a test runner that is not installed with the package, nor the architecture READMEs that live beside the source (the package README stays and links to them in the repository). `@ecopages/react`, `@ecopages/dev-toolbar` and `@ecopages/image-processor` also stop installing dependencies they never used.
- Updated dependencies [[`8ebf1bf`](https://github.com/ecopages/ecopages/commit/8ebf1bf200754867a666b8cfc4bcbb32d55c0381), [`6d58f32`](https://github.com/ecopages/ecopages/commit/6d58f32800199fb5e6dbc15cbdc2309bbdd5ea34), [`db6ec28`](https://github.com/ecopages/ecopages/commit/db6ec28fbb674ff716f70b2f441b13f4f3101772), [`d7a5bee`](https://github.com/ecopages/ecopages/commit/d7a5bee78fc670398b50b5da215c5d91cdccddbd), [`c2cd071`](https://github.com/ecopages/ecopages/commit/c2cd071b724888f5d0af6fe7c52bb33914f9e539), [`b0e4a80`](https://github.com/ecopages/ecopages/commit/b0e4a801a32257a39d9d12acc3221706b7cfcf84), [`46b4a4a`](https://github.com/ecopages/ecopages/commit/46b4a4abf11c7d7109acc35184b26a887058d31f), [`0857ed4`](https://github.com/ecopages/ecopages/commit/0857ed44eb12f0cba2e47c257a56491ba3448021), [`040c48d`](https://github.com/ecopages/ecopages/commit/040c48d2e24d50f943c098a29ff74a3512cfddf4), [`15c4275`](https://github.com/ecopages/ecopages/commit/15c4275e5c757e3e66b28ad77797293829362dd4), [`3d2c2ae`](https://github.com/ecopages/ecopages/commit/3d2c2ae819af1f97af68c38a14a576d157a8d65a), [`7d1280e`](https://github.com/ecopages/ecopages/commit/7d1280ef02b176e304ed70c6e70e0bb4db1e1d46), [`a2817ae`](https://github.com/ecopages/ecopages/commit/a2817aeea7d817a2c1ca26494f4e98e8ae97db36), [`093a31d`](https://github.com/ecopages/ecopages/commit/093a31d8ef94966682c0075b029b71806116a189), [`559d4ae`](https://github.com/ecopages/ecopages/commit/559d4aecde62fb90762394124755b8603807652b), [`ad66534`](https://github.com/ecopages/ecopages/commit/ad665347bffcef339e8eb4a405f136b249e7c58e), [`08485ba`](https://github.com/ecopages/ecopages/commit/08485ba56bbf8d4c245b4cae4dc1329a7d214e21), [`87c0399`](https://github.com/ecopages/ecopages/commit/87c039971a4474e197eed65425a9b5477644efbe), [`f2d71bc`](https://github.com/ecopages/ecopages/commit/f2d71bce7f02ba8103bb33700f336882dceb59e3)]:
    - @ecopages/core@0.3.1
    - @ecopages/file-system@0.3.1
    - @ecopages/mdx@0.3.1

## 0.3.0

### Minor Changes

- [#701](https://github.com/ecopages/ecopages/pull/701) [`a0e4687`](https://github.com/ecopages/ecopages/commit/a0e468747450384bb62f552b0e819aaf6e782a4d) Thanks [@andeeplus](https://github.com/andeeplus)! - ### Breaking Changes

    React-specific renderer behavior now runs through `IntegrationRendererHooks`. Custom `ReactRenderer` subclasses that supplied rendering behavior through renderer overrides should move it to the `hooks` option, using `renderComponent`, `collectPageBrowserGraphContribution`, `normalizePageModule`, `documentContributions`, `documentAttributes`, or `buildIslandClientAssets` as applicable. A React renderer's custom hooks override the built-in React hooks with matching names.

    React now supplies its page payload, document contributions, shell composition, and grouped island assets through the shared Integration renderer hooks. React routes now follow core's route-parameter precedence.

- [#535](https://github.com/ecopages/ecopages/pull/535) [`3e5807e`](https://github.com/ecopages/ecopages/commit/3e5807e6c687cf3df90674b30c1a9bdbf3ce12a3) Thanks [@andeeplus](https://github.com/andeeplus)! - Island and lazy-entry browser modules for a Page are emitted together. Hydration scripts use the emitted URLs, so islands that import the same app module share one browser module instance.

- [#722](https://github.com/ecopages/ecopages/pull/722) [`b6a980d`](https://github.com/ecopages/ecopages/commit/b6a980d41c5d9a2d672d6cee1600a0d55d74955e) Thanks [@andeeplus](https://github.com/andeeplus)! - Simplify the plugin lifecycle contract and move collection builds to the content processor.
  Static export also reconciles the Lit render worker with the export base URL when setup used a different runtime origin.

    **Breaking:**

    - Remove `Processor.collectDevPrewarmPaths()`; the content processor adds its collection paths to `appConfig.devPrewarmPaths` from `setup()`.
    - Remove `Processor.invalidateServerArtifacts()` and the core collection-build subpath. Collection module builds and cache invalidation now belong to `@ecopages/content-processor`.
    - Remove `prepareBuildContributions()`. Core reads pure `plugins(app)` once during finalization; processors and integrations create needed state in `setup()` or lazily in their build callbacks. The `buildContributionsPrepared` flags and Image processor Lit-worker guard are removed.
    - Replace Integration setters `setConfig()`, `setRuntimeOrigin()`, `setHmrManager()`, and `initializeAssetDefinitionService()`, plus `createRendererOptions()`, `attachRendererRuntimeServices()`, and `initializeRenderer()`, with `setup(ctx)` and `createRenderer(base)`. Replace `getHmrStrategy()` with `hmr(ctx)`. `browserRuntimeManifest` is constructor data.
    - Replace `beforeStaticExport()` with `staticExport(ctx)`, which may return a release function that core awaits after export.
    - Core calls Integration `teardown()` after static-export releases, including when route discovery or generation fails.
    - Replace the abstract Processor `process()` contract with optional `transformStylesheet(css, file)`. Replace PostCSS `matchesFileFilter()` with the capability `filter` field.
    - Remove the `sourceTransforms` app option and the `EcoSourceTransform`, `mergeSourceTransformPlugins()`, and `getAppSourceTransforms()` APIs. Use build plugins with `transform`; core's component identity transform is now an internal build plugin.

- [#714](https://github.com/ecopages/ecopages/pull/714) [`71b5426`](https://github.com/ecopages/ecopages/commit/71b5426c5e818f68a1335efd632df3e239419682) Thanks [@andeeplus](https://github.com/andeeplus)! - Static production export builds page scripts, React island hydration entries, lazy entries, and HTML shell module scripts in compatible app-wide browser build groups. Entries in a group can share browser chunks when code splitting is enabled. Entry-specific plugins can join a group with a `bundleGroupKey` while keeping their per-entry configuration.

- [#589](https://github.com/ecopages/ecopages/pull/589) [`70ebb1a`](https://github.com/ecopages/ecopages/commit/70ebb1ae5975cbd3b7b433fd9c149ad8230709fb) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the React client-graph transform cache and export replay path.

- [#688](https://github.com/ecopages/ecopages/pull/688) [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d) Thanks [@andeeplus](https://github.com/andeeplus)! - Plugins and Processors have one build phase. Core reads each `plugins(app)` once while finalizing the config and runs nothing else of a Processor there, so a Processor whose `setup()` fails no longer fails config loading, and collection generation, image syncing and PostCSS config loading no longer run during finalization.

    The content processor generates its collection modules in `setup()`, and a build that resolves a collection before then waits for the same generation. PostCSS loads its plugin list on the first stylesheet transform. `ecopages build` and `ecopages preview` now empty `dist/` and set Processors up before the router reads any Page, so a dynamic Page's `getStaticPaths()` can read what a Processor generates in `setup()`. The image processor restores and optimizes images in `setup()` and no longer has a Lit worker guard, because core already skips Processor setup in the Lit worker.

    **Breaking:**

    - `Processor.prepareBuildContributions()` and `IntegrationPlugin.prepareBuildContributions()` are gone. Move the work that reads or writes files into `setup()`, and the plugin list into `plugins(app)`. When a build can run before `setup()`, start the work from the plugin's own callback and share one promise between callers.
    - `plugins` is a method, `plugins(app: EcoPagesAppConfig): EcoBuildPlugin[]`, on `Processor` and `IntegrationPlugin`, no longer a getter or a field. Change `get plugins() { return [...] }` and `plugins = [...]` to `override plugins(app) { return [...] }`. It must not do I/O, and `Processor` no longer requires subclasses to declare it: the default returns no plugins.
    - `ecopages types` now sets the Processors up, because they write their virtual-module types in `setup()`. Image optimization and the first PostCSS pass run as part of it.
    - `PostCssProcessorPlugin.processSync()` is gone. It had no callers and ran no PostCSS plugin until a `transformStylesheet()` call had loaded them; use `transformStylesheet()`.
    - `sealAppBuildManifest()` is synchronous.

- [#593](https://github.com/ecopages/ecopages/pull/593) [`46dfb7f`](https://github.com/ecopages/ecopages/commit/46dfb7f7234d097f7edc29c30f732799711b73ce) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** Remove `externals` from `runtimeModules` entries. Migrate by deleting `externals` and registering each former external that is not React or the router as its own `runtimeModules` entry; sibling imports between registered modules resolve to their shared vendor URLs automatically. A leftover `externals` field in an untyped config is ignored.

- [#516](https://github.com/ecopages/ecopages/pull/516) [`93ec91b`](https://github.com/ecopages/ecopages/commit/93ec91b5de06086b0973cb07a9c079e7fd4378d0) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the `rendererModules` option from Integration renderers. No host passed it, so renderers always used the app's `html` template and added no island client script; that stays the behaviour.

    **Breaking:** `initializeRenderer()` on Integration plugins takes no arguments, and renderer constructors no longer accept `rendererModules`. Drop the option where a custom Integration passes it or overrides `initializeRenderer(options)`.

- [#596](https://github.com/ecopages/ecopages/pull/596) [`c15eec0`](https://github.com/ecopages/ecopages/commit/c15eec0a9a178981e4ec05d70d0132c6c9214a37) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `enabled` from React and Ecopages JSX MDX options. Providing the `mdx` object now enables MDX; omit it to
  disable MDX. Move remark, rehype, and recma plugin lists from `compilerOptions` to the top level of the `mdx` options.

- [#590](https://github.com/ecopages/ecopages/pull/590) [`268ef9d`](https://github.com/ecopages/ecopages/commit/268ef9d0add25f8fe3fcfe2113ce59823b803c4a) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** Remove layout runtime scanning. `LayoutOptions.runtimeProvider` is removed, and layout files no longer add npm packages to the shared vendor bundles. Migrate by deleting `runtimeProvider` from layouts and listing each shared package in `reactPlugin({ runtimeModules })` using the exact specifier that app code imports.

### Patch Changes

- [#537](https://github.com/ecopages/ecopages/pull/537) [`bfb12e5`](https://github.com/ecopages/ecopages/commit/bfb12e56842b89818ae77a466371a59ef71a4b96) Thanks [@andeeplus](https://github.com/andeeplus)! - Preview and production builds now resolve content collection `/browser` modules from disk so relative MDX imports work, emit empty transform maps so Rolldown does not warn, hydrate React islands on non-React routes from the page client plan, stamp lazy-trigger attributes onto serialized foreign-child HTML, keep resolved lazy triggers across a second dependency pass, give concurrent grouped content-script builds unique temp files, and re-export named island module exports so hydration scripts can resolve the component.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`b9095f9`](https://github.com/ecopages/ecopages/commit/b9095f9d0f163bf1071efb2e5647118d9ad9a1e0) Thanks [@andeeplus](https://github.com/andeeplus)! - React Pages hydrate their own Page, Layout, Html, and include content through the page bootstrap without extra per-component island scripts. React components rendered inside a Page owned by another Integration receive their own hydration scripts.

- [#449](https://github.com/ecopages/ecopages/pull/449) [`1990d16`](https://github.com/ecopages/ecopages/commit/1990d16622d61feb39b3184699755f6eda579093) Thanks [@andeeplus](https://github.com/andeeplus)! - React island props that contain text outside Latin-1, such as `€`, CJK characters or emoji, no longer crash server rendering. The islands hydrate with the same text, and the dev toolbar's Islands panel previews it instead of garbled characters.

- [#685](https://github.com/ecopages/ecopages/pull/685) [`e35d1f0`](https://github.com/ecopages/ecopages/commit/e35d1f066fea947cc58412f6e3c1b3b1a8b2da1d) Thanks [@andeeplus](https://github.com/andeeplus)! - One rule names the Integration that owns a Component: the `integration` override on its config, then the Integration of the file that created it, then its parent's. It is the new `getComponentOwner(component, inheritedOwner?)` export, and render routing, the component graph walk, the page client plan, dependency collection, the explicit view lookup, custom-element script preloading and the React renderer all use it.

    **Breaking:** `composeDocumentShell` and `renderPageDocumentShell` take the `integrationName` of the Integration rendering the shell. A shell component that names no owner reports that Integration instead of `'ecopages'`.

- [#708](https://github.com/ecopages/ecopages/pull/708) [`dfa6056`](https://github.com/ecopages/ecopages/commit/dfa6056f4ecdc4afca6122ffdc1477c69a214d78) Thanks [@andeeplus](https://github.com/andeeplus)! - Merge grouped browser options and scope React entry declarations

- [#481](https://github.com/ecopages/ecopages/pull/481) [`ebb39bb`](https://github.com/ecopages/ecopages/commit/ebb39bb72afbb83e7d8590ed16e1143264501790) Thanks [@andeeplus](https://github.com/andeeplus)! - React HMR in `ecopages dev` no longer treats a sibling folder whose name starts with the pages or layouts folder's name as that folder. An edit to `src/pages-old/card.tsx` was handled as a Page edit and an edit to `src/layouts-v2/shell.tsx` as a layout edit, which reloaded every page's layout instead of updating the changed component. Files in such folders are now ordinary components.

- [#521](https://github.com/ecopages/ecopages/pull/521) [`e280787`](https://github.com/ecopages/ecopages/commit/e2807879e5040fc7fdc544b1f3aa197148a0a6e4) Thanks [@andeeplus](https://github.com/andeeplus)! - Reject .server module imports in core-owned browser builds with an error naming the importer, while preserving React Pages that use server imports only in pruned server options.
- Updated dependencies [[`01a2e7f`](https://github.com/ecopages/ecopages/commit/01a2e7f415d0e7002d4e46ed823ca569bbec85e4), [`44ec56c`](https://github.com/ecopages/ecopages/commit/44ec56c0da5dab7f6df2b02f8ef4b5ef06a4addb), [`ffb4dc3`](https://github.com/ecopages/ecopages/commit/ffb4dc39fb0d4d5121b2ad7a41c042d3feb3e717), [`a0e4687`](https://github.com/ecopages/ecopages/commit/a0e468747450384bb62f552b0e819aaf6e782a4d), [`0e04ec6`](https://github.com/ecopages/ecopages/commit/0e04ec6008ca04f8de1ea6cb48377141f454d372), [`294a354`](https://github.com/ecopages/ecopages/commit/294a3544a444fcc2408374c65c0725a1810edfed), [`a16f0e1`](https://github.com/ecopages/ecopages/commit/a16f0e1dcbc4e42dcb2ddaa2ac44a48f9ce2aa43), [`8e732e3`](https://github.com/ecopages/ecopages/commit/8e732e328ccba1b9595b9bd8cffce3bd88515a0a), [`3e5807e`](https://github.com/ecopages/ecopages/commit/3e5807e6c687cf3df90674b30c1a9bdbf3ce12a3), [`830d848`](https://github.com/ecopages/ecopages/commit/830d84888431c7b56f020edfe1509698229bb6b8), [`45ea9a1`](https://github.com/ecopages/ecopages/commit/45ea9a1e4b8dfaf37c85de8ded58c41dbeb0609b), [`2c4044d`](https://github.com/ecopages/ecopages/commit/2c4044d45467ba31f395ba404ec81c9d87147ed7), [`342eb0b`](https://github.com/ecopages/ecopages/commit/342eb0bc56df6d0c49af2dee2298dee848639e09), [`a5fd67d`](https://github.com/ecopages/ecopages/commit/a5fd67d38b5f47c81c9fefb5d6cf18845cd712ad), [`6e40453`](https://github.com/ecopages/ecopages/commit/6e4045372e195b65d2e1a96d6c36763f09fff171), [`47f2b35`](https://github.com/ecopages/ecopages/commit/47f2b350e031f92c3afa4e134a807e5ccf6630b0), [`4513b61`](https://github.com/ecopages/ecopages/commit/4513b6108ee74160c680108f8a50f1aa613d8359), [`2937034`](https://github.com/ecopages/ecopages/commit/2937034542eda4ac6cb6055f992b0ecaeb786228), [`caed6fe`](https://github.com/ecopages/ecopages/commit/caed6fea817ef0bebdd6ae9abb7b93f4ec7b94a7), [`d7c7b72`](https://github.com/ecopages/ecopages/commit/d7c7b721ff9e7961c302ac0019f31d643bb761fc), [`15a9b79`](https://github.com/ecopages/ecopages/commit/15a9b799c52d35e6c2c0ec843a1d78a24a1bcf79), [`840cca6`](https://github.com/ecopages/ecopages/commit/840cca68f800a872180289a6ac0717cb97a90e68), [`094a380`](https://github.com/ecopages/ecopages/commit/094a3805f1bf3ccb6d76e0de3831c7142ffe6b90), [`b6a980d`](https://github.com/ecopages/ecopages/commit/b6a980d41c5d9a2d672d6cee1600a0d55d74955e), [`4157f71`](https://github.com/ecopages/ecopages/commit/4157f71b9715aaef4c0e6b3cc210c9242dacd308), [`bfee9eb`](https://github.com/ecopages/ecopages/commit/bfee9eb2bbf40b9db0a0a1ebce4f0b47bafa0d32), [`5ef3dfd`](https://github.com/ecopages/ecopages/commit/5ef3dfd5884b49fe36714822aa47b80b25770927), [`80d07b4`](https://github.com/ecopages/ecopages/commit/80d07b43eec74e5b46844055c77ec7457056e343), [`af9331a`](https://github.com/ecopages/ecopages/commit/af9331af8f4f8b8e398e72159bc6a117e98e6594), [`bad4aa8`](https://github.com/ecopages/ecopages/commit/bad4aa8afa086dfd4e3b3fce4ebc10f563c701d9), [`56d5df1`](https://github.com/ecopages/ecopages/commit/56d5df1cae2a872aa9afc85bbf6ab84f6f8ce75f), [`bfb12e5`](https://github.com/ecopages/ecopages/commit/bfb12e56842b89818ae77a466371a59ef71a4b96), [`ac71172`](https://github.com/ecopages/ecopages/commit/ac71172a6b023740604add471a3828bb7debf072), [`c7177f7`](https://github.com/ecopages/ecopages/commit/c7177f781903bf846450a427b078f0e3cc9a8e2a), [`a419298`](https://github.com/ecopages/ecopages/commit/a419298f811fa4402604aaa471587c43c03f6c94), [`9d8c968`](https://github.com/ecopages/ecopages/commit/9d8c968846cebbb993a4b7f203c44fa7e6e54e44), [`32e5ab9`](https://github.com/ecopages/ecopages/commit/32e5ab9d27a43e262ad00081f11b42da32f182ac), [`a225788`](https://github.com/ecopages/ecopages/commit/a22578874431df65e86f7683a57e24aadf0ea108), [`9c3ecf5`](https://github.com/ecopages/ecopages/commit/9c3ecf571740c4e15e2c247c899daee18fdfa0ff), [`5dd032d`](https://github.com/ecopages/ecopages/commit/5dd032d588338cca493b55b55b4612c362f5139a), [`0fc9efd`](https://github.com/ecopages/ecopages/commit/0fc9efd66ae07c8f176def2aee7290dfd10d756c), [`cf5d3c0`](https://github.com/ecopages/ecopages/commit/cf5d3c016aaa8a5f41f137136f71b3d963337c2c), [`afdf6bf`](https://github.com/ecopages/ecopages/commit/afdf6bf52264f399e5b3620215436bd8e7bc086c), [`7542162`](https://github.com/ecopages/ecopages/commit/75421624b5d342e977f6b568b02e902e7610d51c), [`2c88724`](https://github.com/ecopages/ecopages/commit/2c88724c8af009832ccc9340119cdff9959f9ce2), [`53bd531`](https://github.com/ecopages/ecopages/commit/53bd531bb017ba621b013512ad4dc0f995eb170b), [`78f326c`](https://github.com/ecopages/ecopages/commit/78f326cf944968772d9128b1769b30f10dc648d3), [`30f0640`](https://github.com/ecopages/ecopages/commit/30f0640d1cfe62171bef49a2fd7573ba8fa535c7), [`267917e`](https://github.com/ecopages/ecopages/commit/267917ecfed51d00df34821d0452b466abba5140), [`b5adb2c`](https://github.com/ecopages/ecopages/commit/b5adb2c3242df9c7a634daaa5e2ca12c0b889115), [`4f6b4e9`](https://github.com/ecopages/ecopages/commit/4f6b4e9a82432e3c842d3dbecf2a0a58213d5b0c), [`8160662`](https://github.com/ecopages/ecopages/commit/816066208a9ff738661a5591689001526965d3e6), [`fee1c6d`](https://github.com/ecopages/ecopages/commit/fee1c6d03e3816ff5b83d6348f3611393325d3a7), [`4ddc338`](https://github.com/ecopages/ecopages/commit/4ddc338513a03f076ba3705cfa83813ea74d4b9d), [`09d8c85`](https://github.com/ecopages/ecopages/commit/09d8c85c73877b010cf5626133cff8ec756dc703), [`b85997a`](https://github.com/ecopages/ecopages/commit/b85997a4457485c75cee3a2f3cc882249658198a), [`ab6456b`](https://github.com/ecopages/ecopages/commit/ab6456ba8ee47bf495ccc307bb3bc874e9fbc5e5), [`d830944`](https://github.com/ecopages/ecopages/commit/d830944931e1736ac90a2c7f20db0eb74c23e6f8), [`c6aefde`](https://github.com/ecopages/ecopages/commit/c6aefde210681db95b83a7f97c75aba86bdb7c1a), [`f764dfb`](https://github.com/ecopages/ecopages/commit/f764dfb11ec4c9bde3e82b050c6aa5d6f319a424), [`017c524`](https://github.com/ecopages/ecopages/commit/017c5244e010775ed6d760a9a4eace707a5783f0), [`1390084`](https://github.com/ecopages/ecopages/commit/139008462ec6a812dcc2a119bb95c3cb438f2bb4), [`a055062`](https://github.com/ecopages/ecopages/commit/a0550627a2ed1cf0a8020f9bc2fb1f33f780410f), [`e702d0e`](https://github.com/ecopages/ecopages/commit/e702d0ebd02396706355531fd275e6b4cf8b4dab), [`57933f0`](https://github.com/ecopages/ecopages/commit/57933f0b58f5b6a454584cc61df6c5cff4ebbfc0), [`b9095f9`](https://github.com/ecopages/ecopages/commit/b9095f9d0f163bf1071efb2e5647118d9ad9a1e0), [`a204edd`](https://github.com/ecopages/ecopages/commit/a204edd8f094fc327149ead25e685670e1114b8a), [`a73167d`](https://github.com/ecopages/ecopages/commit/a73167dcde8806b391cd9a59a33cab0a9856c038), [`d252a24`](https://github.com/ecopages/ecopages/commit/d252a24b2c7003d305bfeae09181e6f5ee0b6657), [`e749563`](https://github.com/ecopages/ecopages/commit/e749563892ca1b3c9a7cce6b968a35e0fe895fd0), [`1990d16`](https://github.com/ecopages/ecopages/commit/1990d16622d61feb39b3184699755f6eda579093), [`bd31dcb`](https://github.com/ecopages/ecopages/commit/bd31dcbba6b4402e0bad9eb067f2ba9b14c31c85), [`cee05ea`](https://github.com/ecopages/ecopages/commit/cee05eabb31dd0cf78317fd6eb19db7da4e07a87), [`87af373`](https://github.com/ecopages/ecopages/commit/87af373077358538e1bf9e46aba05870c247efeb), [`0a2c938`](https://github.com/ecopages/ecopages/commit/0a2c938528e09f0d4980646fedd40c1058a4d067), [`873e38b`](https://github.com/ecopages/ecopages/commit/873e38b4f2387f12dafe99bba080d0e1d7e5b5c4), [`71b5426`](https://github.com/ecopages/ecopages/commit/71b5426c5e818f68a1335efd632df3e239419682), [`4ff37bf`](https://github.com/ecopages/ecopages/commit/4ff37bf7f15afef272367656d5badbdda3307327), [`4abe50a`](https://github.com/ecopages/ecopages/commit/4abe50a1fb6511f15cfb980742ce6fc366c457c1), [`b84c5b9`](https://github.com/ecopages/ecopages/commit/b84c5b930f36067a4af6f3d0eb71230443aa502b), [`5aea490`](https://github.com/ecopages/ecopages/commit/5aea490205077855b55bb8fdaf2945ff8adc433c), [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863), [`1bea878`](https://github.com/ecopages/ecopages/commit/1bea878fc8edae81839704b3d8aa3f391b7b890b), [`f88f71a`](https://github.com/ecopages/ecopages/commit/f88f71a597dfb825ebea89e1bf9d8c02f98440da), [`13b96f1`](https://github.com/ecopages/ecopages/commit/13b96f1f081743b29e5edd9d1947e9d60d34c390), [`8abf88a`](https://github.com/ecopages/ecopages/commit/8abf88a25e3b8ca1a24f36864cc9ac7b1f980f33), [`cacb592`](https://github.com/ecopages/ecopages/commit/cacb59272bd03dc39f42b2d05b49070e5e01de28), [`e65a3b3`](https://github.com/ecopages/ecopages/commit/e65a3b34a6d33c453d924e0a0d2114f4f6d30e2d), [`77895ca`](https://github.com/ecopages/ecopages/commit/77895cafb53c09afd8cbf710d3f8301d563dac28), [`e35d1f0`](https://github.com/ecopages/ecopages/commit/e35d1f066fea947cc58412f6e3c1b3b1a8b2da1d), [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d), [`0a925b0`](https://github.com/ecopages/ecopages/commit/0a925b0255c714218af27fa60aaefd0bc5f178a4), [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863), [`718bbfe`](https://github.com/ecopages/ecopages/commit/718bbfeafc24d7532328ff0fc36bdf838afe4d8f), [`f9c09f7`](https://github.com/ecopages/ecopages/commit/f9c09f7a00784dae251ccd7295e1e3570869d716), [`e2b207c`](https://github.com/ecopages/ecopages/commit/e2b207c55ac975757ef1873dc2b096890f9898fc), [`cf63e63`](https://github.com/ecopages/ecopages/commit/cf63e63f98ea8bbc2f98a1eed7f02b6ecee3798c), [`05592de`](https://github.com/ecopages/ecopages/commit/05592de5ea9db8a085c11d4467aecdfe1512cd3f), [`dfa6056`](https://github.com/ecopages/ecopages/commit/dfa6056f4ecdc4afca6122ffdc1477c69a214d78), [`c28450d`](https://github.com/ecopages/ecopages/commit/c28450d76af8de1bf0a000f00acb5cdf970d3d0d), [`96bf42d`](https://github.com/ecopages/ecopages/commit/96bf42de39bf6fe0578a66895b8a7c9ac757280e), [`476d694`](https://github.com/ecopages/ecopages/commit/476d69430cee598162434d1643422801995495b0), [`f1bebae`](https://github.com/ecopages/ecopages/commit/f1bebae9c14c2019c4341238f2196e1243ac2188), [`852398e`](https://github.com/ecopages/ecopages/commit/852398ebf178776da7f6de94345953fbab8151d4), [`d6ea425`](https://github.com/ecopages/ecopages/commit/d6ea42557521af8ca257cdd6ea884c7a9cf992d7), [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53), [`c156bfd`](https://github.com/ecopages/ecopages/commit/c156bfd9ef34eb3050f52e7330cf7068c50431c5), [`9bee11f`](https://github.com/ecopages/ecopages/commit/9bee11f8e1d60456d530d90235eafecdf0daef8b), [`93ec91b`](https://github.com/ecopages/ecopages/commit/93ec91b5de06086b0973cb07a9c079e7fd4378d0), [`7b1a52c`](https://github.com/ecopages/ecopages/commit/7b1a52c3cc92b56d0d7e04e15b07301f5cd11ee4), [`d4c4e1d`](https://github.com/ecopages/ecopages/commit/d4c4e1d3c9cf956d50c5e95d261e44f6fcf43e26), [`2b79877`](https://github.com/ecopages/ecopages/commit/2b79877690284fad9641449a52b7b27cc463c9c4), [`552dd03`](https://github.com/ecopages/ecopages/commit/552dd03eedce689c0918a7eea06c38a2ee84c6df), [`dcceabd`](https://github.com/ecopages/ecopages/commit/dcceabd4f831cb272ffe70a68a19208b4486ea09), [`1ac0930`](https://github.com/ecopages/ecopages/commit/1ac0930a56aa9d3cc6e7883ad575c1c39d6185b7), [`0652cd8`](https://github.com/ecopages/ecopages/commit/0652cd811de0b0cc10d1e76f0ba4648471e08c5c), [`3bd811c`](https://github.com/ecopages/ecopages/commit/3bd811ceb711da4154821da7cd9c7a5bfcdd0841), [`4de39b5`](https://github.com/ecopages/ecopages/commit/4de39b5b5ea1a99a145df06ca1487dc808f90e52), [`e280787`](https://github.com/ecopages/ecopages/commit/e2807879e5040fc7fdc544b1f3aa197148a0a6e4), [`433b970`](https://github.com/ecopages/ecopages/commit/433b970e566951dc2cf68343a0424ab6ff408911), [`1870c69`](https://github.com/ecopages/ecopages/commit/1870c6902ffcfb09b5421639662f97e7710dbcea), [`155f913`](https://github.com/ecopages/ecopages/commit/155f91384d7e797ee95b3b7ce93ceb4e0ddac93b), [`5af0c5f`](https://github.com/ecopages/ecopages/commit/5af0c5f7d6a6d7091143760fb9d7c301301b6be2), [`60589f7`](https://github.com/ecopages/ecopages/commit/60589f7f2e2f2f5e960db22ec2a58e8019311428), [`ad3abc0`](https://github.com/ecopages/ecopages/commit/ad3abc050683727fd4ca90465709fbb57560d6c8), [`79d642a`](https://github.com/ecopages/ecopages/commit/79d642a423d1759b2343710909d2bdca204cada2), [`77954a0`](https://github.com/ecopages/ecopages/commit/77954a0d5281d37cffd3ed1112581abd4da7d8d0), [`306454a`](https://github.com/ecopages/ecopages/commit/306454a704babb0bcafc6c83f8fd66d2b5f6b4fb), [`0b01998`](https://github.com/ecopages/ecopages/commit/0b019986aec3fa7f63c15958d07de378c3f4e978), [`d9dd2eb`](https://github.com/ecopages/ecopages/commit/d9dd2eb2f6aeb3fa886eaf5ea509143d7e45780a), [`5998a2b`](https://github.com/ecopages/ecopages/commit/5998a2bb2e0c2686d946a30204be1902cc83228b), [`0e0a63f`](https://github.com/ecopages/ecopages/commit/0e0a63f011f3faf7ec6fe56f91418aaa452302b9), [`f60ed39`](https://github.com/ecopages/ecopages/commit/f60ed39e1d875427226d8f64a739c0e211704c18), [`6e0961e`](https://github.com/ecopages/ecopages/commit/6e0961e626bcd247621679fe0ad2363b57a2cdc0), [`76f220c`](https://github.com/ecopages/ecopages/commit/76f220c1412a02c5330213e8e019bfd6bbe9851d), [`94af66f`](https://github.com/ecopages/ecopages/commit/94af66f0293c9b50e53907ecb0e57d995201dd92), [`836cbea`](https://github.com/ecopages/ecopages/commit/836cbea28790fd284604acb395dbc1e8fd49fc5e), [`eaee971`](https://github.com/ecopages/ecopages/commit/eaee9713018daf454b98ad6219f29e78f0cb8644), [`e7e48fa`](https://github.com/ecopages/ecopages/commit/e7e48fa2f53a5680dfb18393ff8e6d25265e9e83), [`ee6f61c`](https://github.com/ecopages/ecopages/commit/ee6f61c88c53c34ed0c9543e9121a61af2251a21), [`c15eec0`](https://github.com/ecopages/ecopages/commit/c15eec0a9a178981e4ec05d70d0132c6c9214a37), [`268ef9d`](https://github.com/ecopages/ecopages/commit/268ef9d0add25f8fe3fcfe2113ce59823b803c4a), [`384b343`](https://github.com/ecopages/ecopages/commit/384b343e96f03049b4a1b305a0fa62e2fda56829), [`9e495f2`](https://github.com/ecopages/ecopages/commit/9e495f2c0bdf136464da8d45468496cd7492e7bf), [`343796d`](https://github.com/ecopages/ecopages/commit/343796d2e7c633bf41f952fc1264b576a2e8257f), [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d), [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d), [`dfb5e6b`](https://github.com/ecopages/ecopages/commit/dfb5e6b5c5a065cd7c6161ff7eb4641a3ef59b1d)]:
    - @ecopages/core@0.3.0
    - @ecopages/mdx@0.3.0
    - @ecopages/file-system@0.3.0

## 0.2.0

### Minor Changes

- [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee) Thanks [@andeeplus](https://github.com/andeeplus)! - React routes hydrate from reachability analysis of the page graph. Nested `eco.page({ layout: [Outer, Inner] })` composes on the server through `composeDocumentShell`. Mixed-integration authoring uses `@ecopages/react/eco-embed`. Enable React MDX with `reactPlugin({ mdx: { enabled: true } })`; `@ecopages/mdx` is a runtime dependency of this package.

    Server-rendered React island hosts stay in the document during hydration and are layout-transparent (`display: contents`). Use `eco.layout()` for layout values so they enter the client graph.

### Patch Changes

- Updated dependencies [[`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee), [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee), [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee)]:
    - @ecopages/core@0.2.0
    - @ecopages/file-system@0.2.0
    - @ecopages/mdx@0.2.0

All notable changes to `@ecopages/react` are documented here.

> Changelog tracking begins at version `0.2.0`. Prerelease history lives in git tags and GitHub Releases.
