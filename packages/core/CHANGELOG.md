# Changelog

## 0.19.0

### Minor Changes

- [#1743](https://github.com/ecopages/ecopages/pull/1743) [`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc) Thanks [@andeeplus](https://github.com/andeeplus)! - Core applies root attributes, such as the Island Host markers, only to HTML with a single root element, and checks that itself. A Component that renders `<p>a</p><p>b</p>` is no longer stamped on its first element, and neither is a root followed by a comment, a `<script>` or a `<style>`. An element carries at most one Island Host, so a Component whose root is another Component's Island Host is not one itself, and editing it in dev reloads the page.

    `canAttachAttributes` is removed from `ComponentRenderResult` and from the result of `streamComponent`. Delete the field from a custom Integration. The result passed to `finalizeIslandComponentRender` needs its `html`.

- [#1761](https://github.com/ecopages/ecopages/pull/1761) [`74a2a61`](https://github.com/ecopages/ecopages/commit/74a2a616e1506d4513dc9a921d65d25d9f0da280) Thanks [@andeeplus](https://github.com/andeeplus)! - A build plugin's `transform` takes a `code` option: a string or `RegExp` the module's source must contain. The bundler tests it before calling into JavaScript, so a module without it never reaches the callback. `EcoBuildTransformFilter` is exported from `@ecopages/core/integration/build` and `@ecopages/core/processor`.

    Solid's `lazy` plugins now run only for modules whose source contains `lazy`.

### Patch Changes

- [#1762](https://github.com/ecopages/ecopages/pull/1762) [`b364f22`](https://github.com/ecopages/ecopages/commit/b364f22aa3b78bc190cbae5cae6a6ee5ed2c3245) Thanks [@andeeplus](https://github.com/andeeplus)! - A browser build checks each module for denied files with one real-path lookup instead of two, and checks the disk for the module's file only when its id holds a `?` or `#`.

- [#1738](https://github.com/ecopages/ecopages/pull/1738) [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `followRenderSignal()` to `@ecopages/core/integration`, which gives an Integration one `AbortSignal` for a render: it aborts when the client leaves or the render passes its time limit. `waitForContent()` uses it, and accepts the delivery's `clientSignal`.

- [#1756](https://github.com/ecopages/ecopages/pull/1756) [`412b8d6`](https://github.com/ecopages/ecopages/commit/412b8d6742c3257002df094231c6ff1ed5c5c63c) Thanks [@andeeplus](https://github.com/andeeplus)! - Type `import page from './page.html'`: the default export is an HTML Page view with no props, which `ctx.render()` and `ctx.renderPartial()` take. Apps get it through `.eco/types.d.ts`.

- [#1753](https://github.com/ecopages/ecopages/pull/1753) [`b63fb77`](https://github.com/ecopages/ecopages/commit/b63fb776913b6962281664d66a167401c34db489) Thanks [@andeeplus](https://github.com/andeeplus)! - A partial render of an HTML Page returns the body of the file, with the stylesheets and scripts of the file in its asset manifest, so `applyPartial()` loads them. It failed with a `TypeError` before.

- [#1757](https://github.com/ecopages/ecopages/pull/1757) [`bab0fee`](https://github.com/ecopages/ecopages/commit/bab0feeba8932cb5f237f1d587b19c345f411627) Thanks [@andeeplus](https://github.com/andeeplus)! - An `.html` view can live anywhere under the app root, with its scripts and stylesheets under `src`. A package still cannot provide one. One outside `src/pages` failed to load, and the module script of a private one such as `src/pages/_card.html` failed to render after `ecopages build`. Both now build and render like any other HTML Page.

- [#1737](https://github.com/ecopages/ecopages/pull/1737) [`e59df83`](https://github.com/ecopages/ecopages/commit/e59df833a828ade0ab212a0ea595baea0048aa2a) Thanks [@andeeplus](https://github.com/andeeplus)! - Fail a development `ctx.renderPartial()` that renders a Component its graph did not collect, with the error a Page render gives, instead of sending the fragment without that Component's stylesheets and scripts.

- [#1740](https://github.com/ecopages/ecopages/pull/1740) [`64e4f2f`](https://github.com/ecopages/ecopages/commit/64e4f2fa775fd08c71205e93ac9021709ed16796) Thanks [@andeeplus](https://github.com/andeeplus)! - Fixed lazy scripts of a Component that only a partial renders never loading. A partial now ships its triggers, and `applyPartial()` registers them until the next client navigation.

- [#1739](https://github.com/ecopages/ecopages/pull/1739) [`381c1d6`](https://github.com/ecopages/ecopages/commit/381c1d635a97e6fc2976b74979226fdfeaa6f7fb) Thanks [@andeeplus](https://github.com/andeeplus)! - Stop building an unused island module for a Layout of another Integration, such as a React Layout around a Kita Page. Islands declared inside that Layout still hydrate.

- [#1735](https://github.com/ecopages/ecopages/pull/1735) [`70fd503`](https://github.com/ecopages/ecopages/commit/70fd50373b999e02652b2750281595c77c55fa13) Thanks [@andeeplus](https://github.com/andeeplus)! - Fixed lazy scripts loading on another Component's trigger, or never, when two triggers of one Component share a kind, or two Components in one file share a script. Each trigger now loads its own scripts.

- [#1733](https://github.com/ecopages/ecopages/pull/1733) [`7e4c874`](https://github.com/ecopages/ecopages/commit/7e4c874b347b3c498f5af3b2d9f03ef9cbdd0c02) Thanks [@andeeplus](https://github.com/andeeplus)! - A view that throws inside `ctx.renderPartial()` or `ctx.renderPartialData()` now raises a `PartialRenderError`, a subclass of `PageRenderError`, with what the view threw as its `cause`. An `HttpError` or a `Response` the view throws passes through as it is. Without an `app.onError` handler, the Endpoint answers it with a small HTML error fragment instead of a plain-text `Internal Server Error`; the fragment names the error in development only. For any response without a 2xx status, `applyPartial()` now rejects with a `PartialResponseError` from `@ecopages/core/client`, which carries the status and, for HTML, the parsed fragment. `PageRenderError` and `PartialRenderError` are exported from `@ecopages/core/errors`.

- [#1741](https://github.com/ecopages/ecopages/pull/1741) [`3716dc4`](https://github.com/ecopages/ecopages/commit/3716dc4b6839daca839cbc4018249705a8d5c492) Thanks [@andeeplus](https://github.com/andeeplus)! - Pass whether the browser hydrates a render as `hydrates` on `ComponentRenderInput`, and add the `hydratesPages` renderer hook. A custom Integration that hydrates its Pages sets `hydratesPages: true` to get `hydrates: true` for its Pages and its own Layouts of those Pages.

- [#1755](https://github.com/ecopages/ecopages/pull/1755) [`7cdd661`](https://github.com/ecopages/ecopages/commit/7cdd661f5e154e326315fb6e86e520e84ff6457d) Thanks [@andeeplus](https://github.com/andeeplus)! - An element now carries at most one Island Host: a scripted Component never stamps a root that is already another Component's Island Host. A wrapper, such as a Kita Component around a React Island or `({ children }) => children`, no longer overwrites that Island's attributes, which made React's `useId` differ from the server HTML on hydration.

    The `finalizeIslandComponentRender` function exported by `@ecopages/core` leaves a root that is already an Island Host untouched.

- Updated dependencies [[`256a15a`](https://github.com/ecopages/ecopages/commit/256a15a23831da9d2f96fd321b1e2064181e9e20), [`6679894`](https://github.com/ecopages/ecopages/commit/6679894a30873ac680ddb1ba5c06cd2a7f71c95c)]:
    - @ecopages/dev-toolbar@0.19.0
    - @ecopages/file-system@0.19.0

## 0.18.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.18.1
    - @ecopages/file-system@0.18.1

## 0.18.0

### Minor Changes

- [#1640](https://github.com/ecopages/ecopages/pull/1640) [`b7ecd82`](https://github.com/ecopages/ecopages/commit/b7ecd82cc1550248fd96f6487d798143b19944a9) Thanks [@andeeplus](https://github.com/andeeplus)! - Routes in `app.ts` that match the same URL, WebSocket routes included, are now compared segment by segment from the left. At the first difference a literal wins over a param, and a param over a wildcard or catch-all. Before, core added up points per segment, so a longer route made of params could win over a literal prefix:

    ```ts
    app.get('/:org/:project/:issue', showIssue);
    app.group('/admin', (r) => r.get('/*', showAdmin), { middleware: [requireAdmin] });
    ```

    `GET /admin/files/7` went to `showIssue`, and `requireAdmin` never ran. It now goes to `showAdmin`, after `requireAdmin`. The same holds for routes registered with `app.get()` and the other methods, in groups, by `defineApiHandler` and with `app.websocket()`. File routes keep their order.

    You are affected if two routes with the same method, or two WebSocket routes, match one URL, and one of these is true:

    - One has a literal where the other has a param, and the segments before it are the same or there are none, such as `/admin/*` and `/:org/:project/:issue`, or `/docs/:slug` and `/:section/intro`. The one with the literal now answers.
    - One is the other plus a wildcard or catch-all, such as `/admin` and `/admin/*`. The shorter one now answers `/admin`; the wildcard did before.
    - One has segments after a wildcard, such as `/files/*/raw` and `/files/:id`. The param now answers; the wildcard did before. Segments after a wildcard were never compared with the URL.
    - One has a param with a suffix where the other has a bare param, such as `/:name.md/:id` and `/:name/edit`. The suffix now answers `/x.md/edit`.

    **Check your guards.** Only the middleware of the route that answers runs, so in each of these cases the middleware of the route that no longer answers does not run. If it guarded that URL, add it to the route that answers now:

    - With `/:org/admin` guarded and `/acme/*` open, `GET /acme/admin` ran the guard. It now goes to `/acme/*`, without it.
    - A WebSocket route often checks the caller in its `context()`, and only that of the route that answers runs. With `/admin/:id/:view` and `/:room/log/live`, a connection to `/admin/log/live` went to the second. It now goes to the first.
    - With `/admin/*` guarded and `/admin` open, `GET /admin` ran the guard. It now goes to `/admin`, without it. Startup warns if `/admin` has no middleware at all. With other middleware on `/admin`, such as a session, startup warns only if `/admin/*` has a guard made with `createGuard()` and `/admin` has none. Any guard on `/admin`, even a weaker one, turns the warning off, and a check written another way is not known as a guard, so look at these routes yourself. If everyone may open `/admin`, add `anyone` to its `middleware`.

    Startup does not compare WebSocket routes. To check an app, list its routes with `*`, `[...param]` or a param. For each one, look for a route with the same method, or another WebSocket route, that matches one of its URLs, and request that URL.

- [#1662](https://github.com/ecopages/ecopages/pull/1662) [`bc06f97`](https://github.com/ecopages/ecopages/commit/bc06f97e46dce90712ccbfb4ecc8b0a181dc74d7) Thanks [@andeeplus](https://github.com/andeeplus)! - A file whose whole name is one of the denied extensions, such as `.pem` or `.key`, is now denied like `server.pem`: the development server no longer serves it, a build fails when browser code imports it, and a build no longer copies it for server code that names it with `new URL()`. List it in `serverFiles` if the server must have it.

    In development, a module whose file is deleted while the server handles a request for it now counts as missing, instead of failing the request with a file read error.

- [#1644](https://github.com/ecopages/ecopages/pull/1644) [`fac9563`](https://github.com/ecopages/ecopages/commit/fac9563dd66f8f1ddeedf9ba692daf420af71b3c) Thanks [@andeeplus](https://github.com/andeeplus)! - The environment helpers, such as `isDevelopmentRuntime`, `isProductionRuntime`, `isEcopagesEnvEnabled` and `getEcopagesEnv`, and the type `EcopagesEnvironmentVariable` have their types in the published package again, from every `@ecopages/core` entry that exports them. They were `any`, or an error without `skipLibCheck`, because another file took the place of their declarations. A wrong use of one can now fail your type check. `@ecopages/core/env` is unchanged.

- [#1618](https://github.com/ecopages/ecopages/pull/1618) [`0a0bd18`](https://github.com/ecopages/ecopages/commit/0a0bd1810fa6dcec5af1c47eaf63f295beb98592) Thanks [@andeeplus](https://github.com/andeeplus)! - `createGuard()` makes a middleware that decides who may go on. It refuses with a `Response` or an `HttpError`, and lets the request through by returning `next(locals)`. Nothing behind it runs before it has decided. It works in the `middleware` list of a Page, a route and an endpoint, and inside `composeMiddleware()`.

    ```ts
    export const requireEditor = createGuard(async (ctx, next) => {
    	const user = await readUser(ctx.request);
    	if (!user) throw HttpError.Unauthorized();
    	if (user.role !== 'editor') throw HttpError.Forbidden();
    	return next({ user });
    });
    ```

    A guard that builds on others takes them first, and gets their locals:

    ```ts
    export const requireAdmin = createGuard([requireEditor], ({ locals }, next) => {
    	if (!locals.user.isAdmin) throw HttpError.Forbidden();
    	return next();
    });
    ```

    `anyone` says that everyone may go on. List it where Ecopages reports a missing guard and there should be none: on a server function, or on a route beside a guarded wildcard. It checks nothing, and it is no guard.

- [#1613](https://github.com/ecopages/ecopages/pull/1613) [`5173ac4`](https://github.com/ecopages/ecopages/commit/5173ac4c2e4a1e9bc2280db25d7a6996db38f7d9) Thanks [@andeeplus](https://github.com/andeeplus)! - Browser code can no longer import a file that may hold secrets. `ecopages build` put the content of such a file into the scripts it wrote; it now fails, and `ecopages dev` shows the same error, which lists each import with the file it leads to.

    The files are the ones the development server never serves: `.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, a file with the extension `.pem`, `.key`, `.crt`, `.cer`, `.der`, `.p12` or `.pfx`, anything inside `.git`, and a link to or from one of these. The check covers page and layout scripts, component scripts, hydrated components and the packages they import. In a TypeScript file, an import whose value is never used is removed first and does not count. With `@ecopages/react`, `fs.readFileSync(path.resolve('.env'), 'utf8')` in browser code fails too; a read that only `props` makes still works.

    To fix the error, read the value on the server, for example in the page's `props`, and return only what the browser may see. If the content is public, rename the file: `.env.json` to `settings.json`, for example. If a package ships the file, use that package on the server only. Server code still imports these files.

    A stylesheet that a Component or an HTML file declares, or that a module imports, is refused in the same way when it is one of these files or a link to one.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`e3665e8`](https://github.com/ecopages/ecopages/commit/e3665e8c54f47c0041145483e0072c2dfd9d03f9) Thanks [@andeeplus](https://github.com/andeeplus)! - A view that fails in `ctx.render()` answers with your 500 page, and the reason is logged. The visitor got the message of the error as JSON, in production too, and nothing was logged. `app.onError` gets the failure as an error that is no `HttpError`, so a handler that sends `error.toJSON()` no longer passes the message on.

    If you wrote an Integration on `IntegrationRenderer`: `createRenderError()` is gone. Throw the error itself, and `render()` adds the prefix and keeps your error as the `cause`.

- [#1677](https://github.com/ecopages/ecopages/pull/1677) [`271cb19`](https://github.com/ecopages/ecopages/commit/271cb1963539faf0fb39e42dcf8a3a7eeea02985) Thanks [@andeeplus](https://github.com/andeeplus)! - A renderer can put any value in the tree in place of a Component of another Integration: the `value` of a `resolved` `ForeignChildInterceptionResult` is now `unknown` instead of `string`. If your Integration reads it as text, check its type first.

- [#1643](https://github.com/ecopages/ecopages/pull/1643) [`ef34709`](https://github.com/ecopages/ecopages/commit/ef3470944b28705ff205febe30456e5d4ce16257) Thanks [@andeeplus](https://github.com/andeeplus)! - Both forms of `app.group()` join the prefix and the route path in the same way:

    - `app.group('/', ...)` can hold a route at `/`. It failed with `Invalid route path for GET: ""`.
    - `app.group('/api', (r) => r.get('users', ...))` registers `/api/users`. It registered `/apiusers`, so `/api/users` was not found. If your app requests `/apiusers`, change the request.
    - Doubled slashes are one slash: `/users` in the prefix `/api//` is `/api/users`.
    - An empty route path is an error in both forms. In the callback form it stood for the prefix: use `/` for that.

- [#1615](https://github.com/ecopages/ecopages/pull/1615) [`5154741`](https://github.com/ecopages/ecopages/commit/5154741877b187d642054cee0041f4e4822a6d90) Thanks [@andeeplus](https://github.com/andeeplus)! - A script with `lazy: { 'on:idle': true }` now waits until the browser is idle, for two seconds at most. Before, it loaded as soon as the page had bound it. A browser without `requestIdleCallback`, such as many versions of Safari, loads it at the page's `load` event or after two seconds, whichever is first. A click that comes before the script has loaded is lost, as before, and that time is longer now. For a script that must run early, leave `lazy` out; for a control, use `on:interaction` with `click` in the list, which keeps the first click.

    An app that lists `@ecopages/scripts-injector` in its own `package.json` needs `^0.2.0` there, so that it has one copy with core.

- [#1577](https://github.com/ecopages/ecopages/pull/1577) [`e764aff`](https://github.com/ecopages/ecopages/commit/e764aff246f89b9424782f35d9b41f0894f3b259) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/core/integration/browser-graph`, for an Integration that hydrates. `removeServerOnlyCode` removes server-only imports, the server-only options of `eco.page()` and the code only they used from a module before you compile it for the browser, and returns a source map. `createForeignBoundaryPlugin` replaces the Components of other Integrations that a browser module imports with a component of yours that keeps their server HTML.

    React uses both. Its browser modules now have source maps that lead back to the source as you wrote it. The build error for a foreign Component whose module changed while the build ran names the Integration as `react`.

    **Breaking:** `HmrStrategy` no longer has `ownsDevTransformEntrypoint`, which core never called. Answer `ownsModule(sourcePath, variant)` of your `DevTransformBundleContributor` instead.

- [#1619](https://github.com/ecopages/ecopages/pull/1619) [`91bae98`](https://github.com/ecopages/ecopages/commit/91bae984383028a47488f555295e885d5536013e) Thanks [@andeeplus](https://github.com/andeeplus)! - An Integration can add code to the server. For Integration authors:

    - `routes(context)` on the serve half returns routes the Integration answers itself. They run through the pipeline of the app's own, cross-site policy included, after the Integration is set up. They come before Pages, `app.static()` views and endpoint files. An app route with the same method and path answers in their place, with a warning, as does one with a literal path that a param of the route would take, and two Integrations with one method and path are an error. Start the path with a literal segment of your own, such as `/_orders/:id` or `/_orders/*`, so an app route that starts with a param does not come before it.
    - `listProductionServerModuleEntries()` on the Integration plugin names source files the production server graph needs besides the app's routes, as a Processor already can.
    - `browserBuilt(outputs)` on the Integration plugin runs once in a production build, when the browser scripts are written and before any Page renders. The build waits for it and fails when it does.
    - `listServerRequirements(app)` on the Integration plugin names what the app declares that only such a route can answer. An app needs a server for an Integration's route only when the list is not empty.

- [#1688](https://github.com/ecopages/ecopages/pull/1688) [`6981602`](https://github.com/ecopages/ecopages/commit/6981602fa40b18c7e19d43843b7e3bfd307d36ca) Thanks [@andeeplus](https://github.com/andeeplus)! - `IS_PRODUCTION_BUILD`, `adoptDocumentNonce` and `applyDocumentNonce` are no longer exported from `@ecopages/core/client`. What core shares only with the official packages now has entry points of its own under `@ecopages/core/internal`, which can change in any release. In your own browser code, read `process.env.NODE_ENV`, and the nonce from the `nonce` property of a script on the page.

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

- [#1620](https://github.com/ecopages/ecopages/pull/1620) [`3dcd9e1`](https://github.com/ecopages/ecopages/commit/3dcd9e13aec939a6c41ad556160c603886d490dc) Thanks [@andeeplus](https://github.com/andeeplus)! - `findLostInJson(value, path)` in `@ecopages/core/integration` finds the first value JSON would drop or change, such as a `Date` or a function, and returns what it is and where, so an Integration can refuse props the browser would not get as the server had them.

- [#1678](https://github.com/ecopages/ecopages/pull/1678) [`448c73b`](https://github.com/ecopages/ecopages/commit/448c73b6ce47f9aa428b360cd2823313b80c54ff) Thanks [@andeeplus](https://github.com/andeeplus)! - An installed package whose ES modules import their own CSS, such as `import './panel.css'`, now works: the Page that uses the component links the stylesheet. Before, the build failed with `Unknown file extension ".css"`, and so did the page in development. A package that imports images or leaves out file extensions works on the server too.

    - A Page can now link package CSS it did not link before. A package's `index` file brings the CSS of everything it exports, so import `ui-kit/button` where the package offers it.
    - Package CSS that no Page would get fails the build and names the file, for example when only an `import()` loads the package. An endpoint file (`*.api.ts`), a Generated File and `app.ts` render no document, so a package only they import loads without its CSS.
    - A standalone build no longer fails on a `'use client'` file of a linked package that does not depend on `@ecopages/react`.

- [#1707](https://github.com/ecopages/ecopages/pull/1707) [`3fe7e0e`](https://github.com/ecopages/ecopages/commit/3fe7e0e2b5d0bcc31d096a94de4742944008ec57) Thanks [@andeeplus](https://github.com/andeeplus)! - Build browser modules, integration bootstraps, and CSS for declared `eco.component({ island })` components reachable from `app.ts` or Endpoint files (`pages/**/*.api.*`), and stamp them as Island Hosts in `ctx.renderPartial()`.

    Rendering a declared `island` component in production without a built browser module now throws an error naming the component file instead of silently falling back to static HTML. If you hit this error, import the component from `app.ts`, an Endpoint, or a Page so `ecopages build` includes it, or remove `island` if it should render as static HTML. Non-island `eco.component()` modules imported only by server code are not pulled into the browser build.

- [#1709](https://github.com/ecopages/ecopages/pull/1709) [`e763c8a`](https://github.com/ecopages/ecopages/commit/e763c8acdbb8812b3de9122e8f95f948ba088077) Thanks [@andeeplus](https://github.com/andeeplus)! - Deliver a partial View's stylesheets and scripts with `ctx.renderPartial()`, and expose its HTML and asset URLs through `ctx.renderPartialData()`. Use `applyPartial()` to load assets before the swap and mount React, Solid, and Lit content. Rebuild before upgrading a production server to record partial assets.

- [#1683](https://github.com/ecopages/ecopages/pull/1683) [`99942db`](https://github.com/ecopages/ecopages/commit/99942db5cd64578bcfc069936f90e70fd40ff040) Thanks [@andeeplus](https://github.com/andeeplus)! - A capability of a Processor that names no `extensions`, or `*`, takes the usual files of its kind: `.css` for a `stylesheet`, the common image formats for an `image`, and none for a `script`. It took every file before, also in `canProcessAsset()`. In `ecopages dev`, an app with such a Processor treated every edit as an edit of that Processor's assets: the page did not update, and a new Page got no route. To take other files too, name them beside `*`: `['*', '*.scss']`. A list without `*` takes only what it names.

    An extension with two dots, such as `*.module.css` or `*.lottie.json`, takes the files that end in it. It took none before.

- [#1610](https://github.com/ecopages/ecopages/pull/1610) [`71807bc`](https://github.com/ecopages/ecopages/commit/71807bc00f8e1d2e17415ed7da3daadd622e61f5) Thanks [@andeeplus](https://github.com/andeeplus)! - A Processor with the `image` capability can load the images modules import. Implement `loadAsset(file)`, and `import plant from './plant.jpg'` gives the importer what it returns, on the server and in the browser. Core calls it for the files that capability matches: its extensions, or the common image formats when it names none or `*`, and its `filter`. An imported image that no Processor loads, or that does not exist, fails the build with the image and its importer named.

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

- [#1685](https://github.com/ecopages/ecopages/pull/1685) [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805) Thanks [@andeeplus](https://github.com/andeeplus)! - An export that needs a Node built-in or a `.server` module is no longer `undefined` without a word when browser code uses it. A production build fails and names the export and its module, also when the import goes through a path alias. In development, calling it throws an error that says it is server-only. A server-only `import()` or `require()` counts like a static import.

    `export type * from './user.server'` and `export { type User } from './user.server'` no longer fail the browser build.

- [#1709](https://github.com/ecopages/ecopages/pull/1709) [`ec964ff`](https://github.com/ecopages/ecopages/commit/ec964ff3816c1af6a18de2d48d2ddd07a59cf6ec) Thanks [@andeeplus](https://github.com/andeeplus)! - Mount React and Solid Island Hosts when a DOM swap inserts them. Dispose detached top-level hosts and preserve nested hosts while their owner keeps them. Use `mountIslands(root)` and `unmountIslands(root)` from `@ecopages/core/client` to manage a subtree explicitly.

- [#1713](https://github.com/ecopages/ecopages/pull/1713) [`e223705`](https://github.com/ecopages/ecopages/commit/e2237055266ecf80cc2542c796373a0965bcdf01) Thanks [@andeeplus](https://github.com/andeeplus)! - Links between Solid Pages navigate in the browser without any setup. The Layouts both Pages declare stay: their signals, elements and context live on, and their props get the values of the next Page. `useRouter` from `@ecopages/solid/router` navigates from code and tells whether a navigation is running.

    To upgrade, remove `@ecopages/browser-router` and the script that starts it when every Page of your app is a Solid Page that hydrates. Then check your styles: an `<eco-solid-outlet>` with `display: contents` stands around the children of each Layout, so a child selector such as `.layout > main` no longer matches an element the Page renders.

    - A [lazy script](https://ecopages.app/docs/core/components#lazy-browser-scripts) of a Solid Component does not load after a navigation between Pages that share a Layout. Declare it without `lazy`.
    - Pass options as `solidPlugin({ router: { viewTransitions: false } })`.
    - `router: false` loads a full page for each link, and `router: { persistLayouts: false }` renders the Layouts anew.
    - With `hydratePages: false` there is no client router, and turning it on is an error.

    For authors of a client router, `requestHandoff` gives a document to `browser-router` when the runtime it names is not on the page, and `includeBodyScripts` of `commitNavigationPage` also takes a predicate.

- [#1580](https://github.com/ecopages/ecopages/pull/1580) [`8d51b62`](https://github.com/ecopages/ecopages/commit/8d51b626502116bcafcd12847ba2396f4f23284b) Thanks [@andeeplus](https://github.com/andeeplus)! - The Foreign Boundary rewrite writes plain export names in its imports where it wrote quoted ones, since Solid's compiler reprints quoted ones as invalid code. A production start leaves `@solidjs/compiler` out, as it does other build tools. In development, an edit to a module that a hydrated Page of another Integration shows only as static HTML now reloads the page. A custom HMR strategy that sends `update` events can say which Pages they reach with `updatesPage(filePath, pageFile)`; the default is every page. `findVersionedUrl` in `@ecopages/core/dev-client` gives the URL the document preloads a module at, so an Integration's development bootstrap can import the instance that other modules use. `readJsxImportSourcePragma` in `@ecopages/core/integration` reads the JSX runtime a module names.

- [#1693](https://github.com/ecopages/ecopages/pull/1693) [`ba1ea3e`](https://github.com/ecopages/ecopages/commit/ba1ea3e48625e7a3301b7c73477583093140ecfc) Thanks [@andeeplus](https://github.com/andeeplus)! - A component of Solid's `lazy` now renders on the server and hydrates in the browser. Before, a render that had to hydrate one failed with `lazy() called but no asset manifest is set`. The page preloads its file, except for an island that waits for a trigger. Write the import in the call, as in `lazy(() => import('./chart'))`: the server render fails on a form it cannot read and names the file and line.

    For authors of an Integration, core adds `build.exposeImport(specifier)` to build plugins, and `toBrowserImportKey` and `resolveBrowserImport` to `@ecopages/core/integration`.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`dffb625`](https://github.com/ecopages/ecopages/commit/dffb62566dcbb0bfe253a8f5d149ca441a91b7c7) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `ECOPAGES_DIST_DIR` and `ECOPAGES_WORK_DIR` from the environment types: nothing reads them. Set `distDir` and `workDir` in `eco.config.ts`. The build error of an Integration that has `compilePageModule()` without `serializeCompiledPageModule()` names the Integration.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb) Thanks [@andeeplus](https://github.com/andeeplus)! - Disconnect a WebSocket client that does not read: once more than 16 MiB wait to be sent to it, the next message ends the connection and `onClose` runs with code 1006. The server logs a warning, once for each route. Send large data with `sendStream()`, which waits for the client.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`02f388b`](https://github.com/ecopages/ecopages/commit/02f388b8f6ff0166fded32cbaa3e0c268d5621f0) Thanks [@andeeplus](https://github.com/andeeplus)! - A WebSocket message from a client is limited to 1 MiB; before, the limit was 100 MiB. A larger one closes the connection with code 1009, which `onClose` receives, and the server logs a warning, once for each route. For a route that takes larger messages, set `maxMessageSize` on it, a whole number of bytes up to 536870888: `app.websocket('/upload', { maxMessageSize: 32 * 1024 * 1024, onMessage })`.

### Patch Changes

- [#1681](https://github.com/ecopages/ecopages/pull/1681) [`a4966c4`](https://github.com/ecopages/ecopages/commit/a4966c46477fea7b97ca61fd728dab856dfb7c61) Thanks [@andeeplus](https://github.com/andeeplus)! - Stopping an app is reliable in more cases:

    - A server that `app.start()` started again while `app.stop()` was still running handles `SIGTERM` and `SIGINT` again. The next signal ended the process at once, with open requests cut off and no `onStop()` callback run.
    - After an `app.start()` that failed, also because the port was taken, a program that goes on without the app gets the signals back, and `app.stop()` runs the `onStop()` callbacks.
    - Async work in the `onMessage`, `onClose` and `onError` hooks of a WebSocket may finish before the `onStop()` callbacks run. A write in `onClose` was lost when a callback closed the database.
    - A cached page that is rendering for a visitor who left may finish before the callbacks too.

- [#1649](https://github.com/ecopages/ecopages/pull/1649) [`7fd8df9`](https://github.com/ecopages/ecopages/commit/7fd8df973c5a334f8e8f498043a72dd49abbcfee) Thanks [@andeeplus](https://github.com/andeeplus)! - A Generated File now replaces a file the framework writes by default. `src/pages/robots.txt.file.ts` or `src/pages/404.html.file.ts` used to fail the build, because the default `robots.txt` or built-in error page was already in the output. The built-in files are now written last, only where the app wrote none, and an error response in `ecopages dev` and `ecopages start` uses the Generated File named after its status too: `400`, `401`, `403`, `404`, `409` or `500`, as in `404.html.file.ts`. Two files of your own for one path still fail the build.

- [#1716](https://github.com/ecopages/ecopages/pull/1716) [`cf5f7bb`](https://github.com/ecopages/ecopages/commit/cf5f7bb5b7b158f4ed2cc8bb8587a6f7da47225c) Thanks [@andeeplus](https://github.com/andeeplus)! - Show the page of the URL when the visitor goes back or forward after a reload, before the client router has started. The URL changed and the old page stayed.

    Two more changes come with it in `browser-router`. A page that redirects when the visitor goes back to it now shows its final URL. A navigation leaves `null` in `history.state`, as the React and Solid routers do, where it left `{}`, and one that replaces the entry with the same URL keeps the state it has.

- [#1682](https://github.com/ecopages/ecopages/pull/1682) [`f55afde`](https://github.com/ecopages/ecopages/commit/f55afde90a4b7235cf7f0c1db0247adfabe1d949) Thanks [@andeeplus](https://github.com/andeeplus)! - In a built app, an installed package that the build compiles into the server, such as one published as TypeScript, can read the files beside its code by `import.meta.url`, `import.meta.dirname` or `__dirname`. The server looked for them in `dist/server`.

- [#1653](https://github.com/ecopages/ecopages/pull/1653) [`9d1d8f9`](https://github.com/ecopages/ecopages/commit/9d1d8f908d167b9d15e35266f40eae380c97cf28) Thanks [@andeeplus](https://github.com/andeeplus)! - The `Missing Html template` error no longer suggests a file that can build empty pages. In an app with MDX only, it now says to write `src/includes/html.mdx` as MDX markup, with no `export default`, or to add `src/includes/html.html`.

- [#1653](https://github.com/ecopages/ecopages/pull/1653) [`d73a733`](https://github.com/ecopages/ecopages/commit/d73a733bee990fff1029dfeaa85a486ff8b56046) Thanks [@andeeplus](https://github.com/andeeplus)! - The published package no longer holds test fixtures.

- [#1653](https://github.com/ecopages/ecopages/pull/1653) [`400eb34`](https://github.com/ecopages/ecopages/commit/400eb34f4f4ad9f59ae1d2d44a77a006b49184de) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages preview` serves only the files of the build. When the build wrote a server, it now says so in its output and names `ecopages start`, on the first request with a method other than `GET` or `HEAD`, or the first `GET` with no file for one of the app's routes.

- [#1653](https://github.com/ecopages/ecopages/pull/1653) [`1c7af0f`](https://github.com/ecopages/ecopages/commit/1c7af0f957eda1fad6dd6ffad15514278f49e493) Thanks [@andeeplus](https://github.com/andeeplus)! - The published types of core no longer import `ws`, which ships without types of its own. An app with `skipLibCheck: false` no longer gets the error `TS7016` for `ws`.

- [#1633](https://github.com/ecopages/ecopages/pull/1633) [`bf027b2`](https://github.com/ecopages/ecopages/commit/bf027b20d2f22cfbd8249cad2dd11b6a58d60acc) Thanks [@andeeplus](https://github.com/andeeplus)! - The error about browser code that uses a file such as `.env.json` names the importing file correctly when the app is in a folder with a `#` in its name, and suggests reading the value in the page's `props`. In development, a browser script that calls `require('./.env.json')` now shows this error too.

- [#1607](https://github.com/ecopages/ecopages/pull/1607) [`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb) Thanks [@andeeplus](https://github.com/andeeplus)! - The development server refuses a file it does not serve, such as `.env.json`, in the packages browser code imports too, whether the package exports the file or one of its modules imports it. The import fails with an error that names the file and what imports it.

    An import such as `#name` that `package.json` maps to another package resolves again when the importing package is reached through a link.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`01a2bb6`](https://github.com/ecopages/ecopages/commit/01a2bb619226d1f35e424af567592c918467d729) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, an edit to the HTML template shows on an open page that uses the React client router, and an error page of a page that hydrates loads the page again once the error is fixed. Both needed a manual reload.

- [#1650](https://github.com/ecopages/ecopages/pull/1650) [`90dab0e`](https://github.com/ecopages/ecopages/commit/90dab0e38ccd8e9fef5eb833376161453d60f6eb) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix the dev server missing a save to a file of a linked package made while the first Page that reads it was being built.

- [#1707](https://github.com/ecopages/ecopages/pull/1707) [`bd5e290`](https://github.com/ecopages/ecopages/commit/bd5e29007198e087863b5ef83fa0dde4872879cf) Thanks [@andeeplus](https://github.com/andeeplus)! - Include Endpoint files (`pages/**/*.api.*`) in the server entry graph scan during `ecopages build` so views imported only by Endpoints are recorded in `server-modules.json` and have their production stylesheets, scripts, and island modules built.

- [#1675](https://github.com/ecopages/ecopages/pull/1675) [`9df0065`](https://github.com/ecopages/ecopages/commit/9df0065999a56cff3a43c351b780c19f6be38d36) Thanks [@andeeplus](https://github.com/andeeplus)! - A Component of another Integration keeps its server HTML in a React page when the modules that import it import each other. Depending on the order of the imports, the page could load such a module without the boundary around that Component.

    The same goes for `import * as ui from './components'` when that file re-exports components of several Integrations from one other file: all of them render, not only when the first one is of another Integration. It also holds for a namespace that a second file exports under another name.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb) Thanks [@andeeplus](https://github.com/andeeplus)! - The hot-update socket of the dev server closes a client that sends a message over 64 KiB.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`cde62f5`](https://github.com/ecopages/ecopages/commit/cde62f559cc35b1709f6b3ad5666f9db17682b89) Thanks [@andeeplus](https://github.com/andeeplus)! - On Bun, a handler that returns `Response.error()` no longer stops the server; it gets HTTP 500, as on Node. In development, an error that a Processor's watch `onError` throws is logged instead of ending the dev server.

- [#1684](https://github.com/ecopages/ecopages/pull/1684) [`91d4ab3`](https://github.com/ecopages/ecopages/commit/91d4ab317e32af041884d6f5974a39a99c654a44) Thanks [@andeeplus](https://github.com/andeeplus)! - After a client navigation, `data-eco-rerun` scripts that are modules or have `defer` run after the scripts in the body, as on a page load. A script that hydrates the new page could start before the body had left the data for it. Classic `data-eco-rerun` scripts still run before the body scripts.

    A visitor who leaves a React Page before its script has loaded, for a page without React, no longer causes the error "The React Page could not start" there.

- [#1673](https://github.com/ecopages/ecopages/pull/1673) [`02cabb3`](https://github.com/ecopages/ecopages/commit/02cabb34878c9e12ecd50403942d9866d0c0b2d2) Thanks [@andeeplus](https://github.com/andeeplus)! - A relative `@import` in a partial that cannot be inlined, such as one of a missing file, now names the same file after the partial's CSS moves to the stylesheet that imports it. Before, it kept the path as written, so it named another file, whose CSS could be inlined instead. PostCSS does the same for a partial in a linked folder. The warnings for such an `@import` now say that it is not inlined.

- [#1632](https://github.com/ecopages/ecopages/pull/1632) [`5591a8e`](https://github.com/ecopages/ecopages/commit/5591a8e0d2993d13081f309c37b324652fd5aedb) Thanks [@andeeplus](https://github.com/andeeplus)! - Names every JavaScript object inherits are read as plain text: `&constructor;` in an HTML title stays as written, and docs-kit accepts a code tab labelled `User.constructor` and a collection named `constructor`.

- [#1678](https://github.com/ecopages/ecopages/pull/1678) [`f6b61cd`](https://github.com/ecopages/ecopages/commit/f6b61cd057e1d7d0cd18a6a4b9c418bd368ef3fc) Thanks [@andeeplus](https://github.com/andeeplus)! - Installed component libraries work in more cases:

    - In development, a package that both a Page and a generated module import loads once in the browser. It could load twice, and a React context then had no value.
    - Browser code that reads an environment variable Ecopages does not define, such as `process.env.MY_FLAG`, gets `undefined`. It failed with `process is not defined`.
    - A package that imports an image which no Processor loads fails the build with the Processor to add, not with `Unknown file extension`.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`179280d`](https://github.com/ecopages/ecopages/commit/179280d8ad3bd69e48de2dfdfb16f61697b5bc09) Thanks [@andeeplus](https://github.com/andeeplus)! - A production server spends less time on a large page: it no longer parses the finished HTML to add the `eco-browser-build` meta. The meta is now the first element of `<head>`, where it was the last, and a copy in your own markup stays in the page, unused. It also gets past large inline scripts faster, such as the data of server components.

- [#1709](https://github.com/ecopages/ecopages/pull/1709) [`b2e38a7`](https://github.com/ecopages/ecopages/commit/b2e38a7a7220f59b362337cc09c87b9bbc52b227) Thanks [@andeeplus](https://github.com/andeeplus)! - Restore lazy Island Host triggers when a parent detaches and reinserts a waiting host.

- [#1685](https://github.com/ecopages/ecopages/pull/1685) [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805) Thanks [@andeeplus](https://github.com/andeeplus)! - A package linked from a workspace gets its own version of a dependency on the server when it lists another version in its `dependencies` than the app has. It got the app's version. A peer dependency, such as React, is still the app's, and so is a dependency of the same version.

- [#1634](https://github.com/ecopages/ecopages/pull/1634) [`f6ecb96`](https://github.com/ecopages/ecopages/commit/f6ecb96c130068dbf4d6d58b954c97f1cbcd576b) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, an open page shows the fix of an error in a linked workspace package without a reload. When the dev server had restarted with the error in it, it did not notice the fix.

- [#1685](https://github.com/ecopages/ecopages/pull/1685) [`94e71f9`](https://github.com/ecopages/ecopages/commit/94e71f97499ee25e59fa2f70ca79b7d722316ebd) Thanks [@andeeplus](https://github.com/andeeplus)! - A `.mts` or `.cts` module that components of two Integrations import, and that imports a Component of one of them, builds: it was read as JavaScript and did not parse. The same holds for what the `onLoad` of a build plugin returns for such a file without a `loader`.

- [#1678](https://github.com/ecopages/ecopages/pull/1678) [`489d085`](https://github.com/ecopages/ecopages/commit/489d085d3e987c0d6912f5d5c309223a396d665a) Thanks [@andeeplus](https://github.com/andeeplus)! - A workspace package of npm or Yarn, listed with a range such as `"*"` in place of `workspace:`, is bundled into the server build like a pnpm one. Before, its compiled files were loaded as installed code, which no build plugin changes.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`c2e3ea6`](https://github.com/ecopages/ecopages/commit/c2e3ea6f6d6fda5bead8d588af1eadfd85aa3562) Thanks [@andeeplus](https://github.com/andeeplus)! - A `rel` in the `attributes` of a stylesheet, such as `alternate stylesheet`, takes effect. Every stylesheet link was written with a second `rel="stylesheet"`, and the browser read that one.

- [#1683](https://github.com/ecopages/ecopages/pull/1683) [`2ba428d`](https://github.com/ecopages/ecopages/commit/2ba428d2279fc33382b5f968f1b19e8f0532c4d6) Thanks [@andeeplus](https://github.com/andeeplus)! - A package can import its own CSS through the `imports` field of its `package.json`, such as `import '#styles/panel.css'`. An installed package that imports a stylesheet that is not CSS, such as `./button.scss`, fails the build and names the file, where a Page linked the uncompiled source.

- [#1678](https://github.com/ecopages/ecopages/pull/1678) [`03811a8`](https://github.com/ecopages/ecopages/commit/03811a82b7a94023be9f76ff1fbef790623a5c7b) Thanks [@andeeplus](https://github.com/andeeplus)! - A Page can throw a `Response`, such as a redirect, while it renders. It answered with a 500 before. A static build that meets one says to set `cache: 'dynamic'`.

    A cached Page that starts to redirect or answer with a 4xx no longer keeps its old HTML: the next revalidation removes it.

    The React renderer no longer logs an error that fails the whole render, which core logs or answers.

- [#1633](https://github.com/ecopages/ecopages/pull/1633) [`68c67f4`](https://github.com/ecopages/ecopages/commit/68c67f46139d032691a61b1823fd6e16ce62dadf) Thanks [@andeeplus](https://github.com/andeeplus)! - A `.pcss` or `.postcss` file can be imported with `@import` like a `.css` file. In development, an edit to one now rebuilds the stylesheets that import it, and creating one that was missing does too.

- [#1650](https://github.com/ecopages/ecopages/pull/1650) [`e425ae7`](https://github.com/ecopages/ecopages/commit/e425ae7c23857c641b910ccfadd1db28b23207bf) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a page in development that stayed without updates when the dev server restarted right after sending it, such as when you reload as you save a file that restarts the server. The page now reloads once the server is back. Under a Content Security Policy from the app's `headers` config, one that limits scripts without naming a nonce for them, or one in a `<meta>` of a document without a `<head>`, the page loads the recovery script from the server instead, and stays without updates if the server is gone before it asks.

- [#1674](https://github.com/ecopages/ecopages/pull/1674) [`523f7bf`](https://github.com/ecopages/ecopages/commit/523f7bf4f9f88ff86e632e83176c54eddd972a0c) Thanks [@andeeplus](https://github.com/andeeplus)! - Clicks made on a React island before its script has run are no longer lost. A small inline script records them, only on pages with a React island, and they run once the island hydrates, with or without a trigger. A component such a click starts also keeps the events its `on:interaction` names while its code loads. A click the browser already acted on, such as on a link, a submit button or a checkbox, is not run again.

    If your site sends a `Content-Security-Policy` without `'unsafe-inline'` on pages that have no nonce, such as static ones, add `'sha256-jH40mnuTsCiEAFj6Xk3Y2QZpxdGS5S6BMB1GxFck0gg='` to `script-src` to allow the script. Without it the browser reports the script and early clicks stay lost.

- [#1680](https://github.com/ecopages/ecopages/pull/1680) [`ade935e`](https://github.com/ecopages/ecopages/commit/ade935ea3382555463076f1fc669c0e15416346b) Thanks [@andeeplus](https://github.com/andeeplus)! - A quick click away from a React Page no longer leaves an empty page. When the visitor left before React had rendered for the first time, that render still ran later and cleared the page they had moved to. A Page now renders for the first time as it starts, in the same step.

    Two rarer causes of an empty page are gone too:

    - A React Page removed a stylesheet as it left, and the next page needed it. The router puts the stylesheet back.
    - `@ecopages/browser-router` could not finish a page that a React Page handed to it. It now loads the document, also where the click did nothing before, as when the browser refused another history entry.

    An island removed while it waits for data no longer keeps its listeners. Content of another Integration in a React Page starts a search for islands only when it contains one.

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

- [#1684](https://github.com/ecopages/ecopages/pull/1684) [`93e4181`](https://github.com/ecopages/ecopages/commit/93e4181d8d6c7dd6b30c4961ced89a49f56edaa3) Thanks [@andeeplus](https://github.com/andeeplus)! - The server says more when a component inside a `<Suspense>` boundary cannot do what it was written for:

    - A redirect or a 4xx `HttpError` thrown inside a boundary, also by a server component and on a Page with `stream: true`, still shows the fallback with the status `200`, and now gives a warning that says where to throw it. The other Integrations that stream give the same warning. React logged it as an error with a stack before, and a server component only gave a digest.
    - A boundary that React moves out of line fails the render in an island, a Layout and a partial too, with the error a Page already gives. Before, the fallback stayed on the page under a strict Content Security Policy, and the island did not hydrate.

    In `ecopages dev`, a React component inside a component of another Integration warns once, with its file and the prop, when a prop does not travel as JSON, such as a `Date` or a function. The browser gets what JSON makes of it: a date becomes a string, and a function is left out.

- [#1678](https://github.com/ecopages/ecopages/pull/1678) [`016aaa4`](https://github.com/ecopages/ecopages/commit/016aaa40c9249cc62600dc9971e4a9391549ff01) Thanks [@andeeplus](https://github.com/andeeplus)! - A module added to the server graph after its first build, such as a route built in development, can import the named exports of a CommonJS module the graph already holds, such as one of a workspace package. A build plugin's `onResolve` gets `isRequire` for a `require()`, and an import of a declared package that resolves to an id with a query stays in the server build instead of loading at runtime. In such a variant, `import.meta.url` and a file named beside the source work as in the module itself.

    A build plugin can set `runsFirst` to be asked before the alias resolver and the other app plugins, and may call `build.resolve()` in `onResolve`. A server module that names an installed compiled file by its absolute path leaves it to the runtime, as an import of its package does, and a standalone build copies that package, also when the graph loads another version of it by name.

- [#1626](https://github.com/ecopages/ecopages/pull/1626) [`a75873f`](https://github.com/ecopages/ecopages/commit/a75873fb393fe9824fb3a0724a1632db1b173107) Thanks [@andeeplus](https://github.com/andeeplus)! - Links to a part of the same page, such as a "Skip to content" link, no longer load the page again. The reload could take the keyboard focus away from the element the link had just moved it to. Going back from such a link does not load the page either.

- [#1711](https://github.com/ecopages/ecopages/pull/1711) [`7584104`](https://github.com/ecopages/ecopages/commit/758410475642f563230f5555df006432c1099f4b) Thanks [@andeeplus](https://github.com/andeeplus)! - Try a Solid Island whose module failed to load again after a client navigation that keeps its element.

- Show the current CSS after a stylesheet edit in development in four cases that kept old styles on the page:

    - An edit to a partial of the main Tailwind stylesheet now also refreshes the main stylesheet when other stylesheets of the app use `@apply`. With the Lightning CSS preset only those others were rebuilt.
    - With the PostCSS Tailwind v4 preset, stylesheets that use `@apply` follow edits to the `@theme inline`, `@utility` and `@custom-variant` rules of the main stylesheet and its imports. When those files are in a linked workspace package, an edit restarts the development server.
    - A stylesheet file that an Integration puts inline in the page is refreshed too.
    - When a stylesheet fails together with every stylesheet that imports it, the error is shown.

    The stylesheet Processor contract (`@ecopages/core/processor/contract`) now expects an edit to a nested `@import` to refresh the stylesheet in between too, where it expected the opposite before.

- [#1628](https://github.com/ecopages/ecopages/pull/1628) [`9007d90`](https://github.com/ecopages/ecopages/commit/9007d90d11af19c73c0ff555daaca54d075220ed) Thanks [@andeeplus](https://github.com/andeeplus)! - A navigation is animated when a page has an element with `data-eco-transition` only. Before, one of the two pages also needed an element with `data-view-transition`.

- [#1617](https://github.com/ecopages/ecopages/pull/1617) [`2dac476`](https://github.com/ecopages/ecopages/commit/2dac476e2fa31c0b900eb43f5385d5100fcf1cf8) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix three types that rejected valid apps:

    - `defineConfig(() => ({ build: { standalone: false } }))` compiles; the option was read as `boolean` in a factory without parameters.
    - `app.notFound()`, `app.serverError()`, `app.errorPage()` and the other error page methods accept a view that takes no props.
    - `eco.layout()` accepts `children` wider than the element the Layout returns, so `eco.layout<string, LayoutProps<unknown>>` can wrap Pages of several Integrations.

- [#1692](https://github.com/ecopages/ecopages/pull/1692) [`81a7631`](https://github.com/ecopages/ecopages/commit/81a76314a5d7b6029fd5fcc66759f1dab4466eae) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, undoing an edit to a `'use client'` file, or restoring it after an error, renders the restored file. The server kept the edited version until the file got new content.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67) Thanks [@andeeplus](https://github.com/andeeplus)! - WebSocket messages keep their order, and an async `onConnect` loses none:

    - Messages a client sends while an async `onConnect` runs are passed to `onMessage` afterwards. A client that sends more than 1000 messages in that time, or more bytes than 1 MiB or the route's message limit, whichever is larger, is closed with code 1008. A route without `onMessage` ignores them.
    - `onClose` runs for every connection whose `onConnect` succeeded, also when the client left while it ran.
    - Messages sent after a `Blob`, and `close()`, wait until the `Blob` is sent.
    - `sendStream()` reads the stream as fast as the client receives it, instead of holding all of it in memory. When the client leaves, the stream is cancelled and the promise resolves.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb) Thanks [@andeeplus](https://github.com/andeeplus)! - The server pings each WebSocket connection every 30 seconds and ends one that is silent: it has not answered by the next ping and has sent nothing since, so `onClose` also runs for a client that vanished. A slow connection that is still sending or receiving is kept.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix WebSocket handling that let one client make the server stop, or hold ever more of its memory by not reading what was sent to it. Apps with an `app.websocket()` route should upgrade.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb) Thanks [@andeeplus](https://github.com/andeeplus)! - After a WebSocket handler calls `socket.close()`, no further message reaches `onMessage`.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb) Thanks [@andeeplus](https://github.com/andeeplus)! - An `HttpError` below 500 thrown by a WebSocket route's `context()`, and an invalid WebSocket frame, are logged at debug level.

- [#1659](https://github.com/ecopages/ecopages/pull/1659) [`f5fb152`](https://github.com/ecopages/ecopages/commit/f5fb1524523b6e07109bd95d13d4e0ff1d58d632) Thanks [@andeeplus](https://github.com/andeeplus)! - On Bun, an `app.websocket()` route whose `context()` waits, for a database or a session lookup, opens its connections, and a client that was slow for a while receives the rest of its messages.
- Updated dependencies [[`8ec100d`](https://github.com/ecopages/ecopages/commit/8ec100ddd67fdf188f0dfbd296fa648a2540a564), [`42ea6ce`](https://github.com/ecopages/ecopages/commit/42ea6cefc215407ac701bb8489b1e5ea70eab4ef), [`704e109`](https://github.com/ecopages/ecopages/commit/704e109934f8d529d6892705626fe9b674edce94), [`1e1ae29`](https://github.com/ecopages/ecopages/commit/1e1ae292703767f4cde4a3d2378b5d5cf9bb1c56), [`d7dfecd`](https://github.com/ecopages/ecopages/commit/d7dfecd753524c9bbf30c9f7dcb9684e2069dc90)]:
    - @ecopages/dev-toolbar@0.18.0
    - @ecopages/file-system@0.18.0

## 0.17.1

### Patch Changes

- [#1607](https://github.com/ecopages/ecopages/pull/1607) [`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb) Thanks [@andeeplus](https://github.com/andeeplus)! - The development server refuses a file it does not serve, such as `.env.json`, in the packages browser code imports too, whether the package exports the file or one of its modules imports it. The import fails with an error that names the file and what imports it.

    An import such as `#name` that `package.json` maps to another package resolves again when the importing package is reached through a link.

- Show the current CSS after a stylesheet edit in development in four cases that kept old styles on the page:

    - An edit to a partial of the main Tailwind stylesheet now also refreshes the main stylesheet when other stylesheets of the app use `@apply`. With the Lightning CSS preset only those others were rebuilt.
    - With the PostCSS Tailwind v4 preset, stylesheets that use `@apply` follow edits to the `@theme inline`, `@utility` and `@custom-variant` rules of the main stylesheet and its imports. When those files are in a linked workspace package, an edit restarts the development server.
    - A stylesheet file that an Integration puts inline in the page is refreshed too.
    - When a stylesheet fails together with every stylesheet that imports it, the error is shown.

    The stylesheet Processor contract (`@ecopages/core/processor/contract`) now expects an edit to a nested `@import` to refresh the stylesheet in between too, where it expected the opposite before.

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.17.1
    - @ecopages/file-system@0.17.1

## 0.17.0

### Minor Changes

- [#1578](https://github.com/ecopages/ecopages/pull/1578) [`b8f2f39`](https://github.com/ecopages/ecopages/commit/b8f2f39424c1a9c002626b4a4e377f02f79ef08c) Thanks [@andeeplus](https://github.com/andeeplus)! - `ctx.response.empty()` answers without a body and keeps the headers you set. It sends 204 unless you set another status, so `ctx.response.empty()` replaces `new Response(null, { status: 204 })`, and `ctx.response.status(304).headers({ ETag: etag }).empty()` answers a 304.

    `json()`, `text()`, `html()` and `error()` now throw an error that names `empty()` when the status is 204, 205 or 304, which allow no body. On Node they threw `Invalid response status code 204` before.

    `ctx.response.status(200).redirect(url)` and `.status(200).error(data)` now send the 200 you set. Before, they sent 302 and 500.

- [#1597](https://github.com/ecopages/ecopages/pull/1597) [`53e597f`](https://github.com/ecopages/ecopages/commit/53e597f5fddb48f76ce4a24c82840e389f8753aa) Thanks [@andeeplus](https://github.com/andeeplus)! - A production build copies the file a server module names with a literal `new URL('./file', import.meta.url)` into `dist/server/`, so the URL works in production as it does in development. Before, it pointed beside the built module, where the file was missing, unless `serverFiles` listed it. Use the copy for reading only, since each build replaces it. A URL of a local database copies the data of the machine that builds into `dist/server/`, and with it into the deploy: keep a file the server writes to outside `dist/`, at an absolute path from an environment variable. A URL of a file that `serverFiles` lists leads to that copy, whatever folder the URL names.

    Folders, sockets and pipes, files outside the workspace, TypeScript and JSX files, and the files the development server refuses to serve (`.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, keys and certificates by extension, and `.git`) are not copied; list a file in `serverFiles` when the server needs it. The build now warns, with the module and line, about these, about a file it cannot read, and when a path built from `import.meta.dirname` or `import.meta.filename`, or a URL with a computed part, names something the built server will not find.

    `serverFiles` copies the file a link leads to. Before, it copied the link, which led out of `dist/`.

    The development server and the build refuse a path that reaches a file through a link with such a name, for example a `.env` that is a link to `env/production`. Before, the development server judged a link by its target's name alone.

- [#1574](https://github.com/ecopages/ecopages/pull/1574) [`9314bb3`](https://github.com/ecopages/ecopages/commit/9314bb39824863bb11e44da25fa3b8caf24116e1) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a Page whose Integration has a `buildIslandClientAssets` hook, such as a React Page, now also loads the islands of other Integrations that have the hook. Before, core called only the hook of the Page's Integration, so an island of a custom Integration on a React Page was never hydrated.

    **Breaking:** a `buildIslandClientAssets` hook now returns only `{ processedAssets }`. Core resolves the lazy triggers from the assets of every hook, so the `applyPendingLazyTriggers` option of a renderer hook factory is gone. In a custom Integration, remove `lazyTriggers` from the returned object and the call that made it.

- [#1578](https://github.com/ecopages/ecopages/pull/1578) [`cb6fd5c`](https://github.com/ecopages/ecopages/commit/cb6fd5c7f31fabdbd04aa0e4be61164e0651ee0f) Thanks [@andeeplus](https://github.com/andeeplus)! - An MDX Page that declares `cache` or `stream` on its `config`, or exports `stream`, now fails the build and the page in development, as `export const cache` and `middleware` already did. Core ignored them before, so the page was static and did not stream. Import the MDX file into an `eco.page()` Page that declares them, and keep it outside `src/pages`.

- [#1599](https://github.com/ecopages/ecopages/pull/1599) [`c4a7e19`](https://github.com/ecopages/ecopages/commit/c4a7e19399289b02b35c03f89207a94c0d284826) Thanks [@andeeplus](https://github.com/andeeplus)! - The server of a build stops in order on `SIGTERM` and `SIGINT`. It takes no new connections, lets open requests finish for up to 6 seconds, runs the new `app.onStop()` callbacks, tears the Integrations down and exits with code 0, all within 9 seconds. Before, the signal cut every open response off.

    ```ts
    const app = await createApp();
    app.onStop(() => database.close());
    await app.start();
    ```

    **If your app listens for `SIGTERM` or `SIGINT` itself**, the server no longer waits for that listener before it ends the process. Move the work into `app.onStop()`, or pass `createApp({ stopSignals: false })` to keep handling the signals yourself. This holds for a program that imports `dist/server/app.mjs` too.

    The callbacks also run for `app.stop()` and before `ecopages dev` restarts the server. `app.stop(false)` now waits at most 6 seconds for open requests, where it waited for every connection to end, and `app.stop()` rejects when the stop takes longer than 9 seconds.

- [#1578](https://github.com/ecopages/ecopages/pull/1578) [`753a950`](https://github.com/ecopages/ecopages/commit/753a950e14effc64358734a97c954ba3e07b0891) Thanks [@andeeplus](https://github.com/andeeplus)! - A page no longer shows `[object Promise]`:

    - A promise in the `html` template of a Lit Page or component is awaited and its content is shown, also in an attribute, a list or a directive. An element still receives a promise passed to its property.
    - A promise in the template of a `LitElement` is an error that names the element, because Lit cannot show it in the browser either. Pass the loaded data as a property, or use `until(promise, placeholder)`.
    - A promise passed as `children` to a component of another Integration is awaited in Lit, and an async component in KitaJS and standalone MDX. `AutoSuspense` around it is no longer required.

    Several children passed from standalone MDX to a component of another Integration now arrive as markup. Before, they failed the render or showed as text.

    For a custom Integration, the `normalizeForeignChildProps` hook may return a promise, and `awaitForeignChildren` from `@ecopages/core/integration` is a ready hook that waits for async children. `ForeignChildRuntime` has one method, `interceptForeignChild`, which is now required and may return its result at once. `interceptForeignChildSync` is removed: return the same result from `interceptForeignChild`.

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

- [#1578](https://github.com/ecopages/ecopages/pull/1578) [`18e2084`](https://github.com/ecopages/ecopages/commit/18e208488861368225cbc53a91056b2a4d33b937) Thanks [@andeeplus](https://github.com/andeeplus)! - The 10-second time limit of a render now also ends a slow Lit or standalone MDX render, and one of a custom Integration without a `renderComponent` hook. They have no boundary and so no fallback to send, so the request gets an error response and `ecopages build` fails, as for content outside every boundary in React and Ecopages JSX. Give a slow request a shorter limit of its own, such as `AbortSignal.timeout(5_000)`, and catch the error to show something else.

    These renders also stop when the visitor leaves, unless their result is cached.

    A custom Integration with a `renderComponent` hook and no boundary can use `waitForContent` from `@ecopages/core/integration`.

- [#1592](https://github.com/ecopages/ecopages/pull/1592) [`f9eabdd`](https://github.com/ecopages/ecopages/commit/f9eabdd3e1bd964d224309f1a515cfcb060a4c4f) Thanks [@andeeplus](https://github.com/andeeplus)! - A page with `cache: { revalidate }` shows its new version to a returning visitor as soon as you invalidate it. The browser used to keep its own copy for `revalidate` seconds, which `invalidateByTags()` and `invalidateByPaths()` could not reach.

    These pages are now sent `Cache-Control: public, max-age=0, s-maxage=<revalidate>, must-revalidate` with an `ETag`, in place of `public, max-age=<revalidate>, stale-while-revalidate=<2 × revalidate>`. The browser asks the server on every visit, and an unchanged page answers `304` with no body. A CDN may still serve its copy for `revalidate` seconds, so purge it when you invalidate. It no longer serves a page past that time while it fetches a new one; if you relied on that, set the header for those pages at the CDN.

    `@ecopages/browser-router` keeps such a page in memory for `revalidate` seconds, as before. It reads the time from a new `x-ecopages-revalidate` response header, so let that header through if a proxy filters headers.

### Patch Changes

- [#1597](https://github.com/ecopages/ecopages/pull/1597) [`cccf6bd`](https://github.com/ecopages/ecopages/commit/cccf6bdf6b92b008c275faae35314f950114cc92) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` says what keeps its process open when it does not end after the build, such as a timer or a connection a server module opens as it loads. Open those in the callback of `app.start()`, which runs only when the server listens.

- [#1596](https://github.com/ecopages/ecopages/pull/1596) [`242bbcb`](https://github.com/ecopages/ecopages/commit/242bbcb9bb896d353c101141dcbdfebd708f0759) Thanks [@andeeplus](https://github.com/andeeplus)! - **Copy error** on the built-in development error page also works when the browser denies clipboard access. It tries the browser's copy command first. If that fails too, it selects the stack, or the message of an error with no stack, for you to copy with the keyboard, and says so.

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`39dbeff`](https://github.com/ecopages/ecopages/commit/39dbeff2f4744d98f57cf7f483456b1219f59b40) Thanks [@andeeplus](https://github.com/andeeplus)! - Put the CSP nonce of a request on every tag core writes: scripts with a `src`, module preloads, stylesheet links and `<style>`, not only inline scripts. A policy with `'strict-dynamic'`, with a nonce alone, or with a nonce in `style-src` no longer blocks them.

    A link followed with `browser-router` or `react-router` between two pages with a nonce now runs the scripts and styles of the next page. When only one of the two pages has a nonce on its tags, or the open one only reports violations and the next enforces its policy, the router loads the whole document. For that, a document whose nonce belongs to a `Content-Security-Policy-Report-Only` header alone carries a `Server-Timing` entry, `eco-csp-report-only`.

    A link that redirects to another site always loads as a document. When that site allowed cross-origin requests, the routers showed its page inside the open one and ran its scripts there.

    The nonce of a `<style>` or `<link>` in the body no longer becomes readable from its attribute after a navigation with `browser-router`.

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`72acfe9`](https://github.com/ecopages/ecopages/commit/72acfe9511b0909d0ca9b79bce6b388ee7c5df67) Thanks [@andeeplus](https://github.com/andeeplus)! - Hydrate the React islands of a React Page. An island inside a component of another integration, such as a Kita component that a React Page renders, shipped no script, so its buttons did nothing, with and without a router.

    In development, a React Page now reloads when a component of another integration on it imports the edited module, such as a constant both print. That component kept its old HTML before. An edit to an island whose module exports only components applies in place and keeps the state of the island.

    A handler of hot updates, registered with `registerHmrHandler`, can now answer `'partial'` when it updated its part of the page and another part can show the module too. The rest of the page is then updated as well.

- [#1595](https://github.com/ecopages/ecopages/pull/1595) [`3bdaa69`](https://github.com/ecopages/ecopages/commit/3bdaa6903e916dafa6b61b286295eb5a0876f397) Thanks [@andeeplus](https://github.com/andeeplus)! - Restart the development server on every edit to a stylesheet of a linked workspace package that the app's CSS reads. Some edits went unnoticed, and the page kept the old CSS until a restart by hand: with Tailwind's PostCSS plugin and no `postcss-import`, one to any stylesheet the app imports; with every Processor, one to a stylesheet that a package's own stylesheet or a `<style>` of an HTML Page imports.

- [#1582](https://github.com/ecopages/ecopages/pull/1582) [`c754fec`](https://github.com/ecopages/ecopages/commit/c754fec07d80e7320b35e73e379ab7a9b1a99421) Thanks [@andeeplus](https://github.com/andeeplus)! - Show a change saved while a page is loading or reconnecting to the dev server. The page learned of a change only over an open connection, so such a save stayed invisible until the next one or a manual reload. A page that missed a change now reloads when it connects. Saving a file twice in quick succession also keeps the state of the page: the second save could make the browser reload in place of applying the first.

- [#1598](https://github.com/ecopages/ecopages/pull/1598) [`483683c`](https://github.com/ecopages/ecopages/commit/483683c378f7c74c210f4b5b6f8f71c95d7b5916) Thanks [@andeeplus](https://github.com/andeeplus)! - Build each browser file once in production. A React island that two Pages show beside different islands was built as two entries, which left a file in `dist/client/assets` that only re-exports the other and that no Page needs.

    A CSS Module that a script imports must now have its stylesheet on every Page that loads the script, whichever way each Page declares it. Before, only the last of several differing declarations was checked, so a build that passed can now fail with an error that names the stylesheet to declare.

- [#1598](https://github.com/ecopages/ecopages/pull/1598) [`faffd35`](https://github.com/ecopages/ecopages/commit/faffd35acb4a24609ebc04ebfdcdf624cfab245f) Thanks [@andeeplus](https://github.com/andeeplus)! - Preload the module of a React island only on a page that shows the island. A page that declares an island and does not render it, such as one behind a condition, made the browser download the island's JavaScript for nothing. A page with `stream: true` still preloads every island it declares while its content is on the way, since a late part can show any of them.

- [#1595](https://github.com/ecopages/ecopages/pull/1595) [`f159089`](https://github.com/ecopages/ecopages/commit/f159089bed147bb5d4b1ecadd7b3b40c0acf26aa) Thanks [@andeeplus](https://github.com/andeeplus)! - Connect an open page to a restarted dev server sooner. The page waited 1 second before its first try, then 2, 4 and more, so an edit that restarts the server showed up to several seconds after the server was back. It now waits a quarter of the time the server has been away, at most 5 seconds. It also no longer gives up after ten tries, so a page left open recovers whenever the server returns.

- [#1588](https://github.com/ecopages/ecopages/pull/1588) [`57068a0`](https://github.com/ecopages/ecopages/commit/57068a0ec1e35d344c7c573e0d951e858b12a321) Thanks [@andeeplus](https://github.com/andeeplus)! - Rendering `EcoRouter`, and calling `isSamePageHref()` with both hrefs, `decideQueuedNavigationReplay()` or `getEcoNavigationRuntime()` from `@ecopages/core/client`, no longer throws on a server whose DOM, such as Radiant's, defines a `window` without `location` or `addEventListener`.

- [#1589](https://github.com/ecopages/ecopages/pull/1589) [`4c8df5a`](https://github.com/ecopages/ecopages/commit/4c8df5a20d40b74037d4bfcdef9868a26c9f7d9f) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep the trailing slash of a `sitemap.extraUrls` entry. It was removed, so the URL of a Dynamic Page listed there, such as `/posts/hello/`, was one that redirects. Remove the slash from an entry for a file or an endpoint if you wrote one.

- [#1596](https://github.com/ecopages/ecopages/pull/1596) [`1d1e504`](https://github.com/ecopages/ecopages/commit/1d1e504f005a9e995dfd0bb1173a3ab15309f451) Thanks [@andeeplus](https://github.com/andeeplus)! - A `sitemap.extraUrls` entry that is the app's own origin followed directly by a query or a hash, such as `https://example.com?x=1`, now moves to the new origin too when the app starts with another `ECOPAGES_BASE_URL` than it was built with.

- [#1594](https://github.com/ecopages/ecopages/pull/1594) [`26878dc`](https://github.com/ecopages/ecopages/commit/26878dc1bfb61c05f97153fb0ee520dba4266822) Thanks [@andeeplus](https://github.com/andeeplus)! - Make the ids of React's `useId` unique in the document. Every island started from the same ids, so two islands with a label and a field pointed at each other's elements. An island kept with `data-eco-persist` shares no id with the islands of the next page either, also when only the query of the URL differs. A static page has the same ids on every build.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - Update dependencies, with security fixes in `ws` (`@ecopages/core`) and `sharp` (`@ecopages/image-processor`).

- [#1596](https://github.com/ecopages/ecopages/pull/1596) [`11c0bc8`](https://github.com/ecopages/ecopages/commit/11c0bc82567eb1748dacde708f1b86fe363157c6) Thanks [@andeeplus](https://github.com/andeeplus)! - The Dev Client no longer stops cross-document view transitions (`@view-transition { navigation: auto }`) in `ecopages dev`. Chrome dropped most of them, with the error `Transition was aborted because of invalid state`, while its scripts still loaded. A module script of your own that loads after them can still have that effect in development.
- Updated dependencies [[`6fe9b5c`](https://github.com/ecopages/ecopages/commit/6fe9b5c0bd348f80a86833e7177dfa7d1703cb1a), [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781)]:
    - @ecopages/file-system@0.17.0
    - @ecopages/dev-toolbar@0.17.0

## 0.16.2

### Patch Changes

- [#1564](https://github.com/ecopages/ecopages/pull/1564) [`434db87`](https://github.com/ecopages/ecopages/commit/434db87be64dc6e3e762ea79898457667dbb7b1d) Thanks [@andeeplus](https://github.com/andeeplus)! - A Page that declares `middleware` outside `eco.page()`, such as an MDX Page with `export const middleware` or `config.middleware`, fails the build and shows the error in `ecopages dev`. Before, the middleware was ignored, so a guard declared that way left the page open. Import the MDX content into an `eco.page()` Page that declares the middleware.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.16.2
    - @ecopages/file-system@0.16.2

## 0.16.1

### Patch Changes

- [#1561](https://github.com/ecopages/ecopages/pull/1561) [`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6) Thanks [@andeeplus](https://github.com/andeeplus)! - Update `@ecopages/logger` to 0.3.0 and `@ecopages/scripts-injector` to 0.1.6. `npm install` no longer warns about a TypeScript 5 peer dependency or installs a second TypeScript.

    - Logged errors show their cause and properties.
    - Output that goes to a file or a pipe has no color. Set `FORCE_COLOR` to keep it, or `NO_COLOR` to turn color off everywhere.
    - A click, key press or touch on a component whose lazy script is still loading runs once the script is ready, with the modifier keys it was made with. This also works for labels in Firefox and for touch in Safari.

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.16.1
    - @ecopages/file-system@0.16.1

## 0.16.0

### Minor Changes

- [#1546](https://github.com/ecopages/ecopages/pull/1546) [`dd019ee`](https://github.com/ecopages/ecopages/commit/dd019ee35595a63c8c4680e0655d048174163f0a) Thanks [@andeeplus](https://github.com/andeeplus)! - Replace the `composeChildren` hook of an Integration renderer with `composePage`. It returns the Page inside its Layouts as one component, and core renders it like a Page: it resolves the Foreign Children of the Page and its Layouts, and the Page can stream.

    ```ts
    // Before
    composeChildren: ({ page, layouts }) =>
    	async (context) => ({
    		children: await renderToHtml(nest(page, layouts)),
    	});

    // After
    composePage: ({ page, layouts }) => ({
    	component: Object.assign((props) => nest({ ...page, props }, layouts), { config: page.component.config }),
    	props: page.props,
    });
    ```

    `composePage` can return `undefined` to let core render the Layouts around the Page. It receives no `foreignChildRoots`, and `ComposedPage` replaces the `DocumentShellComposeChildrenContext` and `DocumentShellComposeChildrenResult` types. The input of `renderComponent` and `streamComponent` has a new `documentPart`: `'page'`, `'layout'` or `'html'`. `ComposedPage` can have `readMarkup` and `findLayoutWithoutChildren`, which report a Layout that drops its children.

- [#1534](https://github.com/ecopages/ecopages/pull/1534) [`5d57318`](https://github.com/ecopages/ecopages/commit/5d57318fc02d2189da9282b2e54ff2836ee4c933) Thanks [@andeeplus](https://github.com/andeeplus)! - Type CSS Modules with a TypeScript content mapper instead of generated declarations.

    To upgrade an app that uses CSS Modules:

    - Add `"contentMappers": [{ "package": "@ecopages/core" }]` to `tsconfig.json`.
    - Pass `--runExternalCode` to `tsc`, and [allow content mappers in your editor](https://ecopages.app/docs/ecosystem/lightningcss-processor#type-the-class-names).
    - Remove `node_modules/@types/ecopages-css-modules` from `rootDirs` and `paths`. `ecopages types` and the dev server no longer write that folder.

    An app without the mapper keeps the loosely typed default export; its named imports are type errors.

- [#1553](https://github.com/ecopages/ecopages/pull/1553) [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6) Thanks [@andeeplus](https://github.com/andeeplus)! - Following a link to another React Page while the first one hydrates starts the second Page, with or without a view transition. Before, it could stay without its behaviour, and leaving it logged `Failed to execute 'removeChild' on 'Node'`. A navigation that is superseded or refused no longer unmounts the React Page on screen.

    For a custom browser runtime, `commitNavigationPage()` takes `releaseOutgoingPage`, which runs directly before the swap, in place of `beforeTransition`. The `cleanupBeforeHandoff` hook of a registered runtime is now synchronous (`() => void`), and so is `cleanupOwner()`: release what the runtime holds before the hook returns. An error it throws is logged and the navigation goes on.

- [#1522](https://github.com/ecopages/ecopages/pull/1522) [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove API nothing used:

    - `assertIsViewReference` from `@ecopages/core/view-reference`; use `isViewReference`.
    - `assertContentEntryOwnerLane` from `@ecopages/content-processor/ownership`; `invokeContentEntry` applies the same check.
    - `normalizePageLayoutComponents` from `@ecopages/react/layout-compose`.
    - The `ECOPAGES_ROLLDOWN_BUILD_METRICS` variable, which logged nothing; set `ECOPAGES_REQUEST_PIPELINE_METRICS` for request measurements.

- [#1538](https://github.com/ecopages/ecopages/pull/1538) [`0db8e5c`](https://github.com/ecopages/ecopages/commit/0db8e5c5c1e14a6add463f51b1f1626d3e0cc07e) Thanks [@andeeplus](https://github.com/andeeplus)! - A Dynamic Page can set `stream: true` to send its layout and fallbacks first and its slow content as it becomes ready. An Integration supports it with the new `streamComponent` hook, and `@ecopages/kitajs`, `@ecopages/react` and `@ecopages/ecopages-jsx` do. `browser-router` and `react-router` request finished HTML, so a followed link shows no fallback. `ecopages dev` sends finished HTML too. See [Streaming](https://ecopages.app/docs/core/streaming).

    `@ecopages/core/integration` exports the `RenderDelivery`, `StreamedRender` and `LateFrame` types the hook uses. `RenderDelivery.streams` says whether the document is sent while it renders, and core calls `LateFrame.onDropped` when it could not complete a frame and left it out. `@ecopages/core/client` exports `FINISHED_HTML_HEADER`, which a custom client runtime sends when it fetches a page.

    Under a Content Security Policy that allows scripts by nonce, set `context.nonce` in middleware, or pass `nonce` to `ctx.render()` or `ctx.renderPartial()`. Core puts it on its inline scripts and gives it to `streamComponent` and `documentContributions`. A nonce on a Page whose HTML is stored is an error. `ctx.json()` and `ctx.html()` take the new `ResponseOptions` type.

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

- [#1515](https://github.com/ecopages/ecopages/pull/1515) [`69a6d14`](https://github.com/ecopages/ecopages/commit/69a6d1440ebddc137f504a8ddef28e83b8b76b94) Thanks [@andeeplus](https://github.com/andeeplus)! - A `dist/` built with `--runtime bun` starts with `node dist/server/app.mjs` too. The build left `ws` and `undici` out of `dist/server/node_modules`, because Bun lists both as built-ins, so Node failed with `Cannot find package 'ws'`.

- [#1544](https://github.com/ecopages/ecopages/pull/1544) [`ecffedd`](https://github.com/ecopages/ecopages/commit/ecffedd2873b555e6e1a50454bed2c1d282a93aa) Thanks [@andeeplus](https://github.com/andeeplus)! - `@ecopages/core/integration` exports `addTriggerAttribute`, which an Integration uses to keep a lazy Component's trigger on markup it replaces.

- [#1553](https://github.com/ecopages/ecopages/pull/1553) [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a page loaded while a script or a module it imports does not compile runs the last version that compiled, with its other imports up to date, and shows the error until it is fixed. Before, the script could fail to load, so its component did not respond until another reload, and an update of another file could hide the error. An import of a file that does not exist counts as such an error, where the browser used to get the import as written, and so does one of a stylesheet that was deleted. The error leaves the page with the save that fixes it, also when that save changes nothing for the browser. A page that is still on an earlier version when it runs an `import()` reloads, where the import used to fail.

- [#1553](https://github.com/ecopages/ecopages/pull/1553) [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, saving a React MDX Page updates the page in place. Before, the first save after its assets were processed could reload it.

- [#1522](https://github.com/ecopages/ecopages/pull/1522) [`aa33dd2`](https://github.com/ecopages/ecopages/commit/aa33dd2f70770e5d553672fe4078aeef3d38da70) Thanks [@andeeplus](https://github.com/andeeplus)! - Builds that copy a workspace or linked package into `dist/server/node_modules` read its `package.json` once instead of once per resolved import, so `ecopages build` spends less time on the standalone copy in a monorepo.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.16.0
    - @ecopages/file-system@0.16.0

## 0.15.1

### Patch Changes

- [#1510](https://github.com/ecopages/ecopages/pull/1510) [`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix full page reloads in `ecopages dev` that no edit called for: when a file was only cloned (as a Bun build does on macOS), when a Page sharing the edited module had been prefetched but never opened, and when a syntax error was fixed right after it appeared, which lost the state of the page.
- Updated dependencies [[`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1)]:
    - @ecopages/file-system@0.15.1
    - @ecopages/dev-toolbar@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies [[`4d5ca28`](https://github.com/ecopages/ecopages/commit/4d5ca28d437ecfe302298356088a565a0ba5b496)]:
    - @ecopages/dev-toolbar@0.15.0
    - @ecopages/file-system@0.15.0

## 0.14.1

### Patch Changes

- [#1506](https://github.com/ecopages/ecopages/pull/1506) [`e84cde4`](https://github.com/ecopages/ecopages/commit/e84cde43d269c3cdd57185e29591ef83098377ee) Thanks [@andeeplus](https://github.com/andeeplus)! - Server builds that run on Bun 1.5.0 or later now resolve packages with the `module-sync` export condition, as that Bun does at run time. A standalone `dist/` also copies what Bun loads with and without it, so it runs on Bun 1.5 and on earlier versions.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.14.1
    - @ecopages/file-system@0.14.1

## 0.14.0

### Minor Changes

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - A docs-kit site can write a Markdown twin of its home page at `/index.md`, for agents: set `features.homeTwin: true` and add the route file `src/pages/index.md.file.ts` with `export default homeTwinFile(docs, entries)`. `ecopages dev` and `ecopages start` then answer a request for `/` that prefers `text/markdown` with it, and the home page's head advertises it as the Markdown alternate. It is off by default, so an existing site needs no change; the docs-starter and llm-wiki templates turn it on.

    `site.organization` also takes `telephone`, `address` (a `PostalAddress`) and `contactPoint`, rendered in the `Organization` JSON-LD. The docs layout and the header are 90rem wide by default; set `--docs-container` to change it. The docs-starter ships `/about`, `/contact` and `/privacy` pages to edit.

### Patch Changes

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - `eco.component<A | B>` is now one component that accepts the props of `A` or of `B`. Before, a union of props, such as Radiant UI's `RuiButtonProps`, made JSX reject every use of the component.

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - A Component whose root is a Radiant custom element, rendered by Ecopages JSX with `radiant: true`, gets its `data-eco-trigger`, so its lazy scripts load. The attribute was dropped when the custom element was server-rendered, whether the Component rendered the element itself or through a nested component. The same holds for a root with a `key`, which rendered as `[object Object]`, and for a fragment whose first element has one.

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build`, `ecopages dev` and `ecopages preview` run on Node 26. They failed with `ERR_MODULE_NOT_FOUND` for `@ecopages/core`, imported from a file of the server graph in the OS temporary folder, because Node 26 resolves the main module before the CLI's preload links its folder to the graph.

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - Load the Radiant hydrator only on pages that contain a server-rendered Radiant element.

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - Builds no longer print `Invalid input options` for `experimental.nativeMagicString`. Rolldown 1.4 removed the option and made native MagicString the default, so Ecopages no longer sets it and now requires `rolldown` 1.5.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.14.0
    - @ecopages/file-system@0.14.0

## 0.13.1

### Patch Changes

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`5ab7364`](https://github.com/ecopages/ecopages/commit/5ab7364a50191b42ca372ced7c9a1eb278d46d33) Thanks [@andeeplus](https://github.com/andeeplus)! - `withDocs()` reads the site's `basePath` with core's rule, so a snapshot of the `versions` feature normalizes and rejects a `basePath` exactly as core does. `@ecopages/core/integration` exports `normalizeBasePath()` for a config wrapper that runs before `createApp()`.

- [#1483](https://github.com/ecopages/ecopages/pull/1483) [`c9235a8`](https://github.com/ecopages/ecopages/commit/c9235a84c10b2cfbac0d808f14bdcc9ed6fd5cba) Thanks [@andeeplus](https://github.com/andeeplus)! - - A static export fails, naming both, when a Page or an `app.static()` route would replace a file of `public/`, the `robots.txt` the config writes or the sitemap file, instead of silently keeping the Page's file.
    - A file you ship in `public/` replaces the default `robots.txt` (no `robotsTxt` set) and the built-in 404 and 500 pages, in the build and in dev, preview and start. A `robots.txt` Page or `app.static('/robots.txt')` route does too, instead of failing naming a `robotsTxt` setting you never made. When you also configured that output (`robotsTxt`, an enabled sitemap, or your own error page), the build fails naming both sources.
    - docs-kit percent-encodes each segment of a page's slug into the URLs it writes, so a docs file named `c# intro.mdx` or `100%.mdx` links to its page instead of to a fragment or a broken escape. The Params its routes list stay decoded.

- [#1479](https://github.com/ecopages/ecopages/pull/1479) [`34d5468`](https://github.com/ecopages/ecopages/commit/34d54689b5e2e62c566a42b67d0652403c42fc71) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix how a Page's path, its file and its URL agree in the build, `ecopages dev`, `ecopages start` and `ecopages preview`:

    - A Page whose name holds a dot that looks like an asset extension, such as `src/pages/node.js.tsx`, is answered at `/node.js` (a 308 to `/node.js/`) instead of being treated as a file request. A `public/` file at the same path fails the build, as it does for an endpoint.
    - A `[slug]` Page listed with the Param `café` is written to `blog/café/index.html`, listed in the sitemap as `/blog/caf%C3%A9/` and rendered with `slug === 'café'`, the file a static host serves for that URL. The Params a `paths` hook lists, for a Page, an `app.static()` route or a Generated File, are now decoded values, as a request gives them: each is percent-encoded into the path, so `100%` and a value with `?` or `#` work. A value listed already encoded (`caf%C3%A9`) is now a Param that holds those characters, written as `caf%C3%A9`, not `café`, and a slash in a Param other than a catch-all fails the build instead of adding a segment.
    - `app.static('/feed.xml', View)` keeps its file name, as `/feeds/:name.xml` does: it is served at `/feed.xml` without a redirect and written as `feed.xml`. A literal final segment claims a file only with a known static extension, so `app.static('/docs/api.reference', View)` stays a Page.
    - `ecopages preview` serves the generated Page for `/guide` when `public/guide.html` also exists, and keeps the file at `/guide.html`, as `dev` and `start` do. It also redirects `/site//guide/` and `/site/guide//` to `/site/guide/`, as they do.
    - A static export fails, naming both routes, when two Pages write the same file, such as `guide.tsx` and `app.static('/guide/index.html', View)`, instead of keeping the last one written.
    - Only a Page named with a known static extension (`node.js.tsx`) is answered like a file request. A dotted name such as `api.reference.tsx` ranks like any route, so `/docs/[slug]` still answers `/docs/api.reference` before `/[section]/api.reference`.
    - A catch-all Page listed in `paths` as `'a/b'` or `['a/b']` is rendered at build with `['a', 'b']`, as a request for `/a/b` gets it, and an `app.static()` route is rendered with the Params its own route matches. A listed path no route serves fails the build naming the route.

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`1bb5481`](https://github.com/ecopages/ecopages/commit/1bb548155c3accf68de9591f76f958f96b7bdfd9) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages preview` answers `/index` and `/index/` with a 404, as `ecopages dev` and `ecopages start` do, instead of serving the home page there; an `index.html` is only ever a directory index.

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768) Thanks [@andeeplus](https://github.com/andeeplus)! - `build.pageFormat`, added in 0.13.0, is removed: every Page is written as `<page>/index.html` and addressed as `/<page>/`. A config that still sets it fails with an error naming it. `toPagePath()` no longer reads a build define or process state, so it also works in a browser test that has none. Everything 0.13.0 added for the option goes with it:

    - the `PageFormat` type, exported from `@ecopages/core`;
    - `formatPagePath()`, exported from `@ecopages/core/integration`; use `toPagePath()`;
    - `build` on the public `EcoPagesAppConfig`, which held only `pageFormat`;
    - the `pageFormat` option of `remarkBasePathLinks()` and `contentLinkUrl()` from `@ecopages/mdx/core/base-path-links`, and of the MDX loader plugin options of `@ecopages/mdx`, `@ecopages/react` and `@ecopages/ecopages-jsx` (`createMdxLoaderPlugin()`); a Page link is always spelled with a trailing slash.

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.13.1
    - @ecopages/file-system@0.13.1

## 0.13.0

### Minor Changes

- [#1468](https://github.com/ecopages/ecopages/pull/1468) [`4924107`](https://github.com/ecopages/ecopages/commit/4924107282d34ddb3c292762bc6834470898eb35) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `getBasePath()` to `@ecopages/core` and `@ecopages/core/client`, next to `getBaseUrl()`: the app's normalized `basePath`, `''` at the origin root and `/repo` for `basePath: 'repo/'`. It gives the same value on the server and in the browser, and throws when called before `createApp()` finalized the config, as `getBaseUrl()` does.

- [#1460](https://github.com/ecopages/ecopages/pull/1460) [`8583087`](https://github.com/ecopages/ecopages/commit/85830879363ecf0bcf313be75ee484de1dddc231) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `build.pageFormat: 'directory' | 'file'`, which sets both the output file and the URL of every Page whose route has no file extension. The default, `'directory'`, writes `<route>/index.html` and addresses the Page as `/<route>/`; `'file'` writes `<route>.html` and addresses it as `/<route>`. The source file name no longer matters, so `about.tsx` and `about/index.tsx` both write `about/index.html`.

    This changes the URLs of existing sites: `/about` is now `/about/`, and a Page from a file such as `about.tsx` is written as `about/index.html` instead of `about.html`. The sitemap lists the new URL, and `ecopages dev`, `preview` and `start` redirect the other spelling to it with a 308 that keeps the query, also under a `basePath`. Routes that end in an extension (`llms.txt`, `feed.xml`, `*.md`, Generated Files) keep their names, and so do `404.html` and `500.html`. To keep the URLs without a trailing slash and the `<route>.html` files, set `build: { pageFormat: 'file' }` in `eco.config.ts`.

    `toPagePath(path)`, exported from `@ecopages/core` and `@ecopages/core/client` next to `withBasePath()`, spells a Page path in the app's format; link to a Page with `withBasePath(toPagePath('/about'))`, and build a canonical URL your HTML template writes with `toAbsoluteUrl(toPagePath(path))`. The public `EcoPagesAppConfig` carries `build.pageFormat`, and `@ecopages/core/integration` exports `formatPagePath()` for Integrations that spell a Page path from the config. The page cache keys a Page without its trailing slash, so `invalidateByPaths()` finds it from either spelling.

### Patch Changes

- [#1473](https://github.com/ecopages/ecopages/pull/1473) [`27a441b`](https://github.com/ecopages/ecopages/commit/27a441bb459062d76509674c24c39b24717f0884) Thanks [@andeeplus](https://github.com/andeeplus)! - Merge a Page's `metadata.robots` over `defaultMetadata.robots` one directive at a time. A Page that sets `robots: { follow: false }` under a default `robots: { index: false }`, such as a docs snapshot's, now renders `noindex, nofollow` instead of dropping `noindex`, and so does an HTML Page whose `<meta name="robots">` says only `nofollow`: the tag sets the directives it names. A Page that returns `robots: undefined` keeps the default.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.13.0
    - @ecopages/file-system@0.13.0

## 0.12.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.12.3
    - @ecopages/file-system@0.12.3

## 0.12.2

### Patch Changes

- [#1462](https://github.com/ecopages/ecopages/pull/1462) [`ac3628f`](https://github.com/ecopages/ecopages/commit/ac3628f4166a53d75e465a86d00851b9a52821bb) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` with another `ECOPAGES_BASE_URL` than the build now serves `sitemap.xml` and Generated Files such as `llms.txt` with the runtime origin, as it already did for pages. They are rendered again in memory once at startup, without writing into `dist/`; a static host and `ecopages preview` still serve the files as built.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.12.2
    - @ecopages/file-system@0.12.2

## 0.12.1

### Patch Changes

- [#1456](https://github.com/ecopages/ecopages/pull/1456) [`e5c095a`](https://github.com/ecopages/ecopages/commit/e5c095a7bf49526806c256b7892ada92e20ba6df) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages dev` answering HTTP 400 at its own address when it binds a hostname other than `localhost` or an IP address, such as `ECOPAGES_HOSTNAME=docs.test`, with no `baseUrl` configured. The dev server now allows the hostname it listens on and announces, as it already did for a configured `baseUrl`. `allowedHosts` and the production host check are unchanged.

- [#1454](https://github.com/ecopages/ecopages/pull/1454) [`7223b97`](https://github.com/ecopages/ecopages/commit/7223b979351b3138e116171b7922e51ed1cf696e) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages preview` leaving `dist/server/` behind for a static-only site when SIGTERM, SIGINT or SIGHUP stops it, as a test runner or a terminal does. The server graph the preview serves from is now removed when a signal ends the process, as it already was when the process exited, so only `dist/client/` remains. A process killed with SIGKILL still leaves it until the next build.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.12.1
    - @ecopages/file-system@0.12.1

## 0.12.0

### Minor Changes

- [#1413](https://github.com/ecopages/ecopages/pull/1413) [`7e99314`](https://github.com/ecopages/ecopages/commit/7e99314726ceef0f5f8441b88f9013e6cae670a4) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `basePath` config option for a site served under a path, such as `https://user.github.io/repo/`, and the `withBasePath()` and `toAbsoluteUrl()` helpers that build its URLs, exported from `@ecopages/core` and, with `isWithinBasePath()`, from `@ecopages/core/client`. The build records `basePath` for `ecopages start`, and no environment variable overrides it. A `basePath` cannot start with `/assets` or `/_hmr`, where the dev server answers its own endpoints.

    The effective `baseUrl`, including one from `ECOPAGES_BASE_URL`, must now be an `http(s)` origin: a value with another scheme or none, such as `'/'` or `'example.com'`, or with credentials, a path, a query or a hash, fails config loading. Drop a `'/'` fallback such as `baseUrl: process.env.ECOPAGES_BASE_URL ?? '/'`, which the default `http://localhost:3000` replaces. A `baseUrl` such as `https://example.com/docs` used to put `/docs` in sitemap locations; set `baseUrl: 'https://example.com'` and `basePath: '/docs'` instead.

- [#1415](https://github.com/ecopages/ecopages/pull/1415) [`e530bb8`](https://github.com/ecopages/ecopages/commit/e530bb87e2b9c0e341c71c0b34451b14971ee80e) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep client navigation inside the app's `basePath`. The link and GET form policies decline a URL outside it with the new reason `'outside-base-path'`, and `fetchNavigationPage()` returns `null` for a page that redirects outside it. Browser-router's `navigate()` and react-router's navigation load such a URL as a full document instead of swapping it in, since another app on the origin may own it, and browser-router's prefetch skips it.

- [#1414](https://github.com/ecopages/ecopages/pull/1414) [`9151f61`](https://github.com/ecopages/ecopages/commit/9151f61da8acefd709055da0d3588f0d310ef33c) Thanks [@andeeplus](https://github.com/andeeplus)! - Serve and emit a site under its `basePath`. Every URL core emits (asset, script and stylesheet URLs, root-relative `url()` in inline CSS, sitemap locations and `robots.txt` rules) carries the Base Path, and `ecopages dev`, `start` and `preview` serve the app under it: `/sub` redirects to `/sub/` with 308, and a path outside the prefix answers a plain 404. Routes, `headers` sources, WebSocket routes and `sitemap.exclude` match the Site Path, the path below the Base Path, while handlers, middleware and `app.onError` see the public URL. `dist/client` keeps the export without the prefix, for a host that maps it to the folder. The dev-internal endpoints `/assets/__eco_dev__`, `/assets/vendors` and `/_hmr` stay at the origin root.

- [#1437](https://github.com/ecopages/ecopages/pull/1437) [`80a3792`](https://github.com/ecopages/ecopages/commit/80a37921691f70cfee4f1600b66e662f47d3c5be) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `getBaseUrl()`, exported from `@ecopages/core` and `@ecopages/core/client`: the app's effective `baseUrl` on the server, after `ECOPAGES_BASE_URL` and the origin `ecopages dev` binds, and `location.origin` in the browser. `toAbsoluteUrl(path)` now builds on it, so a Page no longer passes `appConfig.baseUrl`; a second argument still names another origin. On the server, `getBaseUrl()` throws when it is called before `createApp()` finalized the config, such as at the top level of a module.

- [#1448](https://github.com/ecopages/ecopages/pull/1448) [`801a6ee`](https://github.com/ecopages/ecopages/commit/801a6eeec61c2030cfc61467b9c6ed06b023bf81) Thanks [@andeeplus](https://github.com/andeeplus)! - A `GET` or `HEAD` that prefers `text/markdown` and would get the not-found page gets `/404.md` instead, still with status 404, when a Generated File writes it; every not-found response of such an app carries `Vary: Accept`, and an endpoint's own 404, a Page's Markdown twin endpoint included, is never replaced. The route scan now enters `src/pages/.well-known/`, so a Generated File or an endpoint can answer a Well-Known URI such as `/.well-known/agent-skills/index.json`.

- [#1419](https://github.com/ecopages/ecopages/pull/1419) [`7069844`](https://github.com/ecopages/ecopages/commit/7069844ece2696cc851d6bc72724251e11154ab9) Thanks [@andeeplus](https://github.com/andeeplus)! - `appConfig.processors` is now part of the public `EcoPagesAppConfig` type, as a read-only map of `RegisteredProcessor` by name, so build-time code such as a Generated File can find a registered Processor without a cast. It is empty at a production start.

- [#1439](https://github.com/ecopages/ecopages/pull/1439) [`7589e6b`](https://github.com/ecopages/ecopages/commit/7589e6b3ca746bc35cb41935f2245f2b3a84f491) Thanks [@andeeplus](https://github.com/andeeplus)! - `dependencies.scripts` accepts a package specifier as `src`: `{ src: '@acme/ui/elements', ssr: true }`, `'@acme/ui/client'` or a lazy entry. A `src` that does not start with `./`, `../` or `/` names a package, resolved from the declaring file as an import there is, through the package `exports`, so an app no longer needs a one-line script file that only imports a package entry. `ssr: true` and `lazy` work as for a path. A specifier no installed package provides fails `ecopages build` and shows in `ecopages dev` until fixed, naming the specifier and the declaring file.

    A script file beside its declaration must now start with `./`: `'x.script.ts'` is the package `x.script.ts`, not a sibling file.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`4ec0ffd`](https://github.com/ecopages/ecopages/commit/4ec0ffd1e3c75e87cd117cba9bb786f3aebfa841) Thanks [@andeeplus](https://github.com/andeeplus)! - `appConfig.sitemapPath` is the Site Path of the sitemap the build writes, such as `/sitemap.xml`, with each segment of `sitemap.fileName` percent-encoded, or `null` when it writes none. `eco.serve.mjs` records it, so a Page rendered at request time under `ecopages start`, which has no `sitemap` config, can still link the sitemap.

- [#1412](https://github.com/ecopages/ecopages/pull/1412) [`4735982`](https://github.com/ecopages/ecopages/commit/4735982a288c241712431b6138ccbcb2710df423) Thanks [@andeeplus](https://github.com/andeeplus)! - Add Generated Files: `src/pages/<name>.<ext>.file.ts` exporting `eco.file({ paths?, content })` writes `<name>.<ext>` at build, and never makes the build bundle a server. Endpoints no longer export `paths`: an endpoint that does fails with a message pointing to `.file.ts`, so move its `GET` body into `content`.

    Also:

    - `build.output: 'static'` fails a build that needs a server, listing the routes that do.
    - A Dynamic, revalidating or middleware `app.static()` view now makes the build bundle a server, as such a Page does.
    - The warning about packages outside the app folder now appears only for a `build.standalone: false` server bundle, never for a static-only build, a standalone bundle or `ecopages preview`.
    - A Markdown twin answers content negotiation only for a path it wrote, so an unlisted Page keeps its HTML.
    - Static serving decodes a request path one segment at a time, so `/a%2Fb.html` no longer serves `a/b.html`.

### Patch Changes

- [#1419](https://github.com/ecopages/ecopages/pull/1419) [`ad54287`](https://github.com/ecopages/ecopages/commit/ad5428735f5629744252922762c2cedcd501e981) Thanks [@andeeplus](https://github.com/andeeplus)! - A module that only Generated Files import may now import a build-only package, such as an MDX parser: the build runs Generated Files and a production start never loads them. The build-only import guard now walks from the modules a start loads instead of from every module of the server graph.

- [#1451](https://github.com/ecopages/ecopages/pull/1451) [`42a958c`](https://github.com/ecopages/ecopages/commit/42a958c4bcf3612d1b4e71a745ec12cabee48624) Thanks [@andeeplus](https://github.com/andeeplus)! - The build now rejects a build-only package that a View Reference reaches, such as a view outside the Pages directory that `app.ts` passes to `ctx.render()`, as it rejects one a Filesystem Page reaches, naming the view.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`1389029`](https://github.com/ecopages/ecopages/commit/13890292fe364bb2f3529fdaa5fa3752ffa9d40f) Thanks [@andeeplus](https://github.com/andeeplus)! - The build fails, naming both files, when a dynamic or catch-all Page's `paths` lists a path another route ranks above it for, such as `/about` listed by `[...slug]/index.tsx` beside `about.tsx`. Before, a static Page rendered that path too and the build wrote whichever finished last to its output; a Dynamic Page (`cache: 'dynamic'`) planned scripts for a path no request would ever bring to it. A `paths` entry with a `.` or `..` segment, or a segment holding a slash or a backslash, which would resolve to another path, fails the build too.

- [#1419](https://github.com/ecopages/ecopages/pull/1419) [`bedd43e`](https://github.com/ecopages/ecopages/commit/bedd43eb5efcd54a26abf6c138a6f0f296286e63) Thanks [@andeeplus](https://github.com/andeeplus)! - When neither `baseUrl` nor `ECOPAGES_BASE_URL` is set, `ecopages dev` now uses the origin it listens on, after any port fallback, instead of `http://localhost:3000`, so absolute URLs a page or Generated File builds in development point at the running server. `ecopages build` and `ecopages start` are unchanged.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`4b329c6`](https://github.com/ecopages/ecopages/commit/4b329c664f19ba724d73f50bb45b69cbf851413a) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages dev` answering 404 for a browser module whose path holds an underscore-wrapped segment, such as a pnpm store folder `@ecopages+docs-kit@0.12.0_@ecopages+browser-router@0.12.0_<hash>`. Dev transform URLs now percent-encode each path segment and nothing else, so a dynamic route segment `[slug]` appears as `%5Bslug%5D` instead of `_slug_`, and every path decodes back to itself.

- [#1443](https://github.com/ecopages/ecopages/pull/1443) [`c66b786`](https://github.com/ecopages/ecopages/commit/c66b7861634ddbc581491afddf61c0df9a8c7730) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep a module that only `import()` reaches out of its package's `vendor-*` chunk in the production browser build. The package chunk used to hold it, so every page fetched the dependencies it imports before anyone loaded it; it now gets a chunk that loads on demand, and the package chunk keeps the `import()`. A module imported both statically and dynamically stays in the package chunk.

- [#1451](https://github.com/ecopages/ecopages/pull/1451) [`1e4fae0`](https://github.com/ecopages/ecopages/commit/1e4fae0280cb5a991276226d4264ebeb1126afbf) Thanks [@andeeplus](https://github.com/andeeplus)! - A view that `app.ts` renders through `ctx.render()` and that imports a module `app.ts` imports too, such as a registry of views, now receives the real views that module exports. Before, the production build gave it View References, and the view rendered `[object Object]` where it used one.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.12.0
    - @ecopages/file-system@0.12.0

## 0.11.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.11.3
    - @ecopages/file-system@0.11.3

## 0.11.2

### Patch Changes

- [#1418](https://github.com/ecopages/ecopages/pull/1418) [`7259574`](https://github.com/ecopages/ecopages/commit/72595744afe1cb5e4b0192278444d52185cdbddd) Thanks [@andeeplus](https://github.com/andeeplus)! - Restart the development server only for a linked workspace package file the app read, or for the package's `package.json`. Other files of the package, such as tests, stories or screenshots written by a test run, no longer restart it.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.11.2
    - @ecopages/file-system@0.11.2

## 0.11.1

### Patch Changes

- [#1399](https://github.com/ecopages/ecopages/pull/1399) [`48bbc3f`](https://github.com/ecopages/ecopages/commit/48bbc3fad96e9d47d0986befe1e83e6ee7a5b405) Thanks [@andeeplus](https://github.com/andeeplus)! - A tab no longer gets stuck on the browser's connection error page when it reloads while the dev server restarts. In `ecopages dev`, every reload the dev server asks an open tab for now waits until the restarted server answers, then reloads, so the tab ends on the restarted server's page, or on its error page when the restart failed. A dev server stopping for a restart now answers its 503 with `Retry-After: 1`.

- [#1398](https://github.com/ecopages/ecopages/pull/1398) [`c63bdc0`](https://github.com/ecopages/ecopages/commit/c63bdc0d619cba7d8aeeb5967c0b0eff97b6c6b1) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a React vendor bundle now reads inlined `fs.readFileSync` files through the dev server's access policy, as a project module does. A linked workspace package that inlines a denied file, such as `.env`, fails the vendor build, naming the module and the file, instead of serving its contents to the browser. `getVendorBundlePlugins` receives the dev server's `DevTransformFileAccess`.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.11.1
    - @ecopages/file-system@0.11.1

## 0.11.0

### Minor Changes

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`9650c6f`](https://github.com/ecopages/ecopages/commit/9650c6f305ec0ecfd81da0a0c94c9e976c0282ef) Thanks [@andeeplus](https://github.com/andeeplus)! - Emit production Page modules and server files once, and publish the server entry alongside them. A Filesystem Page that cannot be loaded now fails `ecopages build` before the server entry is bundled, even with `--keep-going`; `--keep-going` still logs and skips a Page that loads but fails to render. The build also checks every endpoint file's exports before it bundles the server, so a build that fails that check leaves no server bundle `ecopages start` could run.

- [#1311](https://github.com/ecopages/ecopages/pull/1311) [`59d1b34`](https://github.com/ecopages/ecopages/commit/59d1b34b547c05084037cd630e4c71b3a8355198) Thanks [@andeeplus](https://github.com/andeeplus)! - Refuse requests for hosts the app does not serve. The new `allowedHosts` option in `defineConfig` lists hostnames (and `*.example.com` wildcards) that the Ecopages server answers in addition to the host of `baseUrl`; a request for any other host, or a WebSocket upgrade for one, gets HTTP 400 before routing. The host checked is the one `request.url` carries: `Host`, or `X-Forwarded-Host` under `trustProxy`. This closes the DNS rebinding gap that a `Host`-based request URL leaves open: once a host is allowed, `request.url` is trustworthy to compare with `Origin`.

    Breaking behaviour change, acceptable before 1.0: production now answers only the host of `baseUrl` (or `ECOPAGES_BASE_URL`) and the hosts in `allowedHosts`, so set `ECOPAGES_BASE_URL` on the running server and list any other host, such as `localhost` for a health check, in `allowedHosts`. `ecopages dev` and `ecopages preview` also allow `localhost`, its subdomains and IP addresses. A request without a usable `Host` is refused instead of falling back to the listen address, `allowedHosts: true` turns the host check off and is unsafe, and a malformed entry fails the config load. `NodeRuntimeServeOptions` and the WebSocket upgrade options now require a `hostPolicy`, so no server entry point runs without one.

    Also breaking: a WebSocket upgrade whose `Origin` is not the origin of the request, such as a handshake from a page of another site, is refused with HTTP 403 before the upgrade, the dev HMR socket included. An upgrade without `Origin` (a client that is not a browser) passes. Behind a proxy that terminates TLS, set `trustProxy: { proto: true }` so the request origin is `https`, like the page's.

    The request URL also no longer takes a host from the request target: a target such as `//evil.example/x` or `http://evil.example/x` keeps the checked host and only contributes its path and query.

- [#1316](https://github.com/ecopages/ecopages/pull/1316) [`814ff91`](https://github.com/ecopages/ecopages/commit/814ff91c028e6f63352525bfab81b31f294455d6) Thanks [@andeeplus](https://github.com/andeeplus)! - Submit a same-origin `<form method="get">` as a client navigation. The router goes to the form's action with the fields as the query, the URL the browser would load, so a search box or a filter form needs no script of its own and still works without JavaScript. The submitter's `formaction`, `formmethod` and `formtarget` win over the form's, and the router leaves a form to the browser when its method is not GET, its `target` is not `_self`, its action is on another origin or a static file, a `submit` listener already called `preventDefault()`, or the form or its submit button has `data-eco-reload` (the `reloadAttribute`). The query includes the submit button's `name` and `value` from Chrome 112, Safari 16.4 and Firefox 111, and the templates now target Chrome 112 instead of 111. `@ecopages/core/client` exports `getFormNavigationDecision()` and `getNavigableHrefFromSubmit()` for it.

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

- [#1378](https://github.com/ecopages/ecopages/pull/1378) [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7) Thanks [@andeeplus](https://github.com/andeeplus)! - A build fails when app code imports the Ecopages config and the config reaches a build-only package, such as `sharp` through the image processor. A production start loads every module app code imports, so it would load the build tooling. The error names the chain from the app module to the package; move what app code shares with the config into a module of its own and import it from both.

    Before:

    ```ts
    // src/pages/api/site.api.ts; eco.config.ts registers @ecopages/image-processor, which loads sharp
    import config from '../../../eco.config.ts';

    export const GET = () => Response.json({ name: config.defaultMetadata?.title });
    ```

    After:

    ```ts
    // src/site.ts, imported by eco.config.ts and by the Endpoint
    export const siteTitle = 'My shop';

    // src/pages/api/site.api.ts
    import { siteTitle } from '../../site.ts';

    export const GET = () => Response.json({ name: siteTitle });
    ```

- [#1358](https://github.com/ecopages/ecopages/pull/1358) [`b0f4473`](https://github.com/ecopages/ecopages/commit/b0f4473d98cfb958f749efb25bbe9fd0c7c968a9) Thanks [@andeeplus](https://github.com/andeeplus)! - A production build owns its layout: `ecopages start` and `node dist/server/app.mjs` take the client output and the config from the selected `dist/`, never from the working directory or from a root inferred from the config. Starting from the folder above the app, as `ecopages start --dist-dir app/dist` or `node app/dist/server/app.mjs`, now works. So does a relative `createApp({ configFile })`, which now resolves against the folder the build ran in, wherever the server starts.

    `ecopages start` and the server's serve config loader check the server entry and the serve config that `dist/server/manifest.json` names before they run or import them: a file outside `dist/`, or a link out of it, fails with a message naming it. `loadEcoPagesConfig({ directories })` in a host that runs an emitted server graph fails when `directories.distDir` names an output other than the graph's own.

    Breaking, acceptable before 1.0: `dist/server/processed-assets.json` is now format 9 and names each output relative to `dist/`, so a build from an earlier version fails `ecopages start` and asks for a new build. `@ecopages/core/cli` no longer exports `resolveEmittedEcoConfigPath`. It exports `resolveProductionEmittedConfig`, which reads the config from the deploy manifest.

- [#1378](https://github.com/ecopages/ecopages/pull/1378) [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7) Thanks [@andeeplus](https://github.com/andeeplus)! - A custom page cache store is now passed to `createApp()` in `app.ts`, not set in the config. `CacheConfig` loses `store`; `defaultStrategy`, `enabled` and `maxEntries` stay in `defineConfig({ cache })`, and `maxEntries` applies only to the built-in memory store. A store is an object the server creates when it starts, so it belongs to the running app, not to the config only the build reads. The `CacheStore`, `CacheEntry` and `CacheStats` types are now exported from `@ecopages/core`.

    Before:

    ```ts
    // eco.config.ts
    defineConfig({ cache: { store: new RedisCacheStore(redis) } });
    ```

    After:

    ```ts
    // app.ts
    const app = await createApp({ cache: { store: new RedisCacheStore(redis) } });
    ```

- [#1305](https://github.com/ecopages/ecopages/pull/1305) [`7dafb6c`](https://github.com/ecopages/ecopages/commit/7dafb6c77060de4895de5b034b134ecd244e92bd) Thanks [@andeeplus](https://github.com/andeeplus)! - A Page's `cache` can now be a function of `{ props, params, query }` that returns `'static'` or `{ revalidate, tags }`, evaluated on every render, so each page of a dynamic route carries its own tags: ``cache: ({ params }) => ({ revalidate: 3600, tags: [`product:${params.slug}`] })``. `invalidateByTags(['product:chair-1'])` then drops only that page. The object form keeps working. New types: `GetCacheStrategy`, `GetCacheStrategyContext` and `StaticCacheStrategyInput`.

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

- [#1317](https://github.com/ecopages/ecopages/pull/1317) [`2e2d3bb`](https://github.com/ecopages/ecopages/commit/2e2d3bb2977ccc8321cd4ae70d767641b43d1621) Thanks [@andeeplus](https://github.com/andeeplus)! - Check the origin of unsafe requests on every route before validation, middleware or body reads, as Astro and SvelteKit do. A request is refused with HTTP 403 unless `Sec-Fetch-Site` is `same-origin` or `none`, or, without that header, `Origin` equals the request origin. A handler that serves clients without those headers (MCP, webhooks, token APIs) sets `crossSite: 'allow-non-browser'`, or `crossSite: false` to skip the check. The app sets `csrf: { trustedOrigins }` for exact extra origins and `csrf: false` to turn the check off, which is unsafe for routes that rely on browser credentials. It relies on the new `allowedHosts` check for a trustworthy `request.url`.

- [#1325](https://github.com/ecopages/ecopages/pull/1325) [`9499bb1`](https://github.com/ecopages/ecopages/commit/9499bb194fe20289148e0bbea4f79ab85c04b5d5) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `defineWebSocket()` to define a WebSocket route in its own file and register it with `app.websocket(definition)`. `app.websocket()` and `defineWebSocket()` now type `params` from the route pattern's `:name` segments and `socket.context` from what `context()` returns. Calls that passed type arguments, such as `app.websocket<Context, { roomId: string }>(path, handler)`, no longer compile: remove the type arguments, since both types are inferred now.

- [#1339](https://github.com/ecopages/ecopages/pull/1339) [`2a95d66`](https://github.com/ecopages/ecopages/commit/2a95d6638844fe46d7d4a689a33c742816f7456e) Thanks [@andeeplus](https://github.com/andeeplus)! - Development runs only through `ecopages dev`, from the dev server graph it builds, and in development a server module loaded outside the graph fails naming the commands that run one. Under `ecopages dev`, `createApp({ appConfig })` with a config other than the one the CLI loaded fails, since the graph belongs to that config: call `createApp()` and set options in `eco.config.ts`. Requests that arrive while the dev server restarts, including those that waited for it to be ready and Pages whose module load meets the restart, answer 503 instead of 500. Production never compiles a server module: `createApp()` from source still answers its inline handlers through `app.fetch()` with no build, but a route that loads a Page or a handler module needs `ecopages build` first, and fails with a message naming it when no build emitted that module. Removed, since every dev module now loads once from the graph: `HttpError.isHttpError()` and `HttpError.responseFor()` (use `instanceof HttpError` and `error.toResponse()`), the app module loader's `getDevelopmentGeneration()` and `invalidateDevelopmentGraph()`, which Processors no longer need, `buildServerModule()` and `recordCollectionBuild()` from `@ecopages/core/build`, `createSharedServerModuleImporter()` and `createCustomElementServerModuleImporter()` from `@ecopages/core/integration`, the `importServerModule` option of `createSsrScriptPreloader()` (the preloader imports each `ssr: true` script through the app module loader), the options of `importModule()` and `loadPageModule()` and their `RouteModuleLoadOptions` type (both take the file path alone), and the page-module, route-module and collection-build counters of the request pipeline metrics. In `@ecopages/content-processor`, `ContentProcessorPlugin` (from `@ecopages/content-processor/plugin`) no longer has the `collectionServerCompiledModules` property or the `ensureCollectionServerArtifact()` method: the graph builds a collection's server module with the Pages that import it.

- [#1334](https://github.com/ecopages/ecopages/pull/1334) [`9899529`](https://github.com/ecopages/ecopages/commit/9899529a9b17431b9df67bd3ee5b5ad1392285f5) Thanks [@andeeplus](https://github.com/andeeplus)! - Run `ecopages dev` from one server graph per process, as `ecopages build` does. The dev child no longer runs `app.ts` through tsx: before `app.ts` runs, the CLI builds and loads the config, sets each Processor up once, and builds `app.ts`'s graph into `<workDir>/server-graph/`, in a folder of the process's own that goes when it exits, then runs the graph's `app.mjs`. Each Page, Endpoint and view joins the graph on its first request and reuses every module the graph holds, so `app.ts`, the Pages and the Endpoints share one instance of each server module in dev, as under `ecopages start`; dev writes nothing under `distDir`. A save marks the modules that read the file stale, and a request rebuilds the stale modules it reaches before it is served, and an edit to a module only routes import applies without a restart, keeping the state of every module it did not change. An edit to `app.ts` or a module it imports restarts the dev server, as an edit to the config, a file it imports or a `.env` file does. A route that does not build keeps the last version that did, and the error shows in the browser overlay. When a Processor's data changes, the routes that import a module it provides, such as `ecopages:images` or a content collection, see the new data without a restart. A content collection's server module is built into the graph with the Pages that import it, instead of a separate build, so it shares their instance of every module it imports. A route that reaches a module of `app.ts`'s graph that imports a view, such as a barrel, restarts the dev server once and answers 503 meanwhile; `<workDir>/server-graph-shared-modules.json` remembers the module for the next start. On Node, stacks name the source files; Bun applies no source map to the graph's files, so its stacks name them instead. The files the config imports and the modules app code imports are two copies in dev too, as in `ecopages build`, so state the config writes into a module a Page imports is not what the Page reads. Without a config file `ecopages dev` now fails before `app.ts` runs, as `ecopages build` does, with a message to add `eco.config.ts` or pass `--config`. `ecopages dev:watch` now restarts the dev server on every server change through the CLI, instead of the runtime's `--watch`, and `ECOPAGES_ENTRY_WATCH` is gone.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`ef06237`](https://github.com/ecopages/ecopages/commit/ef06237b8b69a1c2b3ec2d4a86e47a03ead4e36f) Thanks [@andeeplus](https://github.com/andeeplus)! - Build the dev vendor graph before the response that needs it, so a cold first visit no longer reloads. `ecopages dev` crawls the browser module closure of every `.script.` file at startup, and of every module a render registers, such as a hydrated Page module or an island, before that render's HTML is sent, using the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, a dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files. Startup loads no Page module. The crawled packages join the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, which is versioned, drops an entry that fails while the others build, and keeps every entry through a failure of the whole graph, which can be transient. A page seen before costs no build. A first visit compiles each module once, a compile or vendor build that an edit, an install or an Integration setup made stale while it ran is redone rather than served, a dev module whose source no longer exists answers `404`, and React registers all the islands of a page in one call so their packages join one build. An edit that adds a bare import, or a change to installed packages, still rebuilds the graph. A rebuild that changes or drops a file of the previous build moves the graph to a new version and reloads every connected page, including pages that loaded none of the changed files; a rebuild that only adds files reloads nothing. Every dev page carries the vendor graph version it was rendered at in `<meta name="eco-browser-build">`: a page whose version is no longer current reloads when its HMR socket connects, and the browser and React routers make a full navigation to a page of another version, or to one with a version from one without, instead of swapping it in; `isSameBrowserBuild` is exported from `@ecopages/core/client` for a custom navigation runtime to make the same check. A rebuild that lands after a router accepted a page but before that page's modules load never mixes two vendor builds: the dev server refuses each request that names the earlier version with `409`, and the reload that the version change triggers replaces the page. `devPrewarmPaths` renders the listed Pages in the background after startup, which builds the packages their browser modules import, so their first visit is fast. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`5002fae`](https://github.com/ecopages/ecopages/commit/5002fae27d2584f3c77b0271b81f4997f751999b) Thanks [@andeeplus](https://github.com/andeeplus)! - Filesystem Routes accept a literal file extension: a static name (`feed.xml.api.ts`), a suffix after a param (`[handle].md.api.ts`), or a suffixed catch-all (`[...slug].md.api.ts`); a dot in a Page's own file name stays part of its name, so `docs/api.reference.tsx` is still written as `docs/api.reference.html`. These routes are matched like explicit routes and ranked with every other Filesystem Route. A route that collides with a `public/` asset fails the build and dev naming both, instead of refusing static extensions up front. Static builds emit the files an endpoint lists with `paths`; a path it does not list answers 404 under `ecopages start` and `ecopages dev` alike, and `ecopages dev` answers a listed path with the file the build would write and its file headers, rejecting a list the build would reject, and in server deployments a request whose `Accept` prefers `text/markdown` over `text/html` gets the response of the matching `.md` route, with every response of a twin path carrying `Vary: Accept`.

- [#1307](https://github.com/ecopages/ecopages/pull/1307) [`e984a32`](https://github.com/ecopages/ecopages/commit/e984a32e1479a0308e7dfa2d8a2471b7185ac429) Thanks [@andeeplus](https://github.com/andeeplus)! - Validate HTML form posts with `schema.body`. A route that declares `schema.body` now parses `application/x-www-form-urlencoded` and `multipart/form-data` bodies into a plain object before validation, so one schema serves a JSON client and a `<form method="post">` that works without JavaScript. A repeated key becomes an array, a multipart file stays a `File`, and values are strings, so coerce numbers in the schema. These content types used to answer HTTP 415; a malformed multipart body answers HTTP 400.

- [#1327](https://github.com/ecopages/ecopages/pull/1327) [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32) Thanks [@andeeplus](https://github.com/andeeplus)! - Register HMR handlers with `registerHmrHandler(moduleUrl, handler)` from `@ecopages/core/client`, which returns the function that removes the handler. `window.__ECO_PAGES__.hmrHandlers` is gone. A handler can return `false` to decline an update it cannot apply in place.

    The HMR client now loads from the development vendor graph instead of `/_hmr_runtime.js`, and the dev server loads it and the Dev Toolbar client with `<script type="module" src="...">` instead of an inline import. A Content Security Policy that allows `'self'` scripts allows both, so drop any hash or rule that named `/_hmr_runtime.js`.

- [#1324](https://github.com/ecopages/ecopages/pull/1324) [`40c95fa`](https://github.com/ecopages/ecopages/commit/40c95fab7744f0c0a221d577fc80851eb94c230a) Thanks [@andeeplus](https://github.com/andeeplus)! - Breaking for custom `IHmrManager` implementations: `resolveModuleUrl(specifier, importerPath)`, `registerEntrypoints(entrypointPaths)`, `invalidateCompiledModules()`, `markFilesChanged(filePaths)` and `markPluginModulesStale(plugins)` are now required, and the optional `getResolvedScriptOutput` is removed; register a Browser Script with `registerScriptEntrypoint` on each render instead. A `DevTransformBundleContributor` may now leave out `ownsModule` and `getModulePlugins`, so a contributor that only declares vendor entries or vendor plugins no longer stubs them.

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

- [#1369](https://github.com/ecopages/ecopages/pull/1369) [`22f1df3`](https://github.com/ecopages/ecopages/commit/22f1df3dc22ad67c33a972322e8ed7ab764792bc) Thanks [@andeeplus](https://github.com/andeeplus)! - Only the `ecopages` CLI sets an app's mode now. It passes the mode to the app process in an internal environment variable instead of a command-line flag. `createApp()` no longer reads `--dev`, `--build`, `--preview`, `--port` or `--hostname` from the command line, so a host program with flags of those names no longer switches the app into dev mode, a build or another port. Without the CLI, `createApp()` also leaves the process's `NODE_ENV` as it is. Run `ecopages dev`, `ecopages build` or `ecopages preview` instead of `node app.ts --dev`, `--build` or `--preview`, and set the port with `--port` on the CLI or `ECOPAGES_PORT`.

- [#1324](https://github.com/ecopages/ecopages/pull/1324) [`fc91f47`](https://github.com/ecopages/ecopages/commit/fc91f478d53f2851858937651d41abb0b89859a0) Thanks [@andeeplus](https://github.com/andeeplus)! - A click on a link whose hover prefetch is still in flight waits for that prefetch instead of requesting the page a second time, so a hover and a click request a reusable page once. A hover or focus prefetch now uses the browser's default fetch priority; a viewport prefetch or `router.prefetch()` keeps low priority, and a click never waits for one. `fetchNavigationPage()` takes a `prefetch` option for this. A page that forbids reuse, such as a cart or any Dynamic Page, is never shown from a prefetch: the click fetches it again, as soon as the in-flight prefetch's headers say so rather than after its body.

- [#1326](https://github.com/ecopages/ecopages/pull/1326) [`9dc8f48`](https://github.com/ecopages/ecopages/commit/9dc8f48f58d943a5de06b6e3574b2e11942a339e) Thanks [@andeeplus](https://github.com/andeeplus)! - Build and run production from one server graph. `app.ts`, every route and view, and the `ssr: true` scripts are entries of one build, so `ecopages start` evaluates each server module once: `app.ts`, Pages and Endpoints share module state and classes. Core and the Ecopages packages are no longer bundled into the server output: they load from `node_modules` like any package, so the app, the config, the build and every Worker run on one core. `ecopages build` and `ecopages preview` now run in one process, without tsx: the config is built and loaded, the Processors are set up once, the server graph is emitted into `dist/server/`, and its `app.mjs` runs the build, so the static export uses exactly the modules `start` serves; a static-only build leaves no `dist/server/`. During the build the config and the files it imports keep their source `import.meta`, so a build tool the config imports, such as a Markdown plugin, finds its files next to its source. The config is loaded from a build of its own, so during `ecopages build` and `ecopages preview` a module that both the config and app code import is two modules, one for each, where it was one before: state the config writes into it, such as a registry it fills, is not what a Page reads at build time. `ecopages start` does not run the config. Compute such values in the module app code imports instead. `dist/server/app.bundle.mjs` is gone: `app.mjs` is the compiled `app.ts`, and a wrapper that imports it needs no `ECOPAGES_CONFIG_FILE`, only `NODE_ENV=production`, which `ecopages start` sets. A view imported anywhere in `app.ts`'s import graph stays a View Reference, as before, and a Page that imports the same file shares its one instance; a module both `app.ts` and a Page reach, such as a barrel, gets the real view. App code's `import.meta` names its emitted file in `dist/server/` in production, as before, and now also during `ecopages build` and `ecopages preview`, which run `app.ts` and the modules it imports from the server graph where they ran from source before: declare a file app code reads next to its module, at build time or at runtime, in `serverFiles`, which the build copies before `app.mjs` runs. The config runs only at build, from its source, so a file it reads next to itself needs no `serverFiles` entry. Under `ecopages dev`, `build` and `preview` the config is the file the CLI resolves (`--config`, `ECOPAGES_CONFIG_FILE` or `eco.config.ts`), and the build evaluates `app.ts` once; a `createApp({ configFile })` that names another file now fails, naming both files, so pass it with `--config`. An inline `createApp({ userConfig })` fails there as well, with a message to move the config into `eco.config.ts`. Under `ecopages build` and `ecopages preview`, an `app.ts` that moves `distDir` or `workDir` away from what the config sets, through `loadEcoPagesConfig({ directories })` or a `createApp({ appConfig })` that builds into other folders, fails with a message to set it in `eco.config.ts`: the build emits the server graph into the config's `distDir` before `app.ts` runs. Programmatic hosts that call `createApp()` outside the CLI keep these options. A running server graph ignores `ECOPAGES_CONFIG_FILE`. A `serverFiles` entry named like a file the build writes into `dist/server/` (`manifest.json`, `package.json`, `app.mjs` and the others) now fails the build. A view whose Integration compiles it itself, such as an `.html` view, can now only be imported from `app.ts` or a module only `app.ts` reaches, where it becomes a View Reference: any other module that imports one, such as a Page, or a barrel both `app.ts` and a Page import, fails the build, naming the importer, the view and the route. `ECOPAGES_UNIFIED_PAGES_GRAPH` is removed: setting it to `0` made `ecopages build` skip `dist/server/server-modules.json`, which `ecopages start` requires; every production build now emits the server graph and its map. The production browser build now checks a CSS Module a Browser Script imports against every Page that loads the script, so one Page's stylesheet no longer stands in for another's: a Page that loads such a script and does not deliver the CSS Module fails the build, where it got the class names without the styles. `ecopages build` and `ecopages preview` now fail when `app.ts` finishes without calling `app.start()`, for example behind a condition that does not hold, instead of exiting without building. In a monorepo, the warning about server output that imports packages from outside the app folder is now one line for the whole server graph, instead of one line per output file. Core keeps one render context per instance, in its own module state instead of on `process`, and one core per process is now guaranteed in every mode: production keeps core external and refuses to bundle a copy, and `ecopages dev` loads it once too.

- [#1367](https://github.com/ecopages/ecopages/pull/1367) [`01c861f`](https://github.com/ecopages/ecopages/commit/01c861f501b90e0e942a633d059ad9730aac1209) Thanks [@andeeplus](https://github.com/andeeplus)! - Close gaps in `ecopages dev` module serving and in the Bun entry view scan.

    - A dev module URL keeps its source extension (`/assets/__eco_dev__/pages/index.tsx`), so two modules of one base name, such as `a.ts` and `a.tsx`, each have a URL that leads back to their own file. Before, every `.ts`, `.tsx`, `.jsx`, `.js`, `.mdx` and `.md` module was served at a `.js` URL, and two of one base name shared it. Every module is still served as JavaScript.
    - A named import of a project `.cjs` module links in the browser in `ecopages dev`: the import reads the module's `module.exports`, as an import of a CommonJS package already does and as the production build does.
    - React's client graph reads a file an `fs.readFileSync(path.resolve('...'), 'utf8')` call inlines only when the browser module keeps that call, after the server-only code such as a Page's `props` is removed, so a file only `props` reads is no longer read or watched. In `ecopages dev` it reads the file through the dev server's access policy: a file the server may not read, such as `.env` or a file outside the allowed roots, fails the compile naming the module and the file, and is never opened.
    - `DevTransformBundleContributor.getModulePlugins` receives the dev server's access policy as a third argument (`DevTransformFileAccess`), for a plugin that reads a file other than the module it compiles.
    - In a Bun process launched with `--tsconfig-override`, builds resolve tsconfig `paths` from the override file, as Bun resolves the app's own modules, so the entry view scan finds a view imported through an alias only the override defines.

- [#1346](https://github.com/ecopages/ecopages/pull/1346) [`b2fe5d4`](https://github.com/ecopages/ecopages/commit/b2fe5d4ca1502adb278bd53325349549f3379662) Thanks [@andeeplus](https://github.com/andeeplus)! - Only `eco.page` makes a view, and a script view from a package is a View Reference.

    - A script file the server entry imports becomes a View Reference only when its default export is a literal `eco.page(...)` call in that file, directly or through a `const` it exports as default. A default-exported plain component imports as itself, and so does a file that re-exports another module's default: it evaluates as an ordinary module, and passing an arbitrary exported value to a render API fails, since only a View Reference or a declared Page is a view. A barrel is an ordinary module, but its own import of a view still becomes a View Reference; import a view from the file that declares it. A file that is not a script module (`.html`, `.mdx`) is still a view as a file.
    - A script Filesystem Route must default-export the `eco.page(...)` call it holds: a Page a wrapper function in the file returns, or an `eco.component(...)`, fails with the literal-call message. The identity transform marks the identity of that call with `defaultPage: true` (`ComponentIdentity.defaultPage`), the same reading that classifies a view.
    - A loader given to `app.static` or an error-page helper with a `filePath`, and the loader of a View Reference, must return the Page that file default-exports. A component passed directly and a loader without `filePath` are not checked.
    - An `eco.page` script view a package holds, linked in a workspace or installed in `node_modules`, is a View Reference named by its package key, as a view of the app is, so `ctx.render` and `app.static` build, load and hydrate it the same way in `ecopages dev` and from a build moved to another folder. The identity transform and the JSX setup now apply to an Integration-owned module under `node_modules`, so two installed copies of one such package, one per set of peer versions, fail with "Two installed copies". An `.html` or `.mdx` view of a package fails the build, naming the fixes. `ecopages dev` does not watch `node_modules`: restart it after editing an installed copy.
    - A server build resolves package imports with the request's conditions, or else those of the runtime that runs it: on Node 24 `node`, `node-addons` unless `--no-addons` and `module-sync` unless `--no-experimental-require-module`; on Bun `bun`, `node` and `node-addons` unless `--no-addons`; on both, its `--conditions`. On Node, `NODE_OPTIONS` is read as Node reads it, quotes included, and the command line overrides it, and `module-sync` follows the process's own `require(esm)` setting, `--no-require-module` included; Bun reads `BUN_OPTIONS` and not `NODE_OPTIONS`. With `externalPackages`, whether a declared package import stays external is decided from the file the build itself resolves it to, with the import's own resolve options, its kind and attributes included, so a `require()` and an `import` of the same package are each judged by their own file, afresh in each build. It is compiled with the app only when that file is TypeScript, JSX, a stylesheet (a CSS Module's class map, or the empty module of a side-effect import), an `.html` or `.mdx` file an Integration owns, or a `.js`, `.mjs` or `.cjs` file of an Integration's extension that declares an `eco.page` view, so a registered `.js` extension does not bundle the app's React; any other file, and an import that does not resolve, stays external.
    - The literal call is read whatever comments or spaces separate `eco`, `.` and the factory, and `eco[name](...)` is never one.
    - In `ecopages dev`, an edit that makes a view the server entry imports a plain module restarts the server, and the dev transform serves the modules of an installed package that a registered entrypoint reaches, and no other file of it, so a view of an installed package hydrates. The dev transform judges each file by its real path on every request. A module the server registers itself (a Page, a template, an Integration's runtime script) and every module a served module imports is served wherever its real path lies, a package linked from outside the workspace with `pnpm link` or `file:` included, as Vite serves the modules of its graph. A request for any other path is served only when its real path lies in the workspace root, outside `node_modules`: the nearest folder with `pnpm-workspace.yaml`, `lerna.json` or a `package.json` that declares `workspaces`, or the app root. A link retargeted outside it stops being served unless a graph reaches its new target. A file the server may not read now is never opened: not to hash it for the URL of a module that imports it, not to follow a tsconfig alias to an `index` barrel, which an import resolves by path alone, and not to discover the Components a module imports from it. A link moved to another file, of the same content or not, is compiled again, and a failed compile answers with the last good module only of the file the link names now. Before any of that, the files Vite's default `server.fs.deny` names are never served, whatever their extension: `.env`, `.env.*`, `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml` and any file inside a `.git` folder. JSON files under the allowed roots are still served, as Vite serves them.
    - `scanSourceEntryViews` (`@ecopages/core/server-graph`) lists the views the server entry's import graph imports, with their Integration, for a process that does not run the app. `exactPathFilter` and `loaderPathSpelling` (`@ecopages/core/view-reference`) build a filter of exact paths in the spelling a loader uses.
    - `isExemptFromViewReference` takes only `entryPath`, `isIgnoredViewPath` is removed, `findViewOwner` owns a file under `node_modules` too, and `isViewModule`, now exported from `@ecopages/core/server-graph`, answers `true` for an `eco.page` default, or for a file that is not a script module.

    The `ecopages` source launch preload (`types`, `preview --serve-only`) applies the same rule, from a package as from the app, and classifies the resolved file, so a view a package exports without its extension is rewritten too. On a Bun release whose `onLoad` cannot fall through (oven-sh/bun#5303), it intercepts only the views the server graph build's scan of the entry finds, run in a process of its own with the launch's `--conditions`, `--no-addons`, `--tsconfig-override` and `--preserve-symlinks`, its working directory, and its environment without `BUN_OPTIONS`, so a `--watch` there does not keep the scan running, and the entry as its main module (`process.argv[1]` and `Bun.main`) followed by the entry's arguments, so a CommonJS module or a file another plugin loads keeps its loader; that scan adds about 170 ms to a Bun launch of the kitchen-sink app. On a Bun whose `onLoad` falls through, it scans nothing and leaves plain files to the next loader.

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

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`5ca2ced`](https://github.com/ecopages/ecopages/commit/5ca2cedbfe1b0494bb5fd90ff0012f6e4d01d493) Thanks [@andeeplus](https://github.com/andeeplus)! - Core no longer generates JavaScript text for a Browser Script to bundle. A script is a file or a package, so every entry of the app-wide browser build is a real source path and its dependency key is that path; an inline `content` script is written as authored and never processed, cached or recorded in the Processed Asset Ledger.

    Breaking for Integration authors: the `content` script processor and the `InlineContentScriptAsset` bundling path are gone, with `AssetFactory.createContentScript` and `createInlineContentScript` (use `createInlineScript`). `IHmrManager.rewriteModuleImports` is removed; to link a package from a script, use `IHmrManager.resolveModuleUrl(specifier, importerPath)`, which returns the URL an import of the package gets in development, `packagePageDependencies` merges only consecutive stylesheets, and `@ecopages/ecopages-jsx` no longer groups page scripts into a generated bundle through `prepareAssetDependencies`. A `prepareAssetDependencies` hook that relied on a generated script now receives the script files themselves.

- [#1307](https://github.com/ecopages/ecopages/pull/1307) [`b1b21f7`](https://github.com/ecopages/ecopages/commit/b1b21f772c680d38d45107b45248a32a5ca10677) Thanks [@andeeplus](https://github.com/andeeplus)! - Build the request URL on the Ecopages server (Node or Bun) from the `Host` the visitor sent, so `new URL(request.url).origin` in an Endpoint or Explicit Route is the address they used instead of the address the server listens on. A request whose `Host` is missing or is not a plain host is refused, see `allowedHosts`. `X-Forwarded-Host` and `X-Forwarded-Proto` are read only with the new `trustProxy` option in `defineConfig`: `true` for both, or `{ host: true }` or `{ proto: true }` for one, each safe only behind a proxy you control that overwrites that header.

- [#1307](https://github.com/ecopages/ecopages/pull/1307) [`d303338`](https://github.com/ecopages/ecopages/commit/d30333816105a818eb16a09e1b5fff50e9d59cce) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `onInvalid(issues, context)` to routes. A request that fails a route's `schema` still answers HTTP 400 with the issues as JSON, but a route that serves an HTML form can now answer it in its own way, for example by redirecting back with a message. It is available on the define helpers, endpoint file exports, `app.get()` and the other route options, and in groups.

- [#1307](https://github.com/ecopages/ecopages/pull/1307) [`f3edc5a`](https://github.com/ecopages/ecopages/commit/f3edc5ac45cdeeab1c52666b1274f31d0c12fe40) Thanks [@andeeplus](https://github.com/andeeplus)! - Support a literal suffix after a route param, such as `app.get('/products/:handle.md', ...)` or `[handle].md`. The segment matches only paths that end with the suffix and captures the part before it, so a Markdown twin of a page no longer collides with the Page `/products/[handle]`; it ranks after a literal segment and before a bare param. In the colon spelling a dot now always starts the suffix, so a route that relied on `:file.json` naming a param `file.json` must rename it; `[file.json]` is unchanged. A suffix cannot hold `:`, `[` or `]`.

- [#1307](https://github.com/ecopages/ecopages/pull/1307) [`f35b13d`](https://github.com/ecopages/ecopages/commit/f35b13d45ff6c79fac977f1b349f33fe13cbb028) Thanks [@andeeplus](https://github.com/andeeplus)! - Limit the request body a route's `schema.body` reads, and read it after the route's middleware. A body over the new `maxRequestBodySize` option (10 MiB by default; `Infinity` for no limit) answers HTTP 413, refused from `Content-Length` or while it streams, so it is never buffered whole. The body is now parsed and validated after the route's `middleware` runs, so a middleware that refuses the request answers before any of the body is read; a middleware sees `body` unset, and `params`, `query` and `headers` are still validated before it.

- [#1376](https://github.com/ecopages/ecopages/pull/1376) [`7fecff2`](https://github.com/ecopages/ecopages/commit/7fecff2d9f7c047aa4f06e481ae71f4ff171d876) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` no longer loads the static site generator, the dev session, the Project Watcher, the HMR manager, the dev toolbar or the port prompt. The app a server graph creates comes from `@ecopages/core/serve`, and the `ecopages` CLI hands it the build or dev side through an app host; a production start gets none and only serves.

    - A taken port at `ecopages start` fails with `Port <port> on <hostname> is already in use`, naming the port, and asks nothing. `ecopages dev` and `ecopages preview` still offer the next free port.
    - Running a graph's `app.mjs` with the build or preview mode but without the `ecopages` CLI fails, since only the CLI hands the app the static export.

    Breaking changes, acceptable before 1.0:

    - `createAppFromServerGraph` moves from `@ecopages/core/create-app` to `@ecopages/core/serve`, which also exports `EcopagesApp`. An app created from source keeps importing `createApp` from `@ecopages/core/create-app`.
    - A custom Integration's HMR manager and code that builds its own port handling no longer get the dev toolbar or the port prompt from core by default: the `ecopages` CLI supplies them in dev and preview.

- [#1371](https://github.com/ecopages/ecopages/pull/1371) [`aec86af`](https://github.com/ecopages/ecopages/commit/aec86afaca1c4192a0d88d7aafdb62b2b62530e4) Thanks [@andeeplus](https://github.com/andeeplus)! - Resolve assets at `ecopages start` from the asset ledger alone, without loading the Processors or the bundler. Renderers now depend on an `AssetResolver`: a sealed start gives each Integration one that reads the ledger, and `ecopages build` and `ecopages dev` give it the `AssetProcessingService`, which runs the Processors.

    Breaking changes, acceptable before 1.0:

    - The renderer option and hook-factory field `assetProcessingService` is now `assetResolver`, typed `AssetResolver` (exported from `@ecopages/core/integration` and `@ecopages/core/serve`), with `processDependencies()` and `processDependenciesInDeclarationOrder()`.
    - `IntegrationRenderer.setHmrManager()`, `AssetProcessingService.setHmrManager()` and `AssetProcessingService.getHmrManager()` are removed. Renderers read the HMR manager from `appConfig.appRuntime.build?.hmr`.
    - An app finalized for serving only, whose asset ledger is not sealed, fails Integration `setup()` with `Missing build runtime` instead of processing assets on request.

- [#1375](https://github.com/ecopages/ecopages/pull/1375) [`31d6f47`](https://github.com/ecopages/ecopages/commit/31d6f47053c202408ecad5b9bd3d20a60aac6190) Thanks [@andeeplus](https://github.com/andeeplus)! - Check HTML Pages and inline scripts in the build, so `ecopages start` loads no script compiler, parser or resolver for them. An HTML Page whose classic `<script src>` cannot be a classic script, or whose inline module script imports a relative file, now fails when the build or dev compiles the Page, naming the HTML file. An inline script declared with `content` is checked when the build prepares its route; a start serves it as the build checked it.

- [#1370](https://github.com/ecopages/ecopages/pull/1370) [`08e574f`](https://github.com/ecopages/ecopages/commit/08e574f4b9ffc81161d5f350e5b9719f16acb91c) Thanks [@andeeplus](https://github.com/andeeplus)! - A script now names its build plugins by bundle profile, so serving a React Page or island never constructs a bundler plugin.

    **Breaking:**

    - `AssetDefinition.bundleOptions.plugins` is replaced by `bundleOptions.profile`, `{ integration, id, input? }`, with a JSON `input` that holds no absolute path. The dependency key hashes the profile instead of each plugin's name and `cacheKey`.
    - An Integration that names a profile maps it to plugins with `bundleProfiles(profile)`, which only the build calls. The default knows no profile, and a profile of an unregistered Integration fails the build. React provides `react-page` and `react-island`.
    - `processed-assets.json` moves to format 10: `ecopages start` on an older build fails and asks you to run `ecopages build` again.
    - React drops `ReactRendererConfig.getMdxLoaderPlugin`, the `ReactRenderer.bundleService` getter and the `mainFields` bundle option: the React profiles supply the MDX loader, and the renderer no longer holds a bundler.

- [#1360](https://github.com/ecopages/ecopages/pull/1360) [`ab59aa1`](https://github.com/ecopages/ecopages/commit/ab59aa12d247994e77b0428c3f26ee2f648acbf2) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep build tooling out of what a Page and a production start load. Importing `@ecopages/core` no longer loads the module parser, the tsconfig resolver or `magic-string`.

    Breaking changes, acceptable before 1.0:

    - `attributeMdxComponentIdentity` moves from `@ecopages/core` to `@ecopages/core/build`.
    - The new `@ecopages/core/serve` entry exports the helpers a renderer or a running app uses, and `@ecopages/core/build` no longer exports them: `contentHash`, `findIntegrationForFile`, `SourceKeys`, `toSourceKey`, `loadProductionServerModules`, `missingProductionServerModuleError` and `isProductionRuntime`. `isProductionRuntime` stays on `@ecopages/core`, `@ecopages/core/integration` and `@ecopages/core/processor` too.
    - `isViewModule` moves from `@ecopages/core/view-reference` to `@ecopages/core/server-graph`.
    - `@ecopages/mdx/core` is removed. Import `createMdxLoaderPlugin` from `@ecopages/mdx/core/loader`. Import the option and extension helpers and their types (`resolveMdxCompilerOptions`, `appendMdxExtensions`, `MdxCompilerOptionsInput` and the rest) from `@ecopages/mdx/core/utils`, which loads no MDX compiler.

- [#1379](https://github.com/ecopages/ecopages/pull/1379) [`54005e4`](https://github.com/ecopages/ecopages/commit/54005e4d1663513b655caebb28495627951dbbe8) Thanks [@andeeplus](https://github.com/andeeplus)! - The config now runs at build time only. `ecopages build` no longer emits `dist/server/eco.config.mjs`: it writes `dist/server/eco.serve.mjs`, the serve config, which records the config fields a server reads (`baseUrl`, the directories, `maxRequestBodySize`, `trustProxy`, `allowedHosts`, `csrf`, `headers`, `defaultMetadata`, `cache`) and each Integration's serve module with its options, as data. `ecopages start` and `node dist/server/app.mjs` load that file and never import `eco.config.ts`, so a start sets up no Processor and loads none of the build tooling the config imports. `loadEcoPagesConfig()` in `app.ts` returns that serve config at start, with serving Integrations and no Processor or loader. `ECOPAGES_BASE_URL` still overrides the recorded `baseUrl` at start; other per-deploy values are read from the environment in `app.ts`. A `dist/` built by an earlier version fails to start with a message to run `ecopages build` again.

    Before:

    ```text
    dist/server/
      app.mjs
      eco.config.mjs   # the config, run again by every start
      manifest.json
    ```

    After:

    ```text
    dist/server/
      app.mjs
      eco.serve.mjs    # serve fields and Integration serve options, recorded at build
      manifest.json
    ```

    The config is build-time code, so a value it computes when it runs is fixed at build:

    ```ts
    // eco.config.ts
    export default defineConfig({ baseUrl: process.env.SITE_URL });
    // Before: `ecopages start` ran the config again, so SITE_URL was read at start.
    // After: SITE_URL is read by `ecopages build`; set ECOPAGES_BASE_URL at start to serve another origin.
    ```

    The serve options an Integration records must be JSON. A function, a class instance, a symbol or a cycle in them fails the build, naming the Integration and the option's key path, such as `Integration "react" declares serve options that are not JSON: options.router.onNavigate is a function`.

    The build guard now also covers Ecopages build entries. When app code, such as an upload Endpoint, imports an Ecopages package entry whose code reaches build tooling, such as the main entry of `@ecopages/image-processor`, the build fails, naming the entry and the chain to the build-only package. Import the value from a runtime export of the package, or use the package it wraps, such as `sharp`, directly. A package app code imports itself is still allowed.

    The content collection scanner reads frontmatter with a YAML parser and no longer loads `vfile`, so a Dynamic Page that scans a collection at request time loads no build tooling.

- [#1368](https://github.com/ecopages/ecopages/pull/1368) [`02caa4a`](https://github.com/ecopages/ecopages/commit/02caa4a95aa0e3bd75316fef5b82608473e3785c) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep the build adapter and the build manifest out of the app runtime's serve state. The app runtime no longer creates the bundler itself, build and development state is attached apart from it, and the app's module loader no longer imports the server graph build.

    Breaking changes, acceptable before 1.0:

    - The build and development state of the app runtime moves to `runtime.build`: the HMR manager (`hmr`), the build adapter, build manifest, build queue and build-input index, the processed stylesheets, the development invalidation and stylesheet services, and the static Component renders. An Integration's `setup()` and `hmr()` read the HMR manager as `context.runtime.build?.hmr`. `runtime.build` is `null` for an app finalized for serving only.
    - `requireBuildRuntime()`, exported from `@ecopages/core/integration`, returns that state and throws when the app has none.

- [#1362](https://github.com/ecopages/ecopages/pull/1362) [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0) Thanks [@andeeplus](https://github.com/andeeplus)! - `dist/` alone is the deploy. `ecopages build` copies every package the server imports, core and the Integrations included, into `dist/server/node_modules/`, so a copy of `dist/` runs with `node dist/server/app.mjs` or `bun --no-install dist/server/app.mjs`, with no `node_modules`, source or install beside it. Packages with native addons are copied for the platform that built them; `dist/server/manifest.json` records it, and the server and `ecopages start` fail at once on another platform, naming the package. `build.standalone: { include }` copies packages no import names literally, such as one generated into `node_modules` at install, and `build.standalone: false` keeps the server loading packages from the app's `node_modules`. A package copied from a source folder rather than an install, such as a workspace package or a `link:` dependency, leaves its dotfiles and dot-folders behind, so its `.env` or `.git` never reaches `dist/`. Type declarations and source maps of the copied packages stay behind too, and a package brings the peers it declares only when its code loads modules by a computed name, such as with `createRequire`, and does not already import them, so a `typescript` peer kept for types copies no compiler.

    A plain `node dist/server/app.mjs` is a production run from its first module: the server entry sets `NODE_ENV` to `production` when the environment leaves it unset, before any module of the app runs, so a package that picks its build as it is imported, such as React, loads its production build. `ecopages start` on Bun runs `bun run --no-install`, so a package missing from `dist/` fails instead of being installed from the registry. The React Integration loads React from the server graph's folder.

    `@ecopages/file-system` adds `fileSystem.cloneFile()`, which copies a file as a clone where the file system supports it.

    Breaking, acceptable before 1.0: a deploy that copied `node_modules` beside `dist/` still runs, but no longer needs it; remove it, or set `build.standalone: false`. The server loads no `.env` file itself: `ecopages start` still loads them, and a direct run takes them from the runtime, as `node --env-file=.env dist/server/app.mjs`.

- [#1378](https://github.com/ecopages/ecopages/pull/1378) [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7) Thanks [@andeeplus](https://github.com/andeeplus)! - `ECOPAGES_BASE_URL` now wins over the config's `baseUrl` at a production start (`ecopages start` or `node dist/server/app.mjs`). It sets the canonical links, the request origin and the host the server answers, so one build can serve another origin. Pages pre-rendered at build, `sitemap.xml` and robots keep the build's `baseUrl`; only pages rendered at request time use the variable's origin. When it names another host, the config's own host is no longer allowed: list it in `allowedHosts` to keep answering it. Under `dev`, `build` and `preview` the config's `baseUrl` still wins and the variable only fills an unset one.

- [#1378](https://github.com/ecopages/ecopages/pull/1378) [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` runs the serve config the build recorded. It fails before launching when given `--config`, pointing at `ecopages build`, and ignores `ECOPAGES_CONFIG_FILE`. The app loads `dist/server/eco.serve.mjs` next to its server graph, so a variable left in a deploy environment can no longer point a start at another file, and a start no longer fails because the variable names a source config the deploy does not ship. `dev`, `build` and `preview` still take `--config` and `ECOPAGES_CONFIG_FILE`.

    Before:

    ```sh
    ECOPAGES_CONFIG_FILE=site.config.ts ecopages build
    ECOPAGES_CONFIG_FILE=site.config.ts ecopages start
    ```

    After:

    ```sh
    ECOPAGES_CONFIG_FILE=site.config.ts ecopages build
    ecopages start
    ```

- [#1378](https://github.com/ecopages/ecopages/pull/1378) [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7) Thanks [@andeeplus](https://github.com/andeeplus)! - A production start no longer sets any Processor up: it calls neither `setup()` nor a restore hook, since what Pages need from a Processor is already in `dist/`. The Processor hook `restoreProductionRuntime()` is renamed `restoreBuildOutputs()`, and only a build worker, the Lit static-render worker, calls it instead of `setup()`. A custom Processor that overrides `restoreProductionRuntime()` renames the override; one that relied on it at start must emit what Pages need as server modules they import.

    Before:

    ```ts
    class MyProcessor extends Processor<MyConfig> {
    	override async restoreProductionRuntime(): Promise<void> {
    		this.index = await readIndexFromDist();
    	}
    }
    ```

    After:

    ```ts
    class MyProcessor extends Processor<MyConfig> {
    	override async restoreBuildOutputs(): Promise<void> {
    		this.index = await readIndexFromDist();
    	}
    }
    ```

### Patch Changes

- [#1305](https://github.com/ecopages/ecopages/pull/1305) [`ed87519`](https://github.com/ecopages/ecopages/commit/ed87519a54333fa7f2b0b0ab570eb7a5df37e2e2) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` now emits the server bundle whenever a Page needs a server at run time: a Page with `cache: 'dynamic'`, a revalidating `cache` (an object or a function) or Page middleware, and a Page, an HTML Page included, that declares no `cache` while the app's `cache.defaultStrategy` is `'dynamic'` or revalidating. An app whose only server need was such a Page used to build a static-only `dist/` that `ecopages start` refused and `ecopages preview` answered with a 404 for that Page, so it needed a dummy Endpoint.

- [#1388](https://github.com/ecopages/ecopages/pull/1388) [`9ce1c90`](https://github.com/ecopages/ecopages/commit/9ce1c9046789f6a16abdbac7704d670c6ab42f27) Thanks [@andeeplus](https://github.com/andeeplus)! - On Windows, a `createApp({ configFile })` path on another drive than `dist/` is no longer written into `dist/server/manifest.json` as an absolute path of the build machine. `ecopages start` rejects that path, as it rejects any path the build did not record; name the config by a path on the drive of `dist/`.

- [#1343](https://github.com/ecopages/ecopages/pull/1343) [`566f2ac`](https://github.com/ecopages/ecopages/commit/566f2ac0d7ad74ccd4c0c2075e3b32d6dbe3e831) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a Page that lists a content collection now shows an entry created or deleted while the dev server runs after it hydrates. The browser module kept the old list, so hydration replaced the server-rendered list with it.

- [#1317](https://github.com/ecopages/ecopages/pull/1317) [`2dcb357`](https://github.com/ecopages/ecopages/commit/2dcb357a391f3a8c4f55d9e9b2f684eaa1da227f) Thanks [@andeeplus](https://github.com/andeeplus)! - Serve local JSON imports of Browser Scripts in development, import attributes included, through the same Rolldown loader as production, and update the importing scripts when the data changes.

- [#1343](https://github.com/ecopages/ecopages/pull/1343) [`3615038`](https://github.com/ecopages/ecopages/commit/3615038d1ade8c22c638aa4ce7edeb6005c26695) Thanks [@andeeplus](https://github.com/andeeplus)! - The dev server no longer answers 404 for existing routes right after it starts. A route refresh started by a file saved during startup could overlap the end of startup, and every route then answered 404 until the refresh finished.

- [#1366](https://github.com/ecopages/ecopages/pull/1366) [`0ae770a`](https://github.com/ecopages/ecopages/commit/0ae770a14c89d95d756e53ad86851ab8ed8d06e4) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a request no longer waits indefinitely while repeated package installs keep restarting the vendor build. After 5 seconds the request is refused, and the page reloads once the installs settle. A page rendered while an install moved the HMR client is also refused instead of loading the old client.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`2c69f79`](https://github.com/ecopages/ecopages/commit/2c69f799535e66d4b015824bcbb0b0e5fa14ce6e) Thanks [@andeeplus](https://github.com/andeeplus)! - Close Node connections when an error response interrupts an unfinished upload.

- [#1369](https://github.com/ecopages/ecopages/pull/1369) [`41a55c6`](https://github.com/ecopages/ecopages/commit/41a55c6ba20f91dd742c54d56d43c9770bc2f331) Thanks [@andeeplus](https://github.com/andeeplus)! - An HTML Page with an inline `<style>` no longer reads the disk on every render to identify the style: the Page records the style's identity when it loads. In a measured render of a Page with two inline styles in `ecopages dev`, the render took about a tenth of the time it took before.

- [#1316](https://github.com/ecopages/ecopages/pull/1316) [`6d784ce`](https://github.com/ecopages/ecopages/commit/6d784ce8a1ca636ac5f1822350346557beeb91ed) Thanks [@andeeplus](https://github.com/andeeplus)! - Stop reusing a `{ revalidate: N }` page for the whole session. The navigation cache now expires a page after the positive `max-age` of its response, so the next navigation fetches it again, and counts the `Age` header of a shared cache against it. A page sent with `max-age=0` (a Static Page) or with no `max-age` is still reused for the session. `cacheNavigationHtml()` takes an optional `{ maxAge }` as its fourth argument.

- [#1289](https://github.com/ecopages/ecopages/pull/1289) [`1cef2ec`](https://github.com/ecopages/ecopages/commit/1cef2ec951ce6009735d47f9a549aa722e733691) Thanks [@andeeplus](https://github.com/andeeplus)! - The browser router no longer serves a page from its navigation cache when the response was sent with `Cache-Control: no-store` or an unqualified `no-cache`, such as a `cache: 'dynamic'` Page. It fetches that page on every navigation, back and forward included. `fetchNavigationPage()` in `@ecopages/core/client` follows the same rule for custom navigation runtimes: it returns such a page without caching it and drops any copy held for its URLs. Hovering a link to such a page still prefetches it once, but that copy is never shown: the click fetches the page again. The document the router starts on is no longer cached, because its response headers cannot be read; the first return to it fetches the page.

- [#1385](https://github.com/ecopages/ecopages/pull/1385) [`2a2128a`](https://github.com/ecopages/ecopages/commit/2a2128a5aefbe2fb040efba9e6936e5f30293260) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a standalone `ecopages start` not finding a node-module script of a workspace TypeScript package, such as the hydrator an Integration declares: the script is now keyed by the source file the build compiled, as other package files are.

- [#1341](https://github.com/ecopages/ecopages/pull/1341) [`a1cc4ad`](https://github.com/ecopages/ecopages/commit/a1cc4ad3a879a023a1de855a3a402cabc62a163f) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages start` of a build moved to a folder at another depth when the app links a workspace package outside its root. The build named such files by a path that climbed out of the app root, so after the move it no longer found the scripts, server modules and components it had recorded. It now names a file outside the app root by its package (`package:<name>@<version>/<path>`), and `ecopages build` and `ecopages dev` both fail with a message naming any file that is outside the root and outside every package with a name, including a folder linked into the app from elsewhere, where dev used to accept it. A package a deploy copied into `node_modules` inside the root is named by its package too. Server output names such a module by its package too, in its file name and its sourcemap, so a stack trace reads `package:<name>@<version>/<path>`, and it no longer carries `// <module id>` comments. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.

- [#1369](https://github.com/ecopages/ecopages/pull/1369) [`753dc13`](https://github.com/ecopages/ecopages/commit/753dc130ccfdb3ae8fe837f97e7e6fb11f9e83cc) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a content collection entry created while a page that lists the collection is open now updates that page without a full reload, whatever the entry's extension or folder. Before, a `.md` or `.json` entry reloaded the page, and the update of other entries depended on which HMR strategy their extension matched.

- [#1383](https://github.com/ecopages/ecopages/pull/1383) [`22118c5`](https://github.com/ecopages/ecopages/commit/22118c52da5542964f464aef4eb4e0fb830d1a11) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` no longer lists the app's whole `node_modules` folder on its first request. A start keys a file of a linked workspace package from the packages the build recorded, so a build from an earlier version fails startup and asks for `ecopages build` again.

    A start now accepts a `createApp({ configFile })` that names the config through a second link, as the build did, without reading the source config, so it also starts when the source tree is not deployed.

    A start imports each server module from the file the `dist/` check validated, so a module that links out of `dist/` fails there too.

- [#1388](https://github.com/ecopages/ecopages/pull/1388) [`0f9e454`](https://github.com/ecopages/ecopages/commit/0f9e45422f3165a01edf41aca453c1a3001cf2d8) Thanks [@andeeplus](https://github.com/andeeplus)! - A `"__proto__"` key in an Integration's serve options or in a serve config field, such as `defaultMetadata`, now reaches `ecopages start` as the key the build saw, instead of becoming the object's prototype. A `maxRequestBodySize` that is not a number, such as the string `'1024'`, now fails the config load instead of passing as a limit.

- [#1353](https://github.com/ecopages/ecopages/pull/1353) [`b0666ec`](https://github.com/ecopages/ecopages/commit/b0666ec4a8de482285f0215d216b7bf5da325879) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` from a complete build no longer reads the source tree, and renders what the build rendered. Once started, the server reads nothing outside `dist/` through the file system but installed packages, whether `srcDir` is `src`, the app root itself, or a folder beside the root that the deploy left out; the `ecopages start` launcher still reads the root's `.env` files and looks for the build output there. A React or ecopages-jsx Page whose `dependencies()` stylesheets the build bundled into one Page stylesheet now gets that one stylesheet at start, with or without the source tree deployed, instead of a link per stylesheet. A list the build never rendered, such as one a Dynamic Page returns for one request, is served one link per stylesheet, with a warning, once it is served, for each run of stylesheets the build would have bundled. A package stylesheet a Component imports no longer shares a record with the same file a Page declares. Routes and Html templates that are symlinks, and the Html and error-page templates, resolve as the build resolved them, and so does a dependency declared by an absolute path in the app root after the build moves. A `createApp({ configFile })` is checked against the paths the build recorded, without reading the source config; a second link to the same config is still accepted, by real path. A start fails with the rebuild notice, instead of falling back to the source, when the server graph lacks its `eco.config.mjs`, on a malformed `routes.json`, instead of scanning the pages directory, and on a format 3 `server-modules.json` without its `templates` map; and it refuses a build whose manifests list a file outside `dist/`, or whose files link out of it, before it touches any listed file. Run `ecopages build` again after upgrading: `processed-assets.json` moves to format 8 and `server-modules.json` to format 3.

    A folder link under the pages directory now contributes routes as if its files were there, under the link's path, in `ecopages build`, `ecopages start` and `ecopages dev`, where a file added to the linked folder, an empty one included, is a route without a restart, and a file deleted from it leaves no stale route, server module or browser graph. A link that loops, one file reached through two links, and a link to a folder or file outside the workspace each fail with an error naming the paths, a folder before it is scanned or watched. A private folder, such as `_partials`, is skipped wherever it links.

- [#1381](https://github.com/ecopages/ecopages/pull/1381) [`98d6240`](https://github.com/ecopages/ecopages/commit/98d62402edacbcd2d06d16f0343d0f5eeda7902a) Thanks [@andeeplus](https://github.com/andeeplus)! - A standalone build now also copies the optional dependencies and required peers of a package that resolves a module by a computed name, such as `require.resolve(name)`, or that loads one through an aliased `require`, such as `const load = require`, `module.require(name)` or `__non_webpack_require__(name)`. Before, only `createRequire` and a computed `import()` or `require()` counted, so the copy in `dist/server/node_modules` could miss the package such code loads.

- [#1387](https://github.com/ecopages/ecopages/pull/1387) [`9b56de7`](https://github.com/ecopages/ecopages/commit/9b56de7cbf4c16aa5d07d3fe8086d750cdd995b6) Thanks [@andeeplus](https://github.com/andeeplus)! - Copy symbolic links into the standalone `dist/server/node_modules/` only when they lead inside their package. A link to a missing file, or back to a folder it sits in, is now left behind instead of failing or never finishing the build. A link out of an installed package is left behind too. A link out of a workspace, `link:` or `file:` package fails the build and names the link, so a file such as the repository's `.env` never reaches `dist/`. In those packages, a link to a dotfile or a dot-folder is left behind, as the dotfile itself is.

    A workspace package whose `main` or `module` names a TypeScript file without a leading `./`, such as `"main": "src/index.ts"`, now points at the compiled `.js` in its copy, so the standalone start finds it.

- [#1386](https://github.com/ecopages/ecopages/pull/1386) [`aef80cf`](https://github.com/ecopages/ecopages/commit/aef80cf6b403c026dbb7f4b4bd271a0cb9211669) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a standalone build that stopped with "The server imports <package> from <file>, which does not resolve there" when app code imports a dependency of `@ecopages/core` that the app does not declare, under an isolated install (pnpm, or Bun's isolated linker). The server build already loads that package from core's install; the standalone copy now finds and copies it from there too.

- [#1365](https://github.com/ecopages/ecopages/pull/1365) [`ab4ca9e`](https://github.com/ecopages/ecopages/commit/ab4ca9e3448742f8f4bc1ed24036be7e705eaaa0) Thanks [@andeeplus](https://github.com/andeeplus)! - A standalone `dist/` now holds what the build resolved in more cases. `build.standalone.include` copies the dependencies of a package the server also imports. An npm alias, such as `"string-width-cjs": "npm:string-width@^4"`, is copied under its alias. A package export map pinned to a `--conditions` of the build keeps the target an earlier condition chose, as the build did. A package that server code names in a literal `import.meta.resolve()` or `require.resolve()` is copied. Source maps of the server modules still point at the right columns.

    On Windows, `ecopages build` fails at once, naming the locked file, when a running `ecopages start` of the previous build holds `dist/` open; stop the server, then build again. A `dist/` that an older core built fails with a request to run `ecopages build` again.

- [#1382](https://github.com/ecopages/ecopages/pull/1382) [`aea7e28`](https://github.com/ecopages/ecopages/commit/aea7e280a68961b7429a4980680e08d1e60b4045) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` now treats stylesheets as the build did when a third-party stylesheet Processor declares extensions such as `.scss`. The build records which files are stylesheets and which are CSS Modules, and a production start, which sets up no Processor, reads that record. Before, a start knew only plain CSS, so it could warn that a Page's `.module.scss` files were never bundled together, though the build never bundles CSS Modules. A build made before this release has no record, so rebuild the app to get the fix.

- [#1344](https://github.com/ecopages/ecopages/pull/1344) [`76cc3f1`](https://github.com/ecopages/ecopages/commit/76cc3f15b7e3afab9f59bb17d24d997be4f1bebf) Thanks [@andeeplus](https://github.com/andeeplus)! - Give HTTP responses in flight during a development restart up to one second to flush, so the request that triggers the restart can receive its 503.

    Return 503 from `app.fetch()` when a development restart begins while the request waits for the app to become ready.

    Return 503 when a development restart interrupts an `ssr: true` script preload, and keep the interruption out of the script failure overlay.

    Keep the config loaded by `ecopages dev` available when `createApp({ appConfig })` rejects a different config, so the app can retry with `createApp()`.

    Allow programmatic hosts to pass their own command-line flags when they call `createApp()`.

- [#1333](https://github.com/ecopages/ecopages/pull/1333) [`03e8335`](https://github.com/ecopages/ecopages/commit/03e83353d3908eb2c03b4daa0f7ec9c23bfab6d5) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages dev` no longer misses an edit saved while its file watcher starts. On macOS, a change to a file the config imports, saved in the first moments after dev read it, kept the old config until the next save; the watcher now reports every file its startup index finds modified since the dev process started.
- Updated dependencies [[`83e3c60`](https://github.com/ecopages/ecopages/commit/83e3c608dd23a2ee995e7c7f6f014004dfbddaa3), [`4a3b84a`](https://github.com/ecopages/ecopages/commit/4a3b84aa5bfcfd0add4e79d4159677b777c531b3), [`e154ed2`](https://github.com/ecopages/ecopages/commit/e154ed2bc543c630c1e477ceb7ffc7942f391bfc), [`80d9e0a`](https://github.com/ecopages/ecopages/commit/80d9e0a347945c1a44cc9a2e88bd2ba062886897), [`b0ebabf`](https://github.com/ecopages/ecopages/commit/b0ebabfc4bfda7431074480c20bebb25e2302d89), [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0), [`777e67c`](https://github.com/ecopages/ecopages/commit/777e67cc8b13efa1541f65649fd7c5105e4ee815), [`59c038d`](https://github.com/ecopages/ecopages/commit/59c038dbc462210f062ed50da96692957a9df344)]:
    - @ecopages/dev-toolbar@0.11.0
    - @ecopages/file-system@0.11.0

## 0.10.3

### Patch Changes

- [#1268](https://github.com/ecopages/ecopages/pull/1268) [`8ca08ea`](https://github.com/ecopages/ecopages/commit/8ca08ea8648fcc067ee818e10d735b1018bb390c) Thanks [@andeeplus](https://github.com/andeeplus)! - Builds no longer warn about module-level directives such as `'use client'` in dependencies. Rolldown drops them in a browser bundle, where they have no meaning.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.10.3
    - @ecopages/file-system@0.10.3

## 0.10.2

### Patch Changes

- [#1265](https://github.com/ecopages/ecopages/pull/1265) [`a4c2a5a`](https://github.com/ecopages/ecopages/commit/a4c2a5a8de2f9e82fdde5b62ade3717abaee2362) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` no longer warns that a `.script` file "ships nowhere". A typo in a declared path already fails the build, and the warning misreported every script declared in an MDX page's `config`. `@ecopages/postcss-processor` now requires `postcss` `^8.5.29`, which `cssnano` 9.9 expects.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.10.2
    - @ecopages/file-system@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.10.1
    - @ecopages/file-system@0.10.1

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

- [#1242](https://github.com/ecopages/ecopages/pull/1242) [`10ee483`](https://github.com/ecopages/ecopages/commit/10ee4831bf55fc3b2c91c805ded41a76b5c9de68) Thanks [@andeeplus](https://github.com/andeeplus)! - A middleware stage can now continue the chain only once. Before, a stage that called `next()` a second time resumed the chain behind a guard that had already answered, so the protected handler could run, and run a second time. A second call now throws before the chain advances and the request fails with a 500. Middleware that calls `next()` once is unaffected.
- Updated dependencies [[`fd57e3d`](https://github.com/ecopages/ecopages/commit/fd57e3dfcc274148005994cc96ea4f6575c915cd)]:
    - @ecopages/dev-toolbar@0.10.0
    - @ecopages/file-system@0.10.0

## 0.9.0

### Minor Changes

- [#1196](https://github.com/ecopages/ecopages/pull/1196) [`57371af`](https://github.com/ecopages/ecopages/commit/57371af9e22874988af90faa066d9bf779586e9d) Thanks [@andeeplus](https://github.com/andeeplus)! - Declare a file's role by its name, and keep server modules, browser scripts and private files out of routing. `<name>.server.<ext>` is a server-only module, `<name>.script.<ext>` is a browser script, and `<name>.api.<ext>` is still an endpoint, where `<ext>` is `.ts`, `.tsx`, `.js` or `.jsx`. The suffix is matched before template extensions, and a file or folder under `src/pages` whose name starts with `_` is private. The router used to skip only `.ecopages-node.` files (a leftover with no producer, now removed), so with React's `.tsx` a `db.server.tsx` routed to `/db.server` and `counter.script.tsx` to `/counter.script`; none of these is a route now, and they can sit next to the pages that use them. The client graph and the browser build read the `.server` boundary from the same module as the router.

    A role segment anywhere else in a file name under `src/pages` fails the build with the file and the expected form: `card.server.kita.tsx` and `nav.script.lit.tsx` are errors, since a Kita or Lit template is already rendered on the server and a browser script is not a template. An Integration that registers an extension ending in a role suffix (`.server.tsx`, `.script.ts`) is rejected at config assembly, as `.api.*` already was.

    Breaking: a file under `src/pages` that ends in `.server.<ts|tsx|js|jsx>` or `.script.<ts|tsx|js|jsx>`, or has a path segment starting with `_`, stops being a route. A file with a role segment in another position (`x.server.kita.tsx`) fails the build instead of routing. An Integration extension ending in a role suffix fails config assembly.

    Migration:

    1. Find files under `src/pages` that stop being routes: `find src/pages \( -name '*.server.*' -o -name '*.script.*' -o -name '_*' \)` (also look for `_`-prefixed folders). If one was an intentional page, rename it so it has no role suffix and no leading `_`, and update links to its URL.
    2. Find files that now fail the build: search `src/pages` for names with `.server.`, `.script.` or `.api.` followed by anything other than `ts`, `tsx`, `js` or `jsx` (for example `card.server.kita.tsx`, `nav.script.lit.tsx`). Rename a server-only module to `<name>.server.ts(x)`, a browser script to `<name>.script.ts(x)`, and a page to a name without the role segment.
    3. If a custom Integration registers an extension ending in `.api.*`, `.server.*` or `.script.*`, rename the extension.
    4. Optional: move modules that only support pages (components, helpers, tests) next to them and prefix them with `_`, or give them a `.server`/`.script` suffix, instead of keeping them outside `src/pages`.
    5. Verify: run `ecopages build` and compare the generated routes (`dist/server/routes.json`) with your expected URLs.

- [#1196](https://github.com/ecopages/ecopages/pull/1196) [`62b92c8`](https://github.com/ecopages/ecopages/commit/62b92c827af1a97c4c9fad2ad990fd2b07128430) Thanks [@andeeplus](https://github.com/andeeplus)! - Fail the build when a route file does not default-export a Page. Core rendered whatever a file under `src/pages` default-exported, so a helper or script left there became a route that rendered garbage or failed with an unrelated error. After a route module loads, its Integration now says whether the default export is a Page it accepts: an `eco.page()` result the build attributed to that route file, an HTML Page or an MDX module. Anything else fails `ecopages dev` and `ecopages build` with an error that names the file and the fixes: prefix the name with `_`, give it a `.server` or `.script` role suffix, or move it out of `src/pages`. In development the next request after a fix loads the corrected module, with no restart.

    A route file declares its Page with a literal `eco.page(...)` call in that file, and one that does not fails with a message naming the rule. The build reads `eco.page`, `eco.layout`, `eco.component` and `eco.html` from the source as a call on the identifier `eco`, and stamps each call's identity with the file that holds it. A Page made by a wrapper in another file (`_create-page.tsx`), re-exported from another file, or made through an alias (`const page = eco.page`) or a renamed import therefore has no identity or another file's, and server options such as `staticProps` and `metadata` stayed in the React browser bundle with no warning. The pages docs and the eco namespace reference state both rules.

    Breaking: a route file that does not default-export a Page, or whose Page was not declared by a literal `eco.page(...)` call in that file, now fails the build instead of rendering.

    Migration:

    1. Find route files that fail: run `ecopages build` (or request each route in `ecopages dev`). Each error names the file, and either says it does not default-export a Page or names the literal-call rule.
    2. For "does not default-export a Page": if the file is a helper, component, script or test, keep it out of routing: rename it with a `_` prefix (`_card.tsx`), or with a `.server` or `.script` suffix (`db.server.ts`, `counter.script.ts`), or move it out of `src/pages`, and fix its imports. If it should be a page, make its default export an `eco.page({ ... })` result (an MDX file needs a default-exported function; an HTML Page is a `.html` file).
    3. For the literal-call error: write the `eco.page({ ... })` call in the route file itself and export its result as the default. A wrapper such as `export const createPage = (options) => eco.page({ ...options })` in another file, `const page = eco.page`, a renamed import, and `export { default } from './other-page'` all fail. Move what the wrapper shared into a plain options object or a helper that returns options (a `layout`, a `metadata` function), and import that into each route file's own `eco.page({ ...shared, render })`. `eco.layout`, `eco.component` and `eco.html` must be called literally too, in the file that declares them.
    4. To find every wrapper or alias up front, search `src` for `= eco.page`, `= eco.layout`, `= eco.component`, `= eco.html`, for `import { eco as`, and for route files with `export { default }` or `export default` of an imported value.
    5. Verify: `ecopages build` completes, and the generated routes (`dist/server/routes.json`) match the pages you expect.

- [#1199](https://github.com/ecopages/ecopages/pull/1199) [`be4c717`](https://github.com/ecopages/ecopages/commit/be4c7175d57740d4d9747d9756805c928af37e33) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the `layoutsDir` and `componentsDir` config options, and find Layouts, Pages and explicit views from what references them instead of from a folder. A Layout is what a Page passes as `eco.page({ layout })`, and a view is a file the server entry imports; the folder names carried no meaning in the docs, yet three places read them.

    - Production server modules: a Layout is bundled with the Page, view or error page that imports it, wherever it lives, and is not a server entry of its own, so a file in `src/layouts` that no Page uses is not built and a Layout passed through a variable or declared in a package works the same.
    - Development HMR: React and Ecopages JSX ask the Route Registry whether a changed file is a Page, and whether a rendered Page referenced it as a Layout. A Layout outside `src/layouts` now takes the layout update path, and a helper inside it does not. A Layout no Page has rendered yet takes the component path until one does.
    - Explicit views: saving a file the server entry imports for `ctx.render()`, `ctx.renderPartial()` or `app.static()` takes the server re-render path in any folder, and a file in `src/views` the server entry does not import no longer does.
    - React no longer guesses which folder holds a config's relative script paths; a config the build did not stamp with an identity binds to its page.
    - The project watcher watches `srcDir`, as it did, and no longer lists the two folders.

    A repository lint rule (`ecopages-roles/no-folder-role-check`) fails on a `pages`, `layouts`, `components` or `views` path segment in package sources outside the router's `pages-dir.ts` and the file role module, so the folder checks cannot return.

    Breaking: a config that sets `layoutsDir` or `componentsDir` fails when it loads, naming the option, and fails type checking. `absolutePaths.layoutsDir`, `absolutePaths.componentsDir`, `config.layoutsDir`, `config.componentsDir` and `getLayoutsDir()` and `getPagesDir()` on the HMR context are gone; the HMR context has `isPageFile(filePath)` and `isLayoutFile(filePath)` instead. `src/layouts` and `src/components` stay as conventions, and any folder works.

    Migration:

    1. Find the options: search your `eco.config.ts` (and any file that builds the config) for `layoutsDir` and `componentsDir`. Search the rest of the project, plugins included, for `absolutePaths.layoutsDir`, `absolutePaths.componentsDir`, `getLayoutsDir` and `getPagesDir`.
    2. Delete both options from the config. A project that used the defaults needs nothing else. A project that set a custom folder keeps its files where they are: nothing reads the folder name any more, so no file has to move.
    3. Replace each plugin use: for "is this file a Page", ask `isPageFile(filePath)` on the HMR context; for "is this a Layout", ask `isLayoutFile(filePath)`. For a path inside your own source tree, join `absolutePaths.srcDir` with the folder you mean.
    4. Verify: run `ecopages build` and `ecopages dev`. The config loads without the removed-option error, every Page renders with its Layouts, and editing a Layout in `ecopages dev` refreshes the open page without a restart.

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

- [#1214](https://github.com/ecopages/ecopages/pull/1214) [`fb32d97`](https://github.com/ecopages/ecopages/commit/fb32d97ff2be69bee94fa06ada9e42d8b5e6f553) Thanks [@andeeplus](https://github.com/andeeplus)! - Start `ecopages` commands faster. The CLI reads what it needs to plan the launch from a new `@ecopages/core/cli` entry instead of the `build` and `config` entries, so it no longer loads the bundler before it starts the app.

- [#1222](https://github.com/ecopages/ecopages/pull/1222) [`71c7dc6`](https://github.com/ecopages/ecopages/commit/71c7dc6939f3c2e21d90f9e63727a4802f115026) Thanks [@andeeplus](https://github.com/andeeplus)! - The build now checks the declarations it reads from source.

    - `ecopages build` warns about each `.script` file under `src` that no literal `dependencies.scripts` entry, HTML `<script src>` or attached script's import reaches, which is usually a typo in the declaration's path. A `src` computed at runtime, or a declaration in an MDX file, is not read, so its script is reported too.
    - A view passed to `app.static()`, an error-page helper or `ctx.render()` must now declare its Page with a literal `eco.page(...)` call in its own file, as a route file must. A view made by a wrapper function, an alias or a re-export previously rendered and now fails with the literal-call error. Call `eco.page(...)` directly in the view's file.
    - A role segment anywhere but directly before a script extension, such as `src/components/card.server.kita.tsx`, now fails every build that compiles the file, and `ecopages dev` reports it and builds again after you rename it. Previously only files under `src/pages` were checked. Rename the file to `<name>.<api|server|script>.<ts|tsx|js|jsx>`, or drop the role segment.
    - Layouts are no longer built as separate server entries and no longer appear in `server-modules.json`; they are bundled once with the module that imports them, so a layout passed through a variable or from an MDX page is covered too.
    - An MDX page's `config.layout` accepts the same forms as `eco.page({ layout })`, and the page module no longer carries a `layout` value of its own.

- [#1213](https://github.com/ecopages/ecopages/pull/1213) [`a73a4a7`](https://github.com/ecopages/ecopages/commit/a73a4a7d53ee83fa35229bf83cb976ee4227ab69) Thanks [@andeeplus](https://github.com/andeeplus)! - Make `ecopages build` and browser bundling faster. The build resolves each module's real path once instead of on every comparison, and starts Integration static exports, such as the Lit render worker, while the browser graph prebuild runs. The built pages are unchanged.

    `ecopages build` now finds `ssr: true` scripts in the first server build, from the literal `src` beside `ssr: true` in a Component's `dependencies.scripts`, instead of importing the built modules and building again. A `src` that is not a string literal fails the build with a message that says so.

- [#1218](https://github.com/ecopages/ecopages/pull/1218) [`3eae52c`](https://github.com/ecopages/ecopages/commit/3eae52ce2220641d3fc1766c0e7ea6ba46aee483) Thanks [@andeeplus](https://github.com/andeeplus)! - Use Rolldown 1.3. Dev vendor files a browser has already loaded stay unchanged when a later package needs another Rolldown runtime helper.

- [#1220](https://github.com/ecopages/ecopages/pull/1220) [`85641c0`](https://github.com/ecopages/ecopages/commit/85641c049ff104026fff6bbbe3b7148b1802f88b) Thanks [@andeeplus](https://github.com/andeeplus)! - Node built-ins written without the `node:` prefix (`fs`, `fs/promises`) are now removed from React browser modules like `node:fs`. A React module whose browser code still uses a removed server-only import fails the build naming the module, the binding and the `.server` fix, and the browser guard reports the import chain from the app module to the Node built-in it rejects. The foreign JSX scan reads imports from the parsed module, so specifiers inside comments and strings are no longer followed.

- [#1226](https://github.com/ecopages/ecopages/pull/1226) [`38f33f8`](https://github.com/ecopages/ecopages/commit/38f33f8bfa1aef3a80a3dec765eb47e53dd90e9e) Thanks [@andeeplus](https://github.com/andeeplus)! - Serve pages with less work per request. Route, API and WebSocket patterns are parsed and ordered once when they are registered instead of on every request, and a rendered page is rewritten as a string instead of being wrapped in a `Response` and read back several times.

- [#1230](https://github.com/ecopages/ecopages/pull/1230) [`a5dbfb8`](https://github.com/ecopages/ecopages/commit/a5dbfb8f66cfc69421284d78999e36db74a4c82e) Thanks [@andeeplus](https://github.com/andeeplus)! - Serve a moved production build without its source tree the same as the build rendered it. `ecopages build` now records each Page's shell Dependencies (Html template, Layouts and Page) in `dist/server/processed-assets.json`, and `ecopages start` reads them instead of collecting them again, so a Page stylesheet bundle no longer falls apart or fails when `src/` is gone. The build also records the `ecopages:` virtual modules a component imports, so their module scripts no longer go missing without the sources. The asset ledger moves to version 5: run `ecopages build` again before `ecopages start`.

- [#1195](https://github.com/ecopages/ecopages/pull/1195) [`3add6c6`](https://github.com/ecopages/ecopages/commit/3add6c62678d8234ee1ca00542e93ce7630a236c) Thanks [@andeeplus](https://github.com/andeeplus)! - Strip a package stylesheet import from a module with no `eco.*()` declaration when a comment sits right before `import`, as in `/* theme */import 'some-lib/theme'`. The check that decides whether to parse a module no longer misses that form.

- [#1223](https://github.com/ecopages/ecopages/pull/1223) [`d4cf50d`](https://github.com/ecopages/ecopages/commit/d4cf50dd72245369834793313aefea9ae1b3a9b4) Thanks [@andeeplus](https://github.com/andeeplus)! - Give each installed package of the production browser build a chunk of its own, `vendor-<package>-[hash].js`, whose name and bytes depend only on that package. React, React DOM, Lit, the router and app dependencies stay cached across deploys when app code changes, and a page loads only the vendor chunks of the packages it imports. Development already serves every bare import from the vendor graph.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.9.0
    - @ecopages/file-system@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [[`9731ebb`](https://github.com/ecopages/ecopages/commit/9731ebbd393cf11750e468f059ad06b5cfedf1a3), [`a012ff0`](https://github.com/ecopages/ecopages/commit/a012ff021402c5954e854c3c63551ab28c86d502)]:
    - @ecopages/dev-toolbar@0.8.0
    - @ecopages/file-system@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.7.1
    - @ecopages/file-system@0.7.1

## 0.7.0

### Minor Changes

- [#1133](https://github.com/ecopages/ecopages/pull/1133) [`014087b`](https://github.com/ecopages/ecopages/commit/014087bb4149841fbdde98d0e0751aef2680040b) Thanks [@andeeplus](https://github.com/andeeplus)! - `*.module.<ext>` is a CSS Module only when the stylesheet capability that declares `<ext>` sets `cssModules`, the same rule the generated declarations already followed. With `{ extensions: ['*.css'], cssModules: true }` and `{ extensions: ['*.scss'] }`, `card.module.scss` is a plain stylesheet typed as a `string`; before, it was classified as a CSS Module and the build failed with "returned no exports". `.module.css` stays a CSS Module.

    `ecopages build` now fails when an app module binds a CSS Module that no Eco declaration reaches, such as a module loaded only through `import()` or `export *`: its CSS never reached a Page and nothing said so. The error names both files; `ecopages dev` warns once instead. Import the module, or the CSS Module, from an `eco.page()`, `eco.layout()`, `eco.html()` or `eco.component()` module.

- [#1124](https://github.com/ecopages/ecopages/pull/1124) [`57c8af2`](https://github.com/ecopages/ecopages/commit/57c8af26ec775fa886c8bc3553a7741ce27d4d98) Thanks [@andeeplus](https://github.com/andeeplus)! - Import the classes of a CSS Module by name: `import { primary } from './button.module.css'`. Each class whose name is a valid JavaScript identifier is a named export, the same in server builds, browser bundles and development; other names, such as `is-active`, stay on the default export, and no name is renamed. `ecopages types` now writes one declaration per CSS Module into `node_modules/@types/ecopages-css-modules`, with the default map and the named exports keyed by the class names, and development rewrites a declaration when its CSS Module changes. TypeScript finds the declarations through `rootDirs` (and an extra `paths` candidate for an alias such as `@/*`) that list that folder. The official templates include them; for an existing app add `"rootDirs": ["./src", "./node_modules/@types/ecopages-css-modules"]` to `tsconfig.json`. `ecopages types` and the dev server warn, printing the lines, when an app with CSS Modules lacks them. Then an unknown class fails type checking.

- [#1117](https://github.com/ecopages/ecopages/pull/1117) [`423a59b`](https://github.com/ecopages/ecopages/commit/423a59bbb66dc8c5aba5f33acdc62430d88df189) Thanks [@andeeplus](https://github.com/andeeplus)! - Support CSS Modules through the stylesheet Processor. `import styles from './card.module.css'` now gives the component the map of its class names, the same in server builds, browser bundles and development, and the scoped CSS reaches the Page as a stylesheet of the declaration that imports it. A stylesheet Processor opts in with `cssModules: true` on its `stylesheet` capability and returns `exports` from `transformStylesheet`. Without one, importing a CSS Module fails the build and names the importing file and `@ecopages/lightningcss-processor`. Core types the default export in its ambient declarations; CSS Modules from packages are not supported. In development, an edit that keeps the class map only refreshes the stylesheet, and an edit that changes it also updates the modules that import it.

- [#1148](https://github.com/ecopages/ecopages/pull/1148) [`5afc28d`](https://github.com/ecopages/ecopages/commit/5afc28df3bb7f45f15950e53daf0f969229b0ab4) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep `ecopages dev` usable while a script is broken, as it already is for a stylesheet. A Page request renders instead of answering 500 when a content, file, node-module or grouped script fails to bundle, and serves that script's last good bundle, or renders without it when it never built since the dev server started. The dev transform server keeps answering with the last compiled module of any browser module that fails to compile, so the page keeps its behaviour. An `ssr: true` script that fails to evaluate on the server leaves its element without server rendering. Each failure shows in the browser overlay with the script's path, also on a page that loads later, and the next good save clears it. `ecopages build` and static generation still fail on a broken script, and now also fail when an `ssr: true` script fails to evaluate on the server, which used to log a warning and ship the element without server rendering; this can fail a build that passed before. `ecopages start` only logs the warning, as before. A Page module that fails to build on the server still answers 500.

- [#1066](https://github.com/ecopages/ecopages/pull/1066) [`43c3a42`](https://github.com/ecopages/ecopages/commit/43c3a42dad0f1d6899f4e87fc54f3cd6694a6cc7) Thanks [@andeeplus](https://github.com/andeeplus)! - Resolve each bare import in `ecopages dev` from the module that imports it, as Node and the production build do. A dependency that only an integration package declares, such as `@lit-labs/ssr-client` for `@ecopages/lit`, now resolves under pnpm's strict layout, so Lit pages hydrate in development with a fresh cache. Two installed versions of one package get two vendor URLs; importers that resolve a package to the same file still share one URL. A package install during the session now moves each importer to the file it reaches. When one package resolves to more than one installed copy, such as a second React from a pnpm peer variant, `ecopages dev` logs a warning naming each copy and the directories that import it.

    **Breaking:** `DevTransformBundleContributor.getVendorEntries()` returns `{ resolveFrom, specifiers }` (`DevTransformVendorEntries`) instead of a list of specifiers. `resolveFrom` is a directory inside the contributing package, such as `import.meta.dirname` of the contributor's module, and the specifiers resolve from it. To migrate, return `{ resolveFrom: import.meta.dirname, specifiers: [...] }`.

- [#1086](https://github.com/ecopages/ecopages/pull/1086) [`f3fdb55`](https://github.com/ecopages/ecopages/commit/f3fdb55f7b061b3624aa66778e7b2d2042faab65) Thanks [@andeeplus](https://github.com/andeeplus)! - The app runtime now fixes when activation resolves Integration global scripts: `AppRuntime.globalScriptResolution` is `'browser-build'` for a production export (`ecopages build`, or `ecopages preview` without `--serve-only`) and the Lit static-render worker, and `'activation'` otherwise. No activation call chooses it any more, so whichever caller activates first, a production build bundles no global script on its own into `dist/client`. A process that builds without those commands, such as a test, passes `globalScriptResolution: 'browser-build'` to `loadEcoPagesConfig()` or `finalizeEcoPagesConfig()`; static generation, `emitProductionServerModules()` and the public `resolveIntegrationDependencies()` from `@ecopages/core/build` now throw on any other runtime. After `resolveIntegrationDependencies()` has run, a later activation on the same runtime, such as `app.fetch()` after a build, resolves global scripts at activation again.

    Each `IntegrationPlugin.setup()` now empties the resolved global-script list in place, so a second build in the same process does not see the previous one's assets. `resolvedIntegrationDependencies` is `protected readonly`: a subclass that reassigned it updates the array in place or calls `refreshResolvedIntegrationDependencies()` instead.

- [#1073](https://github.com/ecopages/ecopages/pull/1073) [`58f59ab`](https://github.com/ecopages/ecopages/commit/58f59ab2b4caa8388439aba2a433ca7a80f50d10) Thanks [@andeeplus](https://github.com/andeeplus)! - `IntegrationPlugin.setup()` no longer resolves an Integration's global scripts (`integrationDependencies`). Core's activation resolves them right after a successful `setup()` in dev and `ecopages start`. `ecopages build` and the Lit static-render worker resolve them once their browser build is known, through the new `resolveIntegrationDependencies()` export of `@ecopages/core/build`. A third-party Integration must not read `getResolvedIntegrationDependencies()` inside `setup()`; the list fills after it.

    The resolved list is now one array for the Integration's lifetime, updated in place, so a renderer that holds it sees new entries after a teardown and a later setup. `AppRuntime.integrationDependenciesDeferred` is removed.

- [#1096](https://github.com/ecopages/ecopages/pull/1096) [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a) Thanks [@andeeplus](https://github.com/andeeplus)! - Lit now server-renders a custom element whose `ssr: true` script is not lazy, as the docs describe: `{ src: './counter.script.ts', ssr: true }` preloads the script on the server before render, so the element ships with its declarative shadow root on a Lit Page and inside any other Integration. Before, only lazy `ssr: true` scripts were preloaded and the element reached the HTML empty.

    Breaking: `CustomElementScriptPreloader` from `@ecopages/core/integration` no longer takes `requireLazyScriptEntry`, and `collectCustomElementSsrPreloadScripts` drops that parameter, so `collectForIntegration` is now its third argument. Remove the option; every `ssr: true` entry is preloaded, eager or lazy.

- [#1123](https://github.com/ecopages/ecopages/pull/1123) [`efa15e8`](https://github.com/ecopages/ecopages/commit/efa15e8f5aab9479c7aa86dd3118b4b6ee43eb8b) Thanks [@andeeplus](https://github.com/andeeplus)! - Server-render Lit elements in markup another Integration produced. A Lit element whose `ssr: true` script a Kita Component declares now gets its declarative shadow root on a Kita Page and inside a Foreign Subtree spliced into a Lit Page, and Lit's hydration support loads before the element script. Pages with no `ssr: true` script assigned to Lit render as before. Integrations can opt in with the new `renderCustomElements` renderer hook.

- [#1068](https://github.com/ecopages/ecopages/pull/1068) [`f74dd62`](https://github.com/ecopages/ecopages/commit/f74dd62fb0a714ddf398b9683e4113b6466e3e9d) Thanks [@andeeplus](https://github.com/andeeplus)! - A production build now writes only files that a Page loads to `dist/client/assets`. These files, which no Page referenced, are no longer written:

    - a browser bundle, with its own copy of Lit, for each Lit `ssr: true` script. Lit now preloads those scripts with the server module loader during static export too, as it already did when serving.
    - a standalone bundle of each Integration's global scripts, such as Lit hydration support, which `setup()` built before the app-wide browser build existed.
    - the bundle file of an inline script, such as the global injector bootstrap, whose code the Page already embeds.
    - one extra entry per Integration for a script several Integrations declare.
    - the PostCSS processor's copy of every stylesheet in `src`. The stylesheet pipeline still writes each stylesheet a Page links.

    `createCustomElementSsrPipelineImporter` is removed from `@ecopages/core/integration`. Use `createCustomElementServerModuleImporter` instead.

- [#1061](https://github.com/ecopages/ecopages/pull/1061) [`2608e0a`](https://github.com/ecopages/ecopages/commit/2608e0ad83cb684711579703983306da779cf6cb) Thanks [@andeeplus](https://github.com/andeeplus)! - Each `EcoBuildPlugin` handler now runs as its own Rolldown plugin with a native filter, so Rolldown does the matching, the first-wins resolve and load, the transform source-map chaining and the plugin names in errors.

    Breaking changes to the build plugin contract:

    - Namespaces are removed: `onResolve` and `onLoad` take no `namespace` option, their callbacks get no `namespace` argument, and an `onResolve` result has no `namespace` field. Return a path starting with `\0` for a virtual module, or use `build.module(specifier, callback)`, which now resolves to `\0<specifier>`.
    - The `kind` argument of `onResolve` and the `EcoBuildImportKind` type are removed.
    - `parseCollectionSpecifier()` no longer accepts the namespace-split `content/<collection>` form; pass the full `ecopages:content/<collection>` specifier.
    - The `object` loader and the `exports` field of an `onLoad` result are removed. Return `{ contents: \`export default ${JSON.stringify(value)};\`, loader: 'js' }` instead.
    - `BuildSuccess.loadedInputs` and `loadedInputsByModule` are removed. A file a plugin read joins `dependencyGraph.entrypoints` when the plugin declares it with the new `build.addWatchFile(path)`, called inside an `onLoad` or `transform` callback.

    `onResolve`, `onLoad` and `transform` accept an optional native `exclude` pattern, and `build.resolve(specifier, importer)` resolves a specifier the way the build does from inside an `onLoad` or `transform` callback. A `transform` filter is tested against the module id with its query and hash stripped, so `/\.ts$/` matches `page.ts?v=1`, and a module id with `:` in its query is now transformed. The React client-graph boundary registers one handler per build, skips `node_modules` natively, parses each module once, declares the files it inlines so editing one rebuilds the module in development, and prunes a shared module the same way whichever importer loads first.

- [#1137](https://github.com/ecopages/ecopages/pull/1137) [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require Node.js `^24.22.0 || >=26.0.0`, declared in `engines.node`. Node 24 releases before 24.22 and Node 25 are no longer supported, because older Node 24 releases report file deletions unreliably in the Linux recursive watcher. Upgrade Node.js before updating.

- [#1037](https://github.com/ecopages/ecopages/pull/1037) [`719419c`](https://github.com/ecopages/ecopages/commit/719419c1229af6ace2f8d747c25fa5be57d5c9c9) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` writes its emitted browser assets to one file, `dist/server/processed-assets.json`: each processed stylesheet and script file, and each script the app-wide browser build bundled, recorded once by dependency key with paths relative to the app root, plus the HTML module-script URLs. `dist/server/browser-client-manifest.json` is gone, and a script many routes share is recorded once instead of once per route. Any request whose scripts the build recorded links them, including params the build did not plan. Run `ecopages build` again before `ecopages start` with a build from an earlier version.

    React MDX scripts marked `lazy` and `ssr: true` are now bundled in the app-wide build, so they share chunks with the other component scripts.

    Breaking for Integration authors: a `collectPageBrowserGraphContribution` hook must not process component dependencies, because the production prebuild calls it before the app-wide build exists. Return the components in `components` and any other scripts in `bundledScripts`; core processes both when it resolves the Page Browser Graph and plans their scripts for the app-wide build. `prebuildProductionPageBrowserGraphsFromManifest` is renamed `restoreProductionPageBrowserGraphs`.

- [#1090](https://github.com/ecopages/ecopages/pull/1090) [`e0e8cb6`](https://github.com/ecopages/ecopages/commit/e0e8cb646a282055bad038c2fed98ede3f0d478c) Thanks [@andeeplus](https://github.com/andeeplus)! - Core names the stylesheet extensions once, and an app allows one stylesheet Processor. A file is a stylesheet when it is `.css` or has an extension the registered stylesheet Processor declares in its `stylesheet` capability, and `.module.<ext>` for those extensions is a CSS Module. Discovery, the stylesheet module plugin, the dev transform server and the stylesheet pipeline all follow that rule, so `import './card.scss'` is now discovered and kept out of every build, and `import styles from './card.scss'` compiled, when a Processor declares `*.scss`, and both are left alone when none does. Core no longer treats `.scss`, `.sass` and `.less` as stylesheets by themselves.

    Breaking: config finalization now fails when two Processors declare a `stylesheet` capability, naming both, and `transformStylesheet` no longer runs through a chain of Processors in registration order. Register one stylesheet Processor and combine any further steps inside it.

    A stylesheet `url()` may now copy `.apng`, `.jxl`, `.tif`, `.mov` and `.m4a` files, and `url(var(--x))` is skipped without a warning that shows a garbled path.

- [#1130](https://github.com/ecopages/ecopages/pull/1130) [`0a0e9cd`](https://github.com/ecopages/ecopages/commit/0a0e9cdeff94077bf63d20678db3dd54c195b221) Thanks [@andeeplus](https://github.com/andeeplus)! - Support CSS Modules from packages. `import styles from 'ui-kit/button.module.css'` gives the importer the class map and delivers the scoped CSS to the Page, in server builds, browser bundles and development, when the stylesheet Processor declares `cssModules`. The file is scoped by that Processor and by nothing else, and the files its `url()` references name are copied as for any package stylesheet. Without such a Processor the build still fails and names the importing file, the specifier and `@ecopages/lightningcss-processor`. A package module that imports its own CSS Module is followed from the static imports of a declaration, and the build fails, naming both files, when no declaration reaches it. Core exports `toPackageScopeFile` from `@ecopages/core/processor`, the one rule that names the file a package stylesheet is scoped by: the package name and the path inside it, so a Processor's class names do not depend on the folder or the package-manager layout.

- [#1062](https://github.com/ecopages/ecopages/pull/1062) [`3573a51`](https://github.com/ecopages/ecopages/commit/3573a51150f36202228b6982bc0506f2b0168858) Thanks [@andeeplus](https://github.com/andeeplus)! - Link package stylesheets on the Page. A side-effect import such as `import 'react-day-picker/style.css'`, in a declaration or in a plain component it imports, no longer fails the build: it is discovered like local CSS, attached to the nearest declaration, linked once in development and production, and recorded in the asset ledger so `ecopages start` serves it. A specifier ending in `.css` resolves through the package's `exports` with the `style` condition first; any other specifier, such as `import 'swiper/css'`, counts only when the package resolves it to a `.css` file.

    Fonts and images the stylesheet references with a relative `url()` are emitted under content hashes and the references rewritten. CSS Processors such as PostCSS and Tailwind do not run on package stylesheets. Relative and package `@import`s are inlined, wrapped in `@layer`, `@supports` and `@media` blocks for their conditions. The build fails when a relative `url()` or `@import` names a missing file or a file outside the package. CSS Modules still fail the build.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`631d8de`](https://github.com/ecopages/ecopages/commit/631d8de32a3f46ea4d36a87c1015295895c53baf) Thanks [@andeeplus](https://github.com/andeeplus)! - `eco.page` with explicit `Props` and `Element` type arguments no longer silently drops `requires` narrowing. A call that writes two type arguments together with `requires` is now a type error; write the key union as the third type argument (`eco.page<Props, Element, 'session'>`) or omit the type arguments.

- [#1042](https://github.com/ecopages/ecopages/pull/1042) [`b8d7d41`](https://github.com/ecopages/ecopages/commit/b8d7d418befab0cba03dffc34cb4f2b815bc0803) Thanks [@andeeplus](https://github.com/andeeplus)! - Deliver the CSS of plain function components. Discovery now follows a declaration's static imports through plain local modules, stopping at Eco modules, packages and `.server` modules, and hands their side-effect CSS to the nearest `eco.page()`, `eco.layout()`, `eco.html()` or `eco.component()` that imports them. The stylesheet is linked once, after the CSS of every declaration importing it, so CSS under a persisted layout stays with it across navigation. Eco Components a plain module imports become Components of that declaration, and editing a plain module's imports in development refreshes the Page's stylesheets.

    The build removes those imports from every plain module, so development, production, server and browser builds treat them alike: no more dropped stylesheets on the server, CSS shipped as an unused string with the PostCSS Processor, or a production browser build failing without one.

    Breaking: these CSS imports now fail the build in development and in `ecopages build`, naming the file and the import:

    - a side-effect CSS import in a plain module inside the app that no declaration reaches (for example one imported only through `export *`, a namespace import, or a client script);
    - a CSS Module, in a module an Integration owns or discovery reaches.

    Rendering a plain component owned by another Integration that compiles JSX differently (a plain React component in a Kita Page) also fails the build, naming the component and both Integrations; wrap it in `eco.component()` to render it as a Foreign Child.

    `EcoBuildPluginBuilder` gains `onEnd(callback)`, which runs once every module of a build is transformed; a custom builder implementation must provide it.

- [#1047](https://github.com/ecopages/ecopages/pull/1047) [`f6deeef`](https://github.com/ecopages/ecopages/commit/f6deeef6871846009748ad85e5ed95fc0f71890a) Thanks [@andeeplus](https://github.com/andeeplus)! - Accept plain layout functions. `eco.page({ layout })` takes an `eco.layout()` result or a plain function typed with `LayoutProps`; its CSS and component imports are discovered, so `eco.layout()` is only needed for browser `scripts`, `modules`, stylesheet attributes or an `integration` override. `@ecopages/react-router` persists layouts by function reference: a layout module has one URL in development and production, so pages that import a layout share one function and React keeps its state. React HMR refreshes a layout through the pages that import it instead of matching component identity.

    Breaking:

    - `layout` accepts only layout-shaped components. A component whose props lack `children`, such as an `eco.component()` that takes other props, is a type error; use `eco.layout()` or a function typed with `LayoutProps`. `EcoPageLayoutEntry` is now the normalized entry stored on page config, and `EcoPageLayoutEntrySpec` is the `{ component, props }` entry written in `eco.page()`. `eco.layout<E, P>()` takes the layout's props as an optional second type argument; extra props must be optional to be passed as `layout`.
    - A layout that renders without its `children` fails `ecopages build` with `Layout <name> (<file>) did not render its children`, in every Integration. A development request logs it as a warning; a production request returns the layout's HTML unchanged.
    - `@ecopages/react-router` no longer exports `clearLayoutCache`. With `persistLayouts: false`, layouts now remount on every page change.
    - Every Lit component, not only layouts: children passed to a component whose template has no children slot marker are now dropped instead of appended after its markup. Only a document shell (a template with `</html>`) without a marker still gets them before `</body>`.

- [#1044](https://github.com/ecopages/ecopages/pull/1044) [`98115a8`](https://github.com/ecopages/ecopages/commit/98115a8c7cabd1c494f27c712a9a11de23a9cd7e) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `EcoBuildPlugin.bundleGroupKey`. Browser entries now share a build whenever `define`, `minify`, `treeshaking` and plugin exclusions match, whatever plugins they declare, so the key no longer changes anything; delete it from your plugins. Each plugin of a shared build applies to every module its filters match, so a module compiles the same way whichever entry imports it.

    In a production build shared with other Integrations, React compiles a file another JSX Integration owns with React's JSX runtime only when React's islands or Pages import it. A file only another Integration's browser entries import keeps its own runtime, and a file both import fails the build with the file and both Integrations named.

- [#1067](https://github.com/ecopages/ecopages/pull/1067) [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd) Thanks [@andeeplus](https://github.com/andeeplus)! - A build copied or moved to another folder now starts and serves every page. Server modules and `processed-assets.json` hold no path of the machine that built them: component identity files, discovered stylesheets, imported views and content entries are written relative to the app root, and a package stylesheet by its package name, version and subpath, such as `some-lib@1.2.0/css/style.css`, resolved at load from the folder of the module that imports it, so another store layout or a linked workspace package's own dependency keeps working too. Node-module scripts are keyed by package path the same way. React page, island and lazy entries key their generated text with the files they import written relative to the app root, and no build plugin `cacheKey` holds an absolute path.

    `processed-assets.json` moves to version 4; run `ecopages build` again before `ecopages start`. For Integration and plugin authors: `identity.file` is root-relative; a package stylesheet's `fromPackage` is its package path (`some-lib@1.2.0/css/style.css`) instead of `true`; `collectComponentConfigFilePaths` now requires its options, with `rootDir`; `createViewReference` keeps a relative path and resolves it against the app root at render instead of the working directory; `@ecopages/core/build` exports `toRootRelativePath`; and a plugin `cacheKey` must not contain an absolute path.

    Under Node, `ecopages start` of a workspace app whose PostCSS processor is linked from source no longer fails to load `postcss-import`.

- [#1120](https://github.com/ecopages/ecopages/pull/1120) [`3e17c88`](https://github.com/ecopages/ecopages/commit/3e17c88cea628005d1db0e69f5d3545db983962e) Thanks [@andeeplus](https://github.com/andeeplus)! - An Integration's `ssrScriptPreload` is now the only statement of whether its renderer preloads `ssr: true` scripts. A renderer gets its `CustomElementScriptPreloader` from `createSsrScriptPreloader()` in its hook factory options, which throws when the Integration declares no `ssrScriptPreload`, and `getRenderer()` throws when an Integration declares one but its renderer builds no preloader. Before, the two could disagree and the scripts were silently left unevaluated.

    Core also assigns the `ssr: true` scripts once per Page render, over the whole tree, instead of once per renderer hook. A script declared on both a Kita Component and an Ecopages JSX Component is now evaluated once, by Ecopages JSX, whichever Integration owns the Page. A Page owned by an Integration without a preloader, such as Kita, now also has the scripts it hands to Lit evaluated before it renders.

    A Page lists the global scripts of every Integration it uses from each plugin's `getResolvedIntegrationDependencies()`; the owner's no longer come from the render session.

    Breaking:

    - `CustomElementScriptPreloaderOptions` loses `enabled`, and a renderer no longer constructs a preloader. Call `createSsrScriptPreloader({ integrationName, cacheScope, importServerModule, logLabel })` from the hook factory options and declare `ssrScriptPreload` on the plugin.
    - `collectCustomElementSsrPreloadScripts` is replaced by `assignSsrPreloadScripts`, which returns every Integration's scripts as a `SsrScriptAssignment` map. `CustomElementScriptPreloader` gains `preloadAssigned()` and `preloadScripts()`.
    - `IntegrationRenderer.resolveRouteDependencies` returns `resolvedDependencies` only; `integrationDependencies` is gone, and `createRenderSession()` takes no argument.
    - A renderer outside a configured app, such as a test that builds a Lit or Ecopages JSX renderer by hand, needs the plugin in `appConfig.integrations`.

- [#1063](https://github.com/ecopages/ecopages/pull/1063) [`a13ca81`](https://github.com/ecopages/ecopages/commit/a13ca81cfa488ab9fe65830ccc2329cbb6a0c8a9) Thanks [@andeeplus](https://github.com/andeeplus)! - React, React DOM, the React router and `@ecopages/react/layout-compose` now load as ordinary packages of the browser graph. Production bundles them into the app-wide build, so they are content-hashed chunks served `immutable` instead of fixed `/assets/vendors/` URLs revalidated on every load, and a page loads one copy of React whether it hydrates a Page, islands or both. `ecopages dev` serves each from its one vendor URL, and imports of a CommonJS vendor such as React get the interop the production build applies: named imports read `module.exports`, `default` is `module.exports.default` when the module sets `__esModule` and `module.exports` otherwise, and `import()` resolves to the same namespace. Browser builds now define `process.env.NODE_ENV` from the current Node environment.

    Breaking changes:

    - `ReactRouterAdapter.bundle` is replaced by `importPath`, the package of the router's browser entry: `{ name, importPath: '@my/router/browser', components, getRouterProps }`. `ecoRouter()` already returns the new shape.
    - `IntegrationPluginConfig.browserRuntimeManifest`, `AppBuildManifest.browserRuntimeManifest`, the browser runtime manifest and plugin exports of `@ecopages/core/build` (`createBrowserRuntimeManifest`, `createBrowserRuntimePlugin`, `getBrowserRuntimeSpecifierMap` and related types), and `buildBrowserRuntimeAssetUrl`, `createBrowserRuntimeScriptAsset` and `createBrowserRuntimeModuleAsset` from `@ecopages/core/integration` are removed. A browser package an Integration's generated scripts import needs no declaration; import it by name.
    - The `runtime` asset package role and `DevTransformBundleContributor.getRuntimeSpecifierMap` are removed. A contributor can declare the packages its generated modules import with `getVendorEntries`.
    - `IHmrManager` gains a required `rewriteModuleImports(code, importerPath)`, which rewrites the imports of an unbundled module script the way the dev transform rewrites a module. A custom HMR manager must implement it.
    - `@ecopages/react/runtime/use-sync-external-store-with-selector` is removed; `use-sync-external-store/shim/with-selector` resolves as a normal package.

- [#1060](https://github.com/ecopages/ecopages/pull/1060) [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa) Thanks [@andeeplus](https://github.com/andeeplus)! - Pages declare their data only through the `staticPaths`, `staticProps` and `metadata` options of `eco.page({ ... })`. Core no longer reads the module-level `getStaticPaths`, `getStaticProps` and `getMetadata` exports, and `eco.staticPaths()`, `eco.staticProps()` and `eco.metadata()` are removed. A page module that still exports one of them fails in `ecopages dev` and `ecopages build` with an error that names the file and points to the `migrate-to-eco-page` codemod, which now also migrates `export function` declarations, export lists, the removed wrappers and pages that already call `eco.page()`. MDX pages keep their `getMetadata` export, since they cannot call `eco.page()`. The React client-graph boundary no longer special-cases the legacy exports.

- [#1045](https://github.com/ecopages/ecopages/pull/1045) [`bbb8bdd`](https://github.com/ecopages/ecopages/commit/bbb8bdd3a740df1fe4fd3af6331ecf482f6f5ab6) Thanks [@andeeplus](https://github.com/andeeplus)! - `eco.config.ts` accepts a `headers` option: a list of `{ source, headers }` rules that add response headers to every response Ecopages serves under `dev`, `start` and `preview`, including rendered pages and files from `public/` and `dist/client`. This makes cross-origin isolation (`Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`, needed for `SharedArrayBuffer` and threaded WebAssembly) and scoped CORS configurable. A configured header replaces a same-named framework header, and an invalid `source` fails when the config loads.

- [#1110](https://github.com/ecopages/ecopages/pull/1110) [`a8cb035`](https://github.com/ecopages/ecopages/commit/a8cb0355a62aa5d7e46bcaaef4d33055355ef1d6) Thanks [@andeeplus](https://github.com/andeeplus)! - A React router navigation into a Page with a Lit Component now hydrates the element's server-rendered shadow root. Before, the navigation did not load Lit's hydration support before the Page module, which imports `lit-element`, so the element rendered itself on the client and Chrome logged "Found declarative shadowrootmode attribute on a template". The router now loads the next document's global scripts, Lit's hydration support among them, before it imports the Page module, and the React boundary of a Foreign Subtree inserts its server HTML with `setHTMLUnsafe()`, which keeps declarative shadow roots.

    An Integration's global scripts are now tagged with `data-eco-global-script` in the page head, and `@ecopages/core/client` exports `loadNavigationGlobalScripts()` for a router that needs them in place before it imports a Page.

- [#1039](https://github.com/ecopages/ecopages/pull/1039) [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` from a complete build no longer plans routes at boot: it restores the asset ledger, seals it, and serves every Page, explicit view (`ctx.render`) and error page from what `ecopages build` recorded. Boot runs no route data hook and does not grow with the number of routes. A request compiles and writes nothing; a dependency the build did not record fails with "Run `ecopages build` again". A start from the source tree restores no ledger, so it never serves outputs older than its sources.

    To make that complete, `ecopages build` now records every dependency it processes, content scripts and stylesheets included, plans the views the server entry imports, bundles a hydrated React Page without the router in the app-wide build, and processes each planned route's dependencies before it writes the ledger. Static export renders each Page with the preparation its plan made, so data hooks still run once per Page, and a route instance that fails to plan fails the build unless the build keeps going past page failures (a route template or an imported view, planned without request props, logs a warning instead). Under a sealed start, a `cache: 'dynamic'` Page whose dependencies appear only at render time, or depend on per-request props, fails with "Run `ecopages build` again" instead of compiling. `processed-assets.json` is now version 3 and no longer lists route instances; run `ecopages build` again before `ecopages start`.

    The Lit static-render worker restores the ledger of the build it renders for, so an earlier build in the configured `distDir` no longer breaks Lit Pages.

    Breaking for Integration authors: `restoreProductionPageBrowserGraphs` from `@ecopages/core/build` is now `restoreProductionBrowserBuild(appConfig, { seal })`; `IntegrationRenderer.buildGroupedGraphBuildPlan` and `prebuildProductionPageBrowserGraph` are replaced by `planProductionRoutes`, which returns the plan, a `prepare` step and each instance's preparation, and `execute` accepts that preparation; `resolvePageBrowserGraphForFile` and `resolvePageBrowserGraphForRoute` are removed. A `collectPageBrowserGraphContribution` hook now returns a `PageBrowserGraphDeclaration`, which has no `assets`. A `prepareAssetDependencies` hook should return new dependency objects named from their own content, so every batch keys a script the same. `loadEcoPagesConfig` accepts `directories` to replace the configured `distDir` and `workDir`.

- [#1101](https://github.com/ecopages/ecopages/pull/1101) [`378442a`](https://github.com/ecopages/ecopages/commit/378442a0666b6a8a5a587f7791706a10ea4c0e35) Thanks [@andeeplus](https://github.com/andeeplus)! - An `ssr: true` script is now evaluated on the server by one preloader, the one for the Integration that owns it. With Radiant, a script on an Ecopages JSX Component goes to Ecopages JSX. Lit evaluates the scripts of Lit Components and of Components whose Integration has no preloader, such as Kita or React. Before, Lit also evaluated Radiant scripts on a Lit Page, so Radiant's server graph loaded twice.

    A Page also lists every Integration's global scripts in config order, before its Component scripts, whichever Integration owns it. Before, the owning Integration's came after the foreign ones.

    Breaking:

    - An Integration with a custom-element preloader declares which scripts it evaluates with `ssrScriptPreload` (`'own'` or `'own-and-foreign'`) on `IntegrationPlugin`, and its renderer gets the preloader from `createSsrScriptPreloader()` in the hook factory options.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`c904fb2`](https://github.com/ecopages/ecopages/commit/c904fb207ffcd8cb14c6127264cb5fb7ebc48979) Thanks [@andeeplus](https://github.com/andeeplus)! - Static export now picks a Page's output file from its own source file instead of from whether sibling Pages exist. A Page in an `index` file (`pages/blog/index.tsx`) always writes `blog/index.html`, and any other Page (`pages/blog.tsx`) always writes `blog.html`. Previously an `index` Page with no sibling wrote `blog.html` and moved to `blog/index.html` once a sibling Page such as `pages/blog/about.tsx` was added. Explicit static routes write `<route>.html`. The bundled static server and `ecopages start` resolve both layouts; hosts that read output files by path need to expect the new locations for these cases.

- [#1093](https://github.com/ecopages/ecopages/pull/1093) [`a1306ca`](https://github.com/ecopages/ecopages/commit/a1306cab979d7974d04722877b6406af30cb1cc9) Thanks [@andeeplus](https://github.com/andeeplus)! - Give `import styles from './card.css'` the same processed CSS in every environment. Server builds, browser bundles and the `ecopages dev` transform server now all compile a stylesheet imported with a binding through the app's stylesheet Processor into `export default "<css>"`, so an `ssr: true` Lit component renders its styles inside the declarative shadow root instead of an empty `<style>`, and a component whose CSS uses `@apply` is styled in development. A package module's own side-effect stylesheet import (`import './style.css'` inside a package that no component delivers) still fails `ecopages build`, now with an error naming the package module and the import and asking for the stylesheet in `eco.component({ dependencies: { stylesheets } })`, also when a CSS Processor is registered; `ecopages dev` warns once per import and keeps running. An error the stylesheet Processor throws fails `ecopages build`; in development the transform server keeps serving the last compiled module and shows the error until a save compiles again.

    CSS HMR now refreshes only the link of the stylesheet that changed: the `css-update` event carries the exact href the source was delivered at, and a module that imports the stylesheet as text gets a module `update` with the new CSS.

    Breaking: core's stylesheet module plugin runs before every Processor and Integration build plugin, so a build plugin's `load` hook for a stylesheet no longer runs; a Processor transforms stylesheets through `transformStylesheet`. `BuildOptions.stylesheetExtensions` is replaced by `BuildOptions.stylesheets` (`{ extensions, compileModule }`), which core's build requests set. `IClientBridge.cssUpdate(sourceFile)` takes the stylesheet source whose output changed and sends the href it resolves; a custom Processor that passed a source path keeps working, and one that passed an href must pass the source file instead.

- [#1100](https://github.com/ecopages/ecopages/pull/1100) [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26) Thanks [@andeeplus](https://github.com/andeeplus)! - Core now owns the development lifecycle of stylesheets, and a stylesheet Processor only transforms them.

    Breaking: `Processor.transformStylesheet(css, file)` returns `{ css, dependencies }` instead of a string. `dependencies` lists the absolute paths of the other files the transform read, such as the partials an `@import` inlined, and core keeps the stylesheets among them; take them from the transform (PostCSS `dependency` messages, Lightning CSS `dependencies`). To migrate a custom Processor, return `{ css }` where it returned the CSS string, and add `dependencies` when it inlines other files.

    - An edit to an `@import` partial rebuilds the stylesheets that inline it, whatever the form of the import (`layer()`, a media query, an unquoted `url()` or an alias). Their links refresh, modules that import them as text hot-update with the new CSS, and server modules that embed them, as for Lit SSR, are rebuilt.
    - A stylesheet Processor may implement `invalidateStylesheets(files)` to name the stylesheets a change to other files makes stale, or `'all'`. The PostCSS Processor uses it to recreate its plugins and rebuild `dependencyEntryPaths` (every entry when unset) after an edit to any file that is not a stylesheet, so Tailwind still finds new classes.
    - `writeSourceRelativeStylesheet` and `SourceRelativeStylesheetDirs` are no longer exported from `@ecopages/core/processor`, since core writes processed stylesheets itself.
    - `@ecopages/core/processor/contract` exports `stylesheetProcessorContract`, the cases a stylesheet Processor must pass.
    - `@ecopages/postcss-processor` no longer prewarms, caches, writes or broadcasts stylesheets itself and has no default `watch`. `PostCssProcessor.processPath`, `PostCssProcessor.processStringOrBufferSync`, `getFileAsBuffer` and the `ProcessPath` and `ProcessStringOrBufferSync` types are removed; use `PostCssProcessor.processStringOrBuffer`, or `transformWithPostcss` for the CSS with its dependencies. The package `main` and `types` now point at `src/index.ts`.
    - `@ecopages/file-system` adds `fileSystem.tempDir()`, the operating system's directory for temporary files.

- [#1125](https://github.com/ecopages/ecopages/pull/1125) [`b5d5a82`](https://github.com/ecopages/ecopages/commit/b5d5a8225577ceda27bd78befac6421e7d89ac45) Thanks [@andeeplus](https://github.com/andeeplus)! - A stylesheet Processor now declares the module types of the extensions it adds, so `import styles from './card.scss'` type-checks without a `declare module '*.scss'` in the app. Call the new `serializeStylesheetModuleDeclarations(this.getAssetCapabilities())` from `@ecopages/core/processor` in `setup()` and write the text into the Processor's generated `@types` package with `writeGeneratedTypesPackage` and `resolveGeneratedPath`; it declares `*.<ext>` and, for a capability with `cssModules: true`, `*.module.<ext>`, and is empty for `.css` alone. Core still ships only the `*.css` and `*.module.css` declarations. An app that wrote its own `declare module '*.scss'` can delete it once its Processor writes the declaration. The custom Processor guide shows the pattern.

- [#1072](https://github.com/ecopages/ecopages/pull/1072) [`8cda72b`](https://github.com/ecopages/ecopages/commit/8cda72bb22410679b850924eccd7230d9b1fcfda) Thanks [@andeeplus](https://github.com/andeeplus)! - Emit the fonts and images that processed stylesheets reference. A relative `url()` in a stylesheet run through your CSS Processor, such as the font files of `@import '@fontsource/inter'`, now resolves from the source file, and the file it names is written to `dist/client/assets` under a content hash with the reference rewritten, so it loads under `ecopages start`. The PostCSS presets rebase the relative `url()` references of the files `postcss-import` inlines onto the importing stylesheet. A reference to a missing file is left as written with a warning. In development the PostCSS processor's copy for CSS hot reload goes through the same step, so the fonts still load after a stylesheet edit.

    Stylesheet references, in your stylesheets and in package stylesheets, copy only fonts, images and media files and never a dotfile; a reference to any other file is left as written with a warning. A package stylesheet's references are no longer confined to its package, so it can name a sibling dependency's files in a monorepo, and its relative `@import` must name a `.css` file.

- [#1046](https://github.com/ecopages/ecopages/pull/1046) [`a038b9b`](https://github.com/ecopages/ecopages/commit/a038b9b3845fc1b7644fe5c3b468cf7b162b68b9) Thanks [@andeeplus](https://github.com/andeeplus)! - Build the file behind `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`, and the same with `SharedWorker`, in browser code as its own script. `ecopages build` writes each worker as a hashed file under `dist/client/assets`, records it for `ecopages start`, and points the URL at it; `ecopages dev` serves it through the dev transform server. A relative worker URL without `{ type: 'module' }` fails the build and the dev module request, since workers are built as ES modules. A relative URL with a query or a hash, and an inline script that starts a worker, fail the same way. Any other Worker URL, such as a `new URL()` held in a variable, is left as written with a warning naming the file.

### Patch Changes

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`0711bb7`](https://github.com/ecopages/ecopages/commit/0711bb77bdc1c7af2df3ce363e1a5083f1c30565) Thanks [@andeeplus](https://github.com/andeeplus)! - Build production browser entries of every Integration in one app-wide build, so a package or module that React islands, Lit scripts and other entries share is one chunk and is evaluated once. Entries only build apart when `define`, `minify`, `treeshaking` or plugin exclusions differ.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`abb8396`](https://github.com/ecopages/ecopages/commit/abb8396523f41fc62969e0f3f0cce0880f2dc88a) Thanks [@andeeplus](https://github.com/andeeplus)! - Build every Page's component scripts in the production app-wide browser build. Route preparation used to bundle each script on its own, so a package two scripts import, such as Lit, was loaded once per script; the scripts now share its chunk. `ecopages start` and the Lit static-render worker restore these outputs from `dist/server/processed-assets.json`.

    A lazy script entry is named after the Integration of the component that declares it, so a Lit component inside a Kita Page reuses its planned output instead of building it again.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`171663f`](https://github.com/ecopages/ecopages/commit/171663fca1b0e171478d0677b0ec71f7e3d53000) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep script dependencies apart when they differ only in `define`, `treeshaking`, `splitting`, `excludeAppBuildPlugins` or a plugin's `cacheKey`. Two declarations of one script whose plugins share a name but not a `cacheKey`, or whose `define` differs, used to share one processed asset and could be served each other's bundle. A linked and an inline declaration of one stylesheet are also kept apart.

    A build moved to another folder, on any platform, now restores its component scripts and bundled Page scripts in `ecopages start`. Run `ecopages build` again before `ecopages start` with a build from an earlier version.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`604d6b6`](https://github.com/ecopages/ecopages/commit/604d6b6117e0225edf583c8575d9022fb0247350) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages preview --serve-only` is accepted by the published CLI again. The `--keep-going` and `--serve-only` entry flags are now declared once in `@ecopages/core` and read by both the CLI wrapper and the app entry parser, so a new flag cannot be rejected by one and accepted by the other.

- [#1108](https://github.com/ecopages/ecopages/pull/1108) [`80fd65e`](https://github.com/ecopages/ecopages/commit/80fd65ee261384646ee59b7686df52cd74ba8992) Thanks [@andeeplus](https://github.com/andeeplus)! - Plain CSS with no Processor now works in a production build: core inlines the relative `@import`s of an app stylesheet (with their `layer`, `supports` and media conditions), copies the files the imported partials reference, and rebuilds the stylesheet in development when a partial changes or appears. A missing partial warns and names the importing file.

    One CSS scanner now serves every stylesheet path, so `image-set()` strings, escapes and `@import` conditions are read the same way when linking a stylesheet, bundling a Page's stylesheets and warning about relative URLs in an HTML Page.

- [#1111](https://github.com/ecopages/ecopages/pull/1111) [`4773d85`](https://github.com/ecopages/ecopages/commit/4773d8583d2ef74f795ddf2c7f045be339c90b2d) Thanks [@andeeplus](https://github.com/andeeplus)! - `@ecopages/core/processor` exports `scanCss`, `isExternalReference`, `splitReference`, `resolveProjectImportPath`, `resolvePackageStylesheetPath` and `inlineStylesheetImports`, so a stylesheet Processor can read and resolve `@import` the way core does. `@ecopages/core/processor/contract` exports `createRecordingBridge` and `DevelopmentStylesheetService` for a Processor's own development tests.

- [#1135](https://github.com/ecopages/ecopages/pull/1135) [`ecaf79f`](https://github.com/ecopages/ecopages/commit/ecaf79f2f0bf6dd9892e517d244c0afff8127ff6) Thanks [@andeeplus](https://github.com/andeeplus)! - A production build no longer plans a dynamic Page as a parameter-free route template when its `staticPaths` already lists entries. The build plans it once per entry with that entry's Params, so a Page whose Dependencies read its props no longer logs "Could not plan ... without request props".

- [#1141](https://github.com/ecopages/ecopages/pull/1141) [`9957081`](https://github.com/ecopages/ecopages/commit/9957081efba5a8fb98abedc2e31d2fc990b7809b) Thanks [@andeeplus](https://github.com/andeeplus)! - `@ecopages/core/processor` exports `tokenizeCss`, which splits a stylesheet into comment, string, escape, `url()`, word, whitespace and punctuation tokens, so a Processor can read the structure of CSS without mistaking a `{` or `;` inside a string, comment or escape for it.

- [#1145](https://github.com/ecopages/ecopages/pull/1145) [`f26326d`](https://github.com/ecopages/ecopages/commit/f26326dbd1aaa44fbde18047ea321caf9921330e) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep `ecopages dev` usable while a stylesheet is broken. A Page request now renders with the stylesheet's last good output instead of answering 500, and renders without the stylesheet link when it never compiled since the dev server started. The same holds for the server build of a module that imports a stylesheet or CSS Module with a binding, which now gets the last good CSS or class map. The error shows in the browser overlay, also on a page that loads after the request, and a later HMR update no longer clears it. The next good save clears the overlay and updates the page. `ecopages build` and `ecopages start` still fail on a broken stylesheet. `IHmrManager` gains `reportBuildError(source, message)`.

- [#1050](https://github.com/ecopages/ecopages/pull/1050) [`66fde2f`](https://github.com/ecopages/ecopages/commit/66fde2fde0e6893e07cdc408f4e3e96f4a5fbd7a) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep component state when a page or layout is saved in development. A page, layout or component template (Kita, Lit, MDX, HTML Page) that the browser does not load as a module now refreshes the page in place when a navigation runtime such as `@ecopages/browser-router` is active, and still reloads the document otherwise. On that refresh, `@ecopages/browser-router` compares each element's previous server markup with its new server markup and keeps every element that did not change, so custom elements keep their state and stay connected, and classes or attributes added at runtime stay. On that refresh, `data-eco-rerun` scripts no longer refresh the elements around them, so a rerun script must register handlers idempotently on every element that is not replaced. A module update that reloads the active page keeps state the same way. The router records this markup only in development, so production navigation does no extra work. Two limits remain: the first save after a full page load compares against the body as the router found it at start, so a component that rendered or changed its attributes on the client before then is replaced once; and state follows tree position, so identical sibling hosts can swap state when an earlier sibling is inserted or removed. Navigation to another URL is unchanged.

- [#1138](https://github.com/ecopages/ecopages/pull/1138) [`f5ec852`](https://github.com/ecopages/ecopages/commit/f5ec852827eaaa8fca00c74b35192822ce1af145) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `eco.embed()` returning `unknown`: `ResultOf` now reads the return type of the component's callable signature, so the result is the component's element type (for example `string` or `JsxRenderable`). Code that relied on the `unknown` result keeps compiling unless it narrowed it with a cast that no longer matches.

- [#1114](https://github.com/ecopages/ecopages/pull/1114) [`90cb9ea`](https://github.com/ecopages/ecopages/commit/90cb9eaa22f847c5860748b0654f1b1b05530731) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix the layout of the built-in error pages. A page now fills the viewport, so the background gradient no longer repeats into a visible band, and the card no longer grows past a narrow viewport. On the development 500 page, a long unbroken message, such as a module path, wraps inside the card, and the message is shown once: when the stack opens with it, the separate message block is omitted. A message shown apart from the stack gets a monospace alert style, exposed as the `eco-error-page__diagnostic-message` class, and the stack box is capped at 22rem or half the viewport height, whichever is smaller.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`5e56009`](https://github.com/ecopages/ecopages/commit/5e56009967d6e84b57f03856da45b3feff1e85ad) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `eco:page-load` never firing. The Browser Router and the React Router now dispatch it once on first load and after every committed navigation; it is skipped only when a newer navigation replaces the one that committed.

- [#1096](https://github.com/ecopages/ecopages/pull/1096) [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a) Thanks [@andeeplus](https://github.com/andeeplus)! - A Page now loads the global scripts of every Integration it uses before its Component scripts, also when another Integration owns the Page. Before, a foreign Integration's global scripts came last, so on a Kita, React or Ecopages JSX Page Lit's hydration support ran after a server-rendered element was defined, and the element rendered its template a second time instead of hydrating.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`883a20c`](https://github.com/ecopages/ecopages/commit/883a20cd8320e5e23c35b46320f02d990e2ecc70) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix foreign-JSX files (for example `.kita.tsx`) in a React client graph skipping the React client-graph boundary. The foreign-JSX override is now a `transform` rather than an `onLoad`, so it composes with the boundary and server-only imports in those files are stripped before the browser build.

- [#1043](https://github.com/ecopages/ecopages/pull/1043) [`f887c63`](https://github.com/ecopages/ecopages/commit/f887c6394398d7580190ace4218661ba6bbd7022) Thanks [@andeeplus](https://github.com/andeeplus)! - A file of plain components that the server entry imports, directly or through a re-export, keeps its exports. Only a file with a default export becomes a view reference.

    Under Bun, a view imported through a tsconfig alias becomes a view reference to the right file, as it does under Node and in the build.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`af37fe8`](https://github.com/ecopages/ecopages/commit/af37fe8bc0faf3d632ef328b13c8b376a22105b8) Thanks [@andeeplus](https://github.com/andeeplus)! - A lazy Component whose render returns a fragment now keeps its sibling elements and puts `data-eco-trigger` on the first one, instead of being written into the Page as `[object Object],[object Object]`.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`bdd5c06`](https://github.com/ecopages/ecopages/commit/bdd5c06d404a8d58e5776508a8d7c6b3511443f1) Thanks [@andeeplus](https://github.com/andeeplus)! - Load Lit's SSR hydration support as a module of the app's browser graph instead of an inline script that carried its own pre-compiled `lit-html`. Every Lit page loaded two versions of Lit; it now loads one, from the app's install. The module is exported as `@ecopages/lit/hydrate-support`.

    An Integration's global scripts now join the production app-wide browser build. `IntegrationPlugin.getIntegrationDependencies()` returns them unprocessed and `refreshResolvedIntegrationDependencies()` reprocesses them in place.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`a0c9373`](https://github.com/ecopages/ecopages/commit/a0c9373acab41b6c75a245e4530e5fb21708b449) Thanks [@andeeplus](https://github.com/andeeplus)! - Fail `ecopages build` when a Page script or stylesheet cannot be bundled, such as a browser import of a `.server` module or a package CSS import, instead of logging the error, dropping the script and exiting 0.

- [#1122](https://github.com/ecopages/ecopages/pull/1122) [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449) Thanks [@andeeplus](https://github.com/andeeplus)! - Discover the extensions the stylesheet Processor declares in MDX documents. An `.mdx` page that writes `import './card.scss'` now links the processed stylesheet when the registered Processor declares `*.scss`, as a `.tsx` page already did. `createMdxLoaderPlugin` of `@ecopages/mdx/core` takes the app's stylesheet kinds as `stylesheets`; build them with the new `getStylesheetKinds` of `@ecopages/core/integration`. A side-effect import of a package file with a declared non-`.css` extension, such as `some-lib/theme.scss`, now fails the build naming the importer and the file, because packages must ship built CSS.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`cf135b1`](https://github.com/ecopages/ecopages/commit/cf135b1a02e5bc61b4e297a84d7435fd3304396c) Thanks [@andeeplus](https://github.com/andeeplus)! - Record the stylesheets and scripts a production build processed in `dist/server/processed-assets.json` and serve them from `dist/` at request time. A build copied to another folder or machine, or one whose `src/` was removed, keeps linking its Page stylesheets and scripts instead of dropping them with a `Skipping missing` warning.

- [#1071](https://github.com/ecopages/ecopages/pull/1071) [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/file-system/path`, path operations that always return forward slashes, with converters from native paths and `file:` URLs. `fileSystem.realpath`, `glob`, `readdir`, `readlink`, `mkdtemp` and watcher events now return paths in that form on Windows.

    Ecopages now holds every path in that form, so on Windows paths no longer leak backslashes into URLs, cache keys and generated imports, and a separator difference no longer breaks a path comparison. On Windows, resolved config paths (`rootDir` and `absolutePaths.*`) and the paths build plugins receive in `onResolve`, `onLoad` and `transform` are now forward-slash paths such as `D:/app/src/page.tsx`. A server build with `preserveModules` also names a module on another drive than its root instead of failing.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`121be12`](https://github.com/ecopages/ecopages/commit/121be12940d6c3e68c602178b6f4e4a9c1756ba9) Thanks [@andeeplus](https://github.com/andeeplus)! - Prebundle development dependencies in one code-split vendor graph, so a module shared by a package root and its subpath, by two packages, or required as CommonJS by two packages loads once in the browser. A dependency discovered after a page loaded vendor files that the rebuild changes reloads the page, and the discovered dependencies seed the next dev process.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`f14c921`](https://github.com/ecopages/ecopages/commit/f14c9213b440f535e0261810440911921671bb35) Thanks [@andeeplus](https://github.com/andeeplus)! - Publish `dist/server` with the same mode as `dist/client` instead of the owner-only mode of a temporary directory, so a deployed image can run the server as a non-root user.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`823234c`](https://github.com/ecopages/ecopages/commit/823234cf54364d857b6844a12ac74ad15c08d368) Thanks [@andeeplus](https://github.com/andeeplus)! - A page rendered while a production build plans its routes now links its component scripts; before, it could get a script tag without a URL.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`a918f0c`](https://github.com/ecopages/ecopages/commit/a918f0c46eebb59d80e3e8eea4c7d684edd64770) Thanks [@andeeplus](https://github.com/andeeplus)! - A missing Html template now fails with an error that names the expected `src/includes/html.<ext>` file and how to add it, instead of an import failure that told the user to run `ecopages build`.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`c9cd54a`](https://github.com/ecopages/ecopages/commit/c9cd54ab0554239ea55dea3395c263067fa2f5f5) Thanks [@andeeplus](https://github.com/andeeplus)! - Write Sitemap `<loc>` URLs from the configured `baseUrl` (config, `ECOPAGES_BASE_URL` or `--base-url`) instead of the local serve origin.

- [#1126](https://github.com/ecopages/ecopages/pull/1126) [`a91d95f`](https://github.com/ecopages/ecopages/commit/a91d95f0a4d058a3da443f4044d3bd7542a7c242) Thanks [@andeeplus](https://github.com/andeeplus)! - Internal fix: a Component another Integration owns no longer renders as a React element when its own Integration's browser code calls it on a page that also has a React Island. React now swaps the boundary in when it builds its own modules, and the browser `eco.component` factory renders inline for every caller. Nothing changes for how Components are written or imported.

- [#1099](https://github.com/ecopages/ecopages/pull/1099) [`4499261`](https://github.com/ecopages/ecopages/commit/449926197fa2bc41e7e4b180c5c4a491d89a7cea) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix a hydrated React Page or Island that renders a Component another Integration owns, such as a Lit Component imported into React MDX. React now keeps that Component's server HTML in an `<eco-foreign-subtree>` element instead of calling its `render` in the browser, which crashed hydration ("Objects are not valid as a React child"). A Lit element keeps its declarative shadow root and stays interactive, also after a React router navigation and an HMR update. In a tree that hydrates, React wraps each Foreign Subtree in the body in this `display:contents` element, so CSS that targets the foreign element as a direct child must account for it.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`57f6c2a`](https://github.com/ecopages/ecopages/commit/57f6c2a262ab0b1b01d41f9e557ea0581d09f4cf) Thanks [@andeeplus](https://github.com/andeeplus)! - Refuse a Node WebSocket upgrade with an HTTP error when the handler's `context()` rejects, instead of opening the socket and closing it with 1011.

- [#1056](https://github.com/ecopages/ecopages/pull/1056) [`a80bb61`](https://github.com/ecopages/ecopages/commit/a80bb61aabae07909a96fc67e42cb3c81ae18549) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` now fails with "Run `ecopages build` again" when `dist/server/processed-assets.json` is missing, instead of starting unsealed and processing assets at request time. The PostCSS processor drops its runtime CSS loader, which shadowed the build loader in browser builds, so every stylesheet a browser build imports is processed by PostCSS.

- [#1088](https://github.com/ecopages/ecopages/pull/1088) [`2f09819`](https://github.com/ecopages/ecopages/commit/2f098197dc4cdc5e20ba92c97130630c200280f3) Thanks [@andeeplus](https://github.com/andeeplus)! - Fail the build when PostCSS cannot process a stylesheet. `PostCssProcessor.processPath`, `processStringOrBuffer` and `processStringOrBufferSync` now throw instead of returning an empty string, so `ecopages build` no longer writes an empty stylesheet and exits 0, and `ecopages dev` shows the error overlay with the file, line and column and keeps the last good stylesheet until the file is fixed. The first successful save after a failure always clears the overlay, even when its output equals the last good one, so no restart is needed. PostCSS warnings are logged with their file and line, and a stylesheet's warnings, including core's missing `url()` reference warning, are logged once instead of once per processing pass.

- [#1118](https://github.com/ecopages/ecopages/pull/1118) [`59b51d2`](https://github.com/ecopages/ecopages/commit/59b51d269019d8ee7db74686ace6fab11b0d373f) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep the last instance of a stylesheet that is imported more than once when core inlines `@import`s, for app and package stylesheets. The cascade orders equal-specificity rules by their last occurrence, and Lightning CSS already did; core kept the first, so the same source ordered differently with and without a Processor.

- [#1059](https://github.com/ecopages/ecopages/pull/1059) [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep serving the last good vendor output when a dev vendor-graph build fails as a whole, keep every entry in `dev-vendor-entries.json`, rebuild vendors after a package install without a restart, and build the new bare imports of one module in a single vendor build.

    `FileStats`, returned by `stat()` and `lstat()`, gains a required `mtimeMs` field; a custom `FileSystem` implementation must now return it.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`c060354`](https://github.com/ecopages/ecopages/commit/c060354edb128cd9c76959f61f7259715a21e4ee) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep installed compiled packages external on Windows when they sit on another drive than the build output directory. Their native bindings, such as the one in `oxc-resolver`, were bundled and failed to load.

- [#1048](https://github.com/ecopages/ecopages/pull/1048) [`71b8166`](https://github.com/ecopages/ecopages/commit/71b81664c98516027522afe5285697b3eaccc966) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix two Windows failures. Page files in subfolders, such as `pages/blog/[slug].tsx`, now become `/blog/[slug]` routes instead of routes with a backslash that no request matched, so nested and dynamic routes answered 404. Processor cache entries are now stored under a digest of their key, so a key with `:`, such as the image processor's, no longer fails to write.
- Updated dependencies [[`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2), [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26), [`711dce1`](https://github.com/ecopages/ecopages/commit/711dce1055e730c1d5cc845545f0670de20403bc), [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a)]:
    - @ecopages/dev-toolbar@0.7.0
    - @ecopages/file-system@0.7.0

## 0.6.1

### Patch Changes

- [#943](https://github.com/ecopages/ecopages/pull/943) [`e5c1162`](https://github.com/ecopages/ecopages/commit/e5c1162e3dd59d624d8ef72d9f4152e0b664c2e0) Thanks [@andeeplus](https://github.com/andeeplus)! - Prevent incoming stylesheets from affecting the outgoing page and preserve the cascade order of uniquely keyed styles during navigation. Fall back to full document navigation if a stylesheet replacement fails, retained CSS changes order while a retained style or stylesheet is persisted, or another update invalidates the prepared stylesheet order.

    Callers of `prepareNavigationHead()` must check `requiresReload` immediately before committing. If it is true, cancel the update and navigate the document instead. Custom implementations of `NavigationHeadUpdate` must provide the new property.

- [#944](https://github.com/ecopages/ecopages/pull/944) [`c3ba059`](https://github.com/ecopages/ecopages/commit/c3ba0598653139c9cde15bcb6164847017ba5009) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep shared stylesheets applied during client-side navigation between layouts.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.6.1
    - @ecopages/file-system@0.6.1

## 0.6.0

### Minor Changes

- [#917](https://github.com/ecopages/ecopages/pull/917) [`a059041`](https://github.com/ecopages/ecopages/commit/a0590417e2e9909eecd0db7873597965aded52c8) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` emits a Page Browser Graph for every parameter-free non-exact Template Route, every `staticPaths` entry of a Dynamic Page, and every `app.static` view (each of its `staticPaths` entries for a dynamic path), and records them in the browser client manifest. After `ecopages start` restores that manifest, a request whose graph is not listed is an error that names the route and the missing entry. It is never built.

    This is a breaking change: production no longer builds a new browser graph while serving. List every param-dependent graph in `staticPaths`. Development is unchanged.

- [#922](https://github.com/ecopages/ecopages/pull/922) [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8) Thanks [@andeeplus](https://github.com/andeeplus)! - Production `ecopages start` loads its routes and server modules from `dist/` and `node_modules/`. The build writes the filesystem route list into `dist/server/routes.json`; start loads that list and does not scan source Pages or compare source fingerprints. Start does not copy the source public directory into `dist/`; the build already did. The deploy manifest no longer records the source config path or hash. Start, through `ecopages start` or `node dist/server/app.mjs`, checks that `dist/` is complete (one build id, every listed output exists, the route list present). Production server output leaves `import.meta` pointing at the emitted files.

    This is a breaking change: a deploy that relied on source Pages at startup, source config identity checks, or production `import.meta` pointing at source files will fail. Declare files a production module reads next to itself in `serverFiles`, or move them to `public/`.

- [#933](https://github.com/ecopages/ecopages/pull/933) [`9652bc3`](https://github.com/ecopages/ecopages/commit/9652bc34afb2f092360bfd57c68350419ff29cd7) Thanks [@andeeplus](https://github.com/andeeplus)! - Move public build output into `dist/client/` and keep production server files in `dist/server/`. Nothing a static host publishes holds server code any more.

    This is a breaking change for existing deploys. After upgrading:

    - Rebuild. An output with only the old `dist/.server/` is not found by `ecopages start`.
    - Point a static host's output directory at `dist/client` instead of `dist`.
    - Start the server with `node dist/server/app.mjs` (or `bun dist/server/app.mjs`) instead of `dist/.server/app.mjs` in Dockerfiles and process managers.
    - Write processed images into `dist/client/images` instead of `dist/images`; an image processor `outputDir` left at `dist/images` writes outside the served folder and its images return 404. Processors receive `distDir` pointing at `dist/client/`.

- [#921](https://github.com/ecopages/ecopages/pull/921) [`e8e4344`](https://github.com/ecopages/ecopages/commit/e8e4344aaf001403b77aa9a4946ff9e9ea20c748) Thanks [@andeeplus](https://github.com/andeeplus)! - Import a view and pass it to `ctx.render`, `ctx.renderPartial`, `app.static`, and error pages. Development reloads an edited view and a component it imports without restarting the process. Production serves the built module and does not compile.

    This is a breaking change: `ctx.renderServerModule`, `ctx.importServerModule` on the render context, string and URL view paths, and `createViewModuleLoader` are removed. Import the view instead of passing its path.

- [#918](https://github.com/ecopages/ecopages/pull/918) [`b5f1c8b`](https://github.com/ecopages/ecopages/commit/b5f1c8bdd7d466783f0df9e2ca145fa89636aba9) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` emits each Processor's runtime output into `dist/server/` and registers it in `server-modules.json`, including content collection manifests and server modules. `ecopages start` restores that output and does not call Processor `setup()`. Invalid collection frontmatter fails the build. Development still regenerates collections when an MDX file is edited.

    This is a breaking change: production no longer scans sources or writes under `.eco/` in Processor `setup()`. A Processor that needs request-time modules lists them with `listProductionServerModuleEntries()` and restores them with `restoreProductionRuntime()`.

- [#915](https://github.com/ecopages/ecopages/pull/915) [`73e4a03`](https://github.com/ecopages/ecopages/commit/73e4a03df266f1272882a90f0a60fe15e85996f4) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` emits every server entry into `dist/server/` and writes `server-modules.json`. `ecopages start` imports that map and never compiles. Production emit activates Integrations before importing those modules, so an Integration can install process globals in `setup()`.

    This is a breaking change: production no longer compiles Pages, Layouts, Html shells, Endpoints, `app.static` views, error pages, or `ssr: true` scripts from source. A missing entry names the file and says to run `ecopages build`. Development is unchanged.

- [#928](https://github.com/ecopages/ecopages/pull/928) [`ea0d42d`](https://github.com/ecopages/ecopages/commit/ea0d42d4eb0368bfd2d93e5bb5e8a706d32eaa95) Thanks [@andeeplus](https://github.com/andeeplus)! - Use native recursive filesystem watchers, support adding paths to a running watch, report directory changes, and handle missing watch roots. When a native event omits its filename, reconcile the root and may emit rescan events for mapped requested roots; the Project Watcher coalesces them into a runtime restart request. Native events are coalesced for 50 ms, so a change may be reported while a file is still being written. If registration through `add()` fails, the new paths are rolled back so the same paths can be retried. Permission-denied children are skipped during indexing so accessible siblings remain watched. Remove Chokidar from file-system and core.

- [#929](https://github.com/ecopages/ecopages/pull/929) [`2d92e9f`](https://github.com/ecopages/ecopages/commit/2d92e9f9c81f5f993ea8b7f61342365f0aafa7d8) Thanks [@andeeplus](https://github.com/andeeplus)! - The active Project Watcher activates linked workspace roots only for recorded inputs: unused linked packages no longer trigger restarts, while changes to a used package still do.

### Patch Changes

- [#924](https://github.com/ecopages/ecopages/pull/924) [`0d8d251`](https://github.com/ecopages/ecopages/commit/0d8d251dd38991277e454dcdddd6f9faf5b3ef98) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep deep preserved-module filenames within filesystem limits and retain production manifest parse errors.

- [#909](https://github.com/ecopages/ecopages/pull/909) [`3b74da3`](https://github.com/ecopages/ecopages/commit/3b74da3e25f64004e1098e25b1ca5ad63ace5e7a) Thanks [@andeeplus](https://github.com/andeeplus)! - Install the server DOM once at startup, Radiant first and Lit second, so Lit elements still render after a Radiant element in the same process.

- [#913](https://github.com/ecopages/ecopages/pull/913) [`0a9c069`](https://github.com/ecopages/ecopages/commit/0a9c0692dee75708854b20d0bad19c7b671bc2b1) Thanks [@andeeplus](https://github.com/andeeplus)! - Lit Pages render in-process when serving. The Lit render worker starts only for static export and is released when the export ends.

- [#932](https://github.com/ecopages/ecopages/pull/932) [`a79e6f9`](https://github.com/ecopages/ecopages/commit/a79e6f9ed70e135f489ba4d728af7b52f62ff738) Thanks [@andeeplus](https://github.com/andeeplus)! - Production server loaders preserve bundle context when imported by a wrapper, so startup loads the emitted config and rejects incomplete dist output.

- [#920](https://github.com/ecopages/ecopages/pull/920) [`cfd553a`](https://github.com/ecopages/ecopages/commit/cfd553a4faa19c494c8c39d28e86d3b841d5eb93) Thanks [@andeeplus](https://github.com/andeeplus)! - Watch-mode requests and Page prewarm wrap in the build-queue request scope and record filesystem inputs on the app's build-input index. Non-watch production and preview requests do not.

- [#910](https://github.com/ecopages/ecopages/pull/910) [`253b702`](https://github.com/ecopages/ecopages/commit/253b702a7622e69af6b6d5c19ea92a2de5358ba0) Thanks [@andeeplus](https://github.com/andeeplus)! - Stop serve-only preview from copying `src/public` into the build it serves, so a finished `dist/` is left as the build wrote it.

- [#935](https://github.com/ecopages/ecopages/pull/935) [`40c661d`](https://github.com/ecopages/ecopages/commit/40c661d3841d3117a261efc181fb9af4ba63707e) Thanks [@andeeplus](https://github.com/andeeplus)! - A production server bundle started with Bun (`bun dist/server/app.mjs` or `ecopages start --runtime bun`) now loads its emitted config and checks that `dist/` is complete, as it does under Node. `ecopages start` without `--dist-dir` no longer mistakes a project folder that holds a `server/manifest.json`, such as `src/server/`, for a build output.

- [#911](https://github.com/ecopages/ecopages/pull/911) [`fbacb7c`](https://github.com/ecopages/ecopages/commit/fbacb7cd1a9d73c13776fa570d1fe53b84cd2d96) Thanks [@andeeplus](https://github.com/andeeplus)! - Wait for in-flight page-cache regenerations before Integration teardown when the app stops, so a stale revalidating-cache Page cannot keep rendering after its Integration is released.

- [#931](https://github.com/ecopages/ecopages/pull/931) [`6b8b8ac`](https://github.com/ecopages/ecopages/commit/6b8b8acf46f0853930aeb25370bce38674ef623e) Thanks [@andeeplus](https://github.com/andeeplus)! - `watch()` no longer descends into subtrees its `ignored` predicate ignores without stats, so on Linux a recursive root does not open kernel watches for `node_modules` and similar folders. A directory removed while it is being indexed is treated as gone instead of reported as a watcher error, a directory found after `close()` opens no new native watcher, and a folder allowed by a later `add()` reports its changes. The development watcher also reports a build input recorded after startup when it lies under an additional watch path base, and production start rejects an unreadable browser client manifest instead of starting without it.
- Updated dependencies [[`09f64d9`](https://github.com/ecopages/ecopages/commit/09f64d954261b842c7cfbb64607ef9f8119ede06), [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8), [`ea0d42d`](https://github.com/ecopages/ecopages/commit/ea0d42d4eb0368bfd2d93e5bb5e8a706d32eaa95), [`6b8b8ac`](https://github.com/ecopages/ecopages/commit/6b8b8acf46f0853930aeb25370bce38674ef623e)]:
    - @ecopages/dev-toolbar@0.6.0
    - @ecopages/file-system@0.6.0

## 0.5.0

### Minor Changes

- [#879](https://github.com/ecopages/ecopages/pull/879) [`febb034`](https://github.com/ecopages/ecopages/commit/febb0347326a0a985c8c1ede038cd325810723f6) Thanks [@andeeplus](https://github.com/andeeplus)! - Load a collection's MDX component through one specifier on both sides. `ecopages:content/<collection>/component` exports `loadComponent(slug)`: the server graph returns the entry wrapped for cross-Integration rendering, and the Page Browser Graph returns the browser-compiled entry. An unknown slug rejects with `HttpError.NotFound` on both. `/server` keeps `getComponent()` and `getEntryDependencies()` and is still rejected in the Page Browser Graph.

    Breaking: `ecopages:content/<collection>/browser` is removed, along with its generated type declarations, the `CONTENT_BROWSER_VIRTUAL_MODULE_PATTERN` export of `@ecopages/core/build` (replaced by `CONTENT_COMPONENT_VIRTUAL_MODULE_PATTERN`), and the `'browser'` variant of `parseCollectionSpecifier()`, which is now `'component'`. The `ContentCollectionBrowserModule` type of `@ecopages/content-processor/types` is renamed `ContentCollectionLoaderModule`.

    To migrate: change `import { loadComponent } from 'ecopages:content/<collection>/browser'` to `'ecopages:content/<collection>/component'`. Run `ecopages types`, `ecopages dev` or `ecopages build` once to regenerate the declarations.

- [#888](https://github.com/ecopages/ecopages/pull/888) [`c143a6e`](https://github.com/ecopages/ecopages/commit/c143a6e3a6c039954c9d094ededb27034c1bddc7) Thanks [@andeeplus](https://github.com/andeeplus)! - Route render errors are wrapped only by core, as `Error rendering page`, keeping the original error as `cause` and passing an `HttpError` through. React no longer prefixes `Failed to render component`; Ecopages JSX no longer prefixes `Error rendering component`.

- [#881](https://github.com/ecopages/ecopages/pull/881) [`fbc00ac`](https://github.com/ecopages/ecopages/commit/fbc00ac4c2d4fdbd856f1fd3bb0d4f4d3ed90f77) Thanks [@andeeplus](https://github.com/andeeplus)! - A development render (`NODE_ENV=development`) now fails when a Foreign Child with Dependencies that the route never declared is rendered under a parent that already has a declared Foreign Child. The error names the component's file. Route preparation does not collect such a component's stylesheets and scripts, and rendering no longer adds them, so in production it renders without them.

    To migrate: import the component statically from the module that declares it with `eco.component()` (a named re-export works, `export *` does not), list it in its parent's `dependencies.components`, or return it in `components` from the Page's `dependencies` function. A component that is declared but reached only under a parent without an identity file (for example a view not declared with `eco.component()` in its own module) fails with its own message: declare that parent with `eco.component()` in its own module, or list the component from a parent that has one. Production renders are not checked.

- [#887](https://github.com/ecopages/ecopages/pull/887) [`09da5cf`](https://github.com/ecopages/ecopages/commit/09da5cf45c20d5cb155c13123f396e98fd4d9d1c) Thanks [@andeeplus](https://github.com/andeeplus)! - A page's stylesheets and scripts are now collected once, before the page renders, from the Dependencies of every component the route declares and from the Page's `dependencies`. Rendering no longer adds assets.

    **Breaking for apps:** a Foreign Child the route never declares now renders in production without its stylesheets and scripts; a development render fails for it when its parent has a declared Foreign Child descendant. To migrate, import the component statically from the module that declares it with `eco.component()`, list it in its parent's `dependencies.components`, or return it in `components` from the Page's `dependencies` function.

    **Breaking for Integration authors:**

    - `ComponentRenderResult` no longer has `assets`. A `renderComponent` hook returns the component's HTML, `canAttachAttributes`, `integrationName` and optional `rootAttributes`; declare the component's files in its Dependencies instead of returning them.
    - `DocumentShellComposeChildrenResult` is now `{ children }`, and `DocumentShellComposeChildrenContext` no longer has `primaryRender`.
    - `PageClientBrowserAssets` no longer has `islandRenderAssetsByFile`, and `PageClientBuildEntry` no longer has `islandFile`; a `buildIslandClientAssets` hook returns its island and lazy-entry assets in `processedAssets` only.
    - The hook factory no longer receives `resolveComponentDependencies()`.
    - `@ecopages/core/integration` no longer exports `mergePageBrowserGraph()`; the page package is final once prepared, so there is nothing to merge a page browser graph into.
    - For `IntegrationRenderer` subclasses: `appendProcessedDependencies()`, `getActiveIslandRenderAssets()` and `collectIslandRenderAssets()` are removed, as are `dedupeProcessedAssets()`, `injectPageAssets()` and `applyAttributesToFirstBodyElement()` on `this.htmlTransformer`, `resolveQueuedForeignSubtrees()` resolves to the HTML string, and `transformRouteResponse()` reads the page package from its render options instead of a separate argument.

### Patch Changes

- [#877](https://github.com/ecopages/ecopages/pull/877) [`d551580`](https://github.com/ecopages/ecopages/commit/d55158002bf16b02057eb8b434d60a34a0dd1149) Thanks [@andeeplus](https://github.com/andeeplus)! - In `ecopages dev`, a package that several browser dependencies import loads once. Each dependency was prebundled with its own copy of the packages it imports, so libraries that rely on one module instance broke in development only: for example, a Tiptap editor failed with "Adding different instances of a keyed plugin". Dependencies are now served one package per file, and an `import` of another package points at that package's file. Production builds are unchanged.

    Build plugins' `onResolve` callback also receives `kind`, how the importer refers to the module (`import-statement`, `dynamic-import`, `require-call`, …).

- [#870](https://github.com/ecopages/ecopages/pull/870) [`bf42314`](https://github.com/ecopages/ecopages/commit/bf42314d5369348a99cae49ebb0680505c0fe3d4) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages build` accepts a Page on a dynamic route (`[id]`, `[...slug]`) with `cache: 'dynamic'` and no `staticPaths`. Such a Page renders on each request, so the build no longer fails with "Missing getStaticPaths".

- [#869](https://github.com/ecopages/ecopages/pull/869) [`7a2649d`](https://github.com/ecopages/ecopages/commit/7a2649ddf4500f6c9b205ad68b3fb89cd79ba789) Thanks [@andeeplus](https://github.com/andeeplus)! - An `HttpError` thrown from an endpoint file now answers with its status and JSON body, as it does from an `app.ts` route. It answered `500` before, because the endpoint file loads its own copy of `@ecopages/core/errors`.

- [#858](https://github.com/ecopages/ecopages/pull/858) [`92c017e`](https://github.com/ecopages/ecopages/commit/92c017ea24cf86d56c315e0cc56f1b9fef228115) Thanks [@andeeplus](https://github.com/andeeplus)! - Type an `eco.html()` shell's `children` and `headContent` with the element type it is given. `eco.html<JsxRenderable>()` or `eco.html<ReactNode>()` now renders `{children}` and `{headContent}` without a cast; they were typed as the default element type before.

    To migrate: a `Head` component that receives `headContent` as its children declares its props with the same element type, `eco.component<PageHeadProps<JsxRenderable>, JsxRenderable>()` (or `PageHeadProps<ReactNode>` with React) instead of `PageHeadProps`. Casts such as `{children as 'safe'}` can be removed.

- Updated dependencies []:
    - @ecopages/dev-toolbar@0.5.0
    - @ecopages/file-system@0.5.0

## 0.4.0

### Minor Changes

- [#835](https://github.com/ecopages/ecopages/pull/835) [`fd88c3a`](https://github.com/ecopages/ecopages/commit/fd88c3ab8a07a4c7248b6fbcd8d35a71cb176ac1) Thanks [@andeeplus](https://github.com/andeeplus)! - Serve API routes from files: a file under the pages directory ending in `.api.ts`, `.api.tsx`, `.api.js` or `.api.jsx` is an endpoint whose URL is its path with the whole `.api.*` ending dropped. `src/pages/api/users/[id].api.ts` answers `/api/users/[id]`, with `index.api.ts` and `[...slug].api.ts` following the Page naming rules. The file exports one handler per method, built with the method helpers without `path` (`export const GET = defineGet({ handler })`), and answers through the same pipeline as `app.add()` routes: params (a catch-all as an array), schema validation, middleware and `app.onError`. A method the file does not export answers `405` with an `Allow` header. In `ecopages dev`, saving the file serves its new handlers without a restart.

    Rules: two files on the same route, whatever the parameter names, fail discovery with the duplicate-route error, which now also catches two Pages such as `[slug].tsx` beside `[id].tsx`, and `users.api.ts` beside `users.api.js`. The `.api.*` endings are reserved: an Integration whose `extensions` include one fails config finalization with an error naming it; `.tsx` itself stays a page extension, and `users.api.tsx` is still an endpoint. An `app.ts` route on an endpoint's route keeps the methods it registers, and startup logs a warning naming both. An endpoint file whose URL ends in a known static file extension, such as `feed.xml.api.ts`, fails discovery; register that URL in `app.ts`. Endpoint files are never statically generated, listed in the sitemap or prebuilt as Pages, even when `.ts` is a registered Page extension.

    Build and production: `ecopages build` imports every endpoint file and checks its exports before bundling, so a file with no method export, a method export built for another method, or one that sets `path` fails the build with an error naming the file and its URL. `--keep-going` does not skip this check. A build whose only handlers are endpoint files now writes `dist/.server/`, so `ecopages start` runs it.

    Helpers: `defineGet`, `definePost` and the other method helpers accept a handler without `path`; with `path` they behave and infer as before. The `api.get` / `api.post` helpers inside `defineGroupHandler` still require `path`, and `app.add()` and `app.group()` throw for a handler without one.

- [#847](https://github.com/ecopages/ecopages/pull/847) [`43e3d43`](https://github.com/ecopages/ecopages/commit/43e3d43d43e5fd585231c84f0f2c2690a2047ad4) Thanks [@andeeplus](https://github.com/andeeplus)! - Type the handler context the same way however a route is defined. A field the route's `schema` declares takes the schema's output type; a field it omits keeps its untyped shape, so a route with only `schema.body` still reads `params` as `PageParams` and `query` as parsed query values instead of `unknown`. Inline routes (`app.get()`, `app.post()` and the other method calls, `app.route()`, and the routes of `app.group()`) now type the handler from their `schema` and middleware, and `api.get()`, `api.post()` and the other method helpers inside `defineGroupHandler` receive the context the group middleware adds.

    API handlers now type `ctx.query` as the parsed query values. Page middleware no longer declares `query`, which it never received; read the query string from `request.url`.

    The handler context now comes from the route's `schema`, its middleware and its group, not from a type annotation on the handler's parameter. A route's handler sees the fields every one of its middleware adds, and a group's routes see what every group middleware adds, so a route with `middleware: [withSession, withLocale]` reads both `ctx.session` and `ctx.locale` without type arguments. A handler annotated with a context that no middleware on its route adds no longer compiles. An inline middleware function in a `middleware` list is typed with the base context.

    TypeScript types the handler against the middleware it has already seen, so in a `define*` call put `middleware` before `handler`. In `app.get()` and the other method calls the handler comes first, so declare every middleware in the list as a `Middleware` or `EcoMiddleware` constant, or annotate an inline function with `ApiHandlerContext` and the now exported `MiddlewareNext`: one unannotated inline function makes the handler lose the context of the whole list, constants included.

    The exported handler context type `TypedGroupHandlerContext` is renamed `RouteHandlerContext`, with no alias. `RouteOptions` now takes the route's schema and middleware list as type parameters instead of a context type.

    To migrate:

    - Replace `RouteOptions<Request, unknown, MyContext>` with `RouteOptions<Request, unknown>`; the context now comes from the `middleware` list.
    - Remove a handler's context annotation and put the middleware that provides those fields in `middleware`, or keep the annotation and pass the context as the route's explicit type argument.
    - Rename `TypedGroupHandlerContext` to `RouteHandlerContext`; the type parameters are unchanged.

- [#842](https://github.com/ecopages/ecopages/pull/842) [`9370261`](https://github.com/ecopages/ecopages/commit/9370261c7e68b321b6ccad5feec57e2b1a276857) Thanks [@andeeplus](https://github.com/andeeplus)! - Support the HTTP QUERY method (RFC 10008), a safe, idempotent read whose request body carries the query. Add `defineQuery`, `app.query(path, handler, options)`, `api.query` in `defineGroupHandler` and `query` on the route group builder, and let an endpoint file `export const QUERY = defineQuery({ ... })`. A `schema.body` is validated as for `POST` (`400` on invalid input, `415` for a body with a missing or unsupported `Content-Type`), and without it the handler reads `request` itself. A file that does not export `QUERY` answers a QUERY request with `405` and an `Allow` header that omits it. Ecopages does not cache QUERY responses and does not set `Accept-Query` or `Vary`; handlers set them.

### Patch Changes

- [#846](https://github.com/ecopages/ecopages/pull/846) [`711ae17`](https://github.com/ecopages/ecopages/commit/711ae174bab888f316d7de402174f95620558859) Thanks [@andeeplus](https://github.com/andeeplus)! - Dynamic filesystem routes now match by specificity: segments are compared from the left and a literal segment wins over a parameter, as catch-all routes already did. `src/pages/api/[id].tsx` answers `/api/5` instead of `src/pages/[section]/[slug].tsx`.

- [#856](https://github.com/ecopages/ecopages/pull/856) [`4e4c1c4`](https://github.com/ecopages/ecopages/commit/4e4c1c4a6a55a0b4005e727274b8eb32665e7a5a) Thanks [@andeeplus](https://github.com/andeeplus)! - `ApiHandler.middleware` is typed as the same read-only `MiddlewareList` that `RouteOptions.middleware` and a group's `middleware` use, with no `any`; `MiddlewareList` is now exported. A handler's middleware list can no longer be pushed to after it is built.

- [#836](https://github.com/ecopages/ecopages/pull/836) [`2db3a30`](https://github.com/ecopages/ecopages/commit/2db3a30bc9666b2896d30be3ec623602d2d488ea) Thanks [@andeeplus](https://github.com/andeeplus)! - Correct the documentation of handler Params typing: the `path` string selects the URL and does not type `params`; `schema.params` types and validates them.
- Updated dependencies []:
    - @ecopages/dev-toolbar@0.4.0
    - @ecopages/file-system@0.4.0

## 0.3.2

### Patch Changes

- [#828](https://github.com/ecopages/ecopages/pull/828) [`a7e4217`](https://github.com/ecopages/ecopages/commit/a7e42178e12300d0bdb19fe1ac89b67c6c197a76) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep a browser script or stylesheet inside `dist` when its source is outside `src`. A production build no longer writes that bundle, or its hashed-asset index, into another package.

- [#826](https://github.com/ecopages/ecopages/pull/826) [`3db914f`](https://github.com/ecopages/ecopages/commit/3db914f33894366b48a011c78b326d59d1f668a9) Thanks [@andeeplus](https://github.com/andeeplus)! - The "next free" port suggested when the preferred port is in use now checks the address the app binds, instead of always checking `127.0.0.1`. The check resolves the configured hostname to a single address first, so a port taken on that address is no longer reported as free.

- [#824](https://github.com/ecopages/ecopages/pull/824) [`c9e99d6`](https://github.com/ecopages/ecopages/commit/c9e99d6dd7caf30bc39549b3b037fbb247041c93) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix four development and lifecycle edge cases:

    - Calling `stop()`, then `start()`, then `stop()` again before the first stop finishes now leaves nothing running. Before, the queued `start()` brought the server back after the last `stop()` had resolved.
    - In preview mode, the `start()` callback no longer runs, and the server-running notice is no longer logged, when `stop()` is called while the static build is still running.
    - Editing a file that declares several React islands now hot-updates all of them, not only the last one. When an edit renames an island's declaration so the updated module no longer exports it, the page reloads instead of rendering another export of the file in its place.
    - A build error from a script change now stays visible when the same save reloads the page: the browser shows it again after the reload, and on every later page load until the file is fixed. The error is sent once instead of twice.

    Correction to 0.3.1: that release removed `IHmrManager.handleFileChange` and the `graphIdentities` fields from the integration contract, although it shipped as a patch. Integrations that implement or call them must adapt: call `handleFileChanges()` with a one-item list, and stop reading or setting `graphIdentities`.

- [#825](https://github.com/ecopages/ecopages/pull/825) [`e8985f1`](https://github.com/ecopages/ecopages/commit/e8985f10b5434c191e8308368fb119390aa53c1c) Thanks [@andeeplus](https://github.com/andeeplus)! - Detect a taken port under Bun. When the dev or preview port was already in use on `localhost`, Bun bound the server to another address that `localhost` resolves to, so two servers listened on the same origin and requests were split between them. The server now binds the same single address on Bun and Node, so a taken port falls back to the next free port, or fails when the port is pinned with `--port` or `ECOPAGES_PORT`.
- Updated dependencies [[`4026351`](https://github.com/ecopages/ecopages/commit/40263519401705b54e90efc8ce93c2bf70cdb9e5)]:
    - @ecopages/file-system@0.3.2
    - @ecopages/dev-toolbar@0.3.2

## 0.3.1

### Patch Changes

- [#789](https://github.com/ecopages/ecopages/pull/789) [`8ebf1bf`](https://github.com/ecopages/ecopages/commit/8ebf1bf200754867a666b8cfc4bcbb32d55c0381) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix relative links navigating to the wrong URL. A link such as `?page=2` on `/blog` or `next` on `/docs/intro` now resolves against the current page and any `<base href>`, as a full page load would, instead of against the site root.

- [#797](https://github.com/ecopages/ecopages/pull/797) [`6d58f32`](https://github.com/ecopages/ecopages/commit/6d58f32800199fb5e6dbc15cbdc2309bbdd5ea34) Thanks [@andeeplus](https://github.com/andeeplus)! - Give each component, layout and page declared in one file its own identity. Before, every `eco.*` declaration in a file shared one `config.identity.id`, so a second React island from that file hydrated as the first, an SPA navigation between two layouts exported from one file kept the first layout, and a layout stack built from one file rendered its outer layout twice.

    `config.identity.id` is now distinct for each declaration and stays the same while unrelated code in the file changes; `config.identity.file` is still the module path shared by every declaration in the file. Integrations that tell components apart by `identity.file` should use `identity.id` instead, and keep `file` for per-module work such as bundling and watching.

- [#799](https://github.com/ecopages/ecopages/pull/799) [`db6ec28`](https://github.com/ecopages/ecopages/commit/db6ec28fbb674ff716f70b2f441b13f4f3101772) Thanks [@andeeplus](https://github.com/andeeplus)! - Content collections now recover in development after an entry fails schema validation: saving the fixed file updates the collection instead of repeating the old error until a restart. Errors thrown by a processor while handling file changes now appear in the browser error overlay, and editing an entry's frontmatter and body together refreshes the compiled collection. The content-processor README examples no longer pass the removed `mdx.enabled` option.

- [#788](https://github.com/ecopages/ecopages/pull/788) [`d7a5bee`](https://github.com/ecopages/ecopages/commit/d7a5bee78fc670398b50b5da215c5d91cdccddbd) Thanks [@andeeplus](https://github.com/andeeplus)! - A build error from one file in a multi-file save now stays visible instead of being cleared by the hot update of another file in the same save. A hot update that cannot be applied, for example because a module throws when it is evaluated, now reloads the page instead of leaving a stale page. The file system toolkit gains `realpath`, and the workspace package watcher uses it instead of `node:fs`.

- [#810](https://github.com/ecopages/ecopages/pull/810) [`c2cd071`](https://github.com/ecopages/ecopages/commit/c2cd071b724888f5d0af6fe7c52bb33914f9e539) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the single-file change method from the HMR manager contract that integrations receive; pass a one-item list to `handleFileChanges()` instead. HMR client events and file-change options no longer carry the unused `graphIdentities` field.

- [#786](https://github.com/ecopages/ecopages/pull/786) [`b0e4a80`](https://github.com/ecopages/ecopages/commit/b0e4a801a32257a39d9d12acc3221706b7cfcf84) Thanks [@andeeplus](https://github.com/andeeplus)! - Production `ecopages start` now keeps using the prebuilt browser assets for every render of a route, not only the first. Pages that are not served from the HTML cache, such as `cache: 'dynamic'` pages, expired revalidating pages and query variants, no longer fall back to request-time builds that produce different script URLs than the first response.

- [#787](https://github.com/ecopages/ecopages/pull/787) [`46b4a4a`](https://github.com/ecopages/ecopages/commit/46b4a4abf11c7d7109acc35184b26a887058d31f) Thanks [@andeeplus](https://github.com/andeeplus)! - Render and import failures now keep their original stack in development logs. A page that throws while rendering, or fails to import, previously logged only `Error importing page file: Error: x` or `Error rendering page: x` without a stack or code frame; the log and the development error page now include the original error and its stack. Production error responses still contain no stack.

- [#814](https://github.com/ecopages/ecopages/pull/814) [`0857ed4`](https://github.com/ecopages/ecopages/commit/0857ed44eb12f0cba2e47c257a56491ba3448021) Thanks [@andeeplus](https://github.com/andeeplus)! - Smaller packages. The published tarballs no longer include browser test files, test helpers and test fixtures, which imported a test runner that is not installed with the package, nor the architecture READMEs that live beside the source (the package README stays and links to them in the repository). `@ecopages/react`, `@ecopages/dev-toolbar` and `@ecopages/image-processor` also stop installing dependencies they never used.

- [#806](https://github.com/ecopages/ecopages/pull/806) [`040c48d`](https://github.com/ecopages/ecopages/commit/040c48d2e24d50f943c098a29ff74a3512cfddf4) Thanks [@andeeplus](https://github.com/andeeplus)! - A build that another build waits for, such as a content collection bundle, now starts at once even when it is itself waiting on such a build, so chained collection builds no longer hang on machines with two cores.

    Foreign JSX handling now matches multi-dot extensions such as `.kita.tsx` exactly, and an app whose Integrations own no `.ts`, `.tsx`, `.js` or `.jsx` extension, such as an MDX and HTML app, no longer runs component identity attribution on every module, `node_modules` included.

- [#784](https://github.com/ecopages/ecopages/pull/784) [`15c4275`](https://github.com/ecopages/ecopages/commit/15c4275e5c757e3e66b28ad77797293829362dd4) Thanks [@andeeplus](https://github.com/andeeplus)! - Responses that set several cookies now deliver all of them to the client instead of only the last one.

- [#805](https://github.com/ecopages/ecopages/pull/805) [`3d2c2ae`](https://github.com/ecopages/ecopages/commit/3d2c2ae819af1f97af68c38a14a576d157a8d65a) Thanks [@andeeplus](https://github.com/andeeplus)! - Production builds no longer hash every page's dependencies a second time after building the shared page graph. Each app now keeps one build queue from config finalization onwards, so builds started while plugins and Integrations set up share in-flight results with the server's later builds, and the build entry no longer exports a way to replace that queue.

    The unused `experimental` config option is removed. Build adapters no longer declare an `ownership` field, and the request pipeline metrics report in-process route-module cache hits as `routeModuleCacheHits` instead of `diskCacheHits`.

- [#801](https://github.com/ecopages/ecopages/pull/801) [`7d1280e`](https://github.com/ecopages/ecopages/commit/7d1280ef02b176e304ed70c6e70e0bb4db1e1d46) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** a query key repeated in the URL (`?tag=a&tag=b`) is now an array of its values in page, API and WebSocket handlers instead of its last value. A key that appears once stays a string. Schemas that expect a string answer HTTP 400 for repeated keys; accept both shapes with `z.union([z.string(), z.array(z.string())])`. WebSocket upgrade handlers now share the page and API query parser, and `search` on WebSocket sockets and `context()` input is typed like `PageQuery`.

- [#796](https://github.com/ecopages/ecopages/pull/796) [`a2817ae`](https://github.com/ecopages/ecopages/commit/a2817aeea7d817a2c1ca26494f4e98e8ae97db36) Thanks [@andeeplus](https://github.com/andeeplus)! - Restore the `EcoMiddleware` type export from `@ecopages/core`. It was importable from the package root in 0.2.0 but was dropped from the public types in 0.3.0, which broke the `import type { EcoMiddleware } from '@ecopages/core'` shown in the docs and starter skills. Several docs snippets that imported from the wrong entry point now point at the entry that exports the symbol.

- [#808](https://github.com/ecopages/ecopages/pull/808) [`093a31d`](https://github.com/ecopages/ecopages/commit/093a31d8ef94966682c0075b029b71806116a189) Thanks [@andeeplus](https://github.com/andeeplus)! - `RouteRendererFactory`, exported from `@ecopages/core/integration`, no longer takes a `runtime` option because it never read it. Construct it with `new RouteRendererFactory({ appConfig })`.

- [#782](https://github.com/ecopages/ecopages/pull/782) [`559d4ae`](https://github.com/ecopages/ecopages/commit/559d4aecde62fb90762394124755b8603807652b) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages dev`, `build`, `start` and `preview` failing with `ERR_MODULE_NOT_FOUND` in 0.3.0: the published package was missing the module that serves built files.

- [#819](https://github.com/ecopages/ecopages/pull/819) [`ad66534`](https://github.com/ecopages/ecopages/commit/ad665347bffcef339e8eb4a405f136b249e7c58e) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` now explains a static-only build. An app with no API or WebSocket handlers builds no server bundle, so `start` cannot run it; when `dist` (or the `--dist-dir` directory) holds built HTML, the command says so and points to `ecopages preview` or a static host instead of asking for another build. The static templates now start with `ecopages preview`, so `pnpm start` works in them.

- [#802](https://github.com/ecopages/ecopages/pull/802) [`08485ba`](https://github.com/ecopages/ecopages/commit/08485ba56bbf8d4c245b4cae4dc1329a7d214e21) Thanks [@andeeplus](https://github.com/andeeplus)! - Static export of explicit routes now writes the right file for every `staticPaths` entry. A catch-all such as `/docs/:...path` expands to its segments instead of writing every entry to one file, and a param whose name starts another param's name (`:id` and `:idx`) no longer corrupts the path.

- [#783](https://github.com/ecopages/ecopages/pull/783) [`87c0399`](https://github.com/ecopages/ecopages/commit/87c039971a4474e197eed65425a9b5477644efbe) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix app shutdown hanging or leaking a server. Stopping an app now completes while WebSocket clients are connected, so `ecopages dev` restarts after a config or `.env` edit even with a browser tab open. Calling `stop()` while `start()` is still running ends the startup, leaves nothing listening, and does not start the app again.

- [#798](https://github.com/ecopages/ecopages/pull/798) [`f2d71bc`](https://github.com/ecopages/ecopages/commit/f2d71bce7f02ba8103bb33700f336882dceb59e3) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, deleting or renaming a file in the public directory now removes its copy from the served output, so the old file no longer keeps being served. An invalid `ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS` value (not a number, or negative) now logs a warning and uses the default 150 ms window instead of silently disabling debouncing.
- Updated dependencies [[`d7a5bee`](https://github.com/ecopages/ecopages/commit/d7a5bee78fc670398b50b5da215c5d91cdccddbd), [`0857ed4`](https://github.com/ecopages/ecopages/commit/0857ed44eb12f0cba2e47c257a56491ba3448021)]:
    - @ecopages/file-system@0.3.1
    - @ecopages/dev-toolbar@0.3.1

## 0.3.0

### Minor Changes

- [#697](https://github.com/ecopages/ecopages/pull/697) [`01a2e7f`](https://github.com/ecopages/ecopages/commit/01a2e7f415d0e7002d4e46ed823ca569bbec85e4) Thanks [@andeeplus](https://github.com/andeeplus)! - `createIntegrationRenderer()` supports a `finalizeDocument` hook for integration-owned reconciliation after core transforms the response. HTML Pages uses this hook to reconcile its Page head and root attributes for route responses.

- [#696](https://github.com/ecopages/ecopages/pull/696) [`ffb4dc3`](https://github.com/ecopages/ecopages/commit/ffb4dc39fb0d4d5121b2ad7a41c042d3feb3e717) Thanks [@andeeplus](https://github.com/andeeplus)! - Integration hook factories now receive `resolveDependencies()` so Page Browser Graph hooks can use core's dependency collection and asset processing.

    **Breaking:** MDX renderer instances no longer expose `compilerOptions`, and the public `MDXRendererConfig` and `MDXRendererOptions` type exports are removed. Configure compiler options on `mdxPlugin()`; they are consumed by the MDX build plugin.

    The standalone MDX renderer now uses core's shared route renderer and its page-module and dependency hooks.

- [#701](https://github.com/ecopages/ecopages/pull/701) [`a0e4687`](https://github.com/ecopages/ecopages/commit/a0e468747450384bb62f552b0e819aaf6e782a4d) Thanks [@andeeplus](https://github.com/andeeplus)! - ### Breaking Changes

    React-specific renderer behavior now runs through `IntegrationRendererHooks`. Custom `ReactRenderer` subclasses that supplied rendering behavior through renderer overrides should move it to the `hooks` option, using `renderComponent`, `collectPageBrowserGraphContribution`, `normalizePageModule`, `documentContributions`, `documentAttributes`, or `buildIslandClientAssets` as applicable. A React renderer's custom hooks override the built-in React hooks with matching names.

    React now supplies its page payload, document contributions, shell composition, and grouped island assets through the shared Integration renderer hooks. React routes now follow core's route-parameter precedence.

- [#744](https://github.com/ecopages/ecopages/pull/744) [`a16f0e1`](https://github.com/ecopages/ecopages/commit/a16f0e1dcbc4e42dcb2ddaa2ac44a48f9ce2aa43) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** `AppRuntime.entrypointDependencyGraph` and `supportsSelectiveInvalidation()` are removed. The HMR manager now owns the dependency graph. Custom HMR contexts only need to expose `getDependencyEntrypoints()`; the manager records and clears dependency edges itself.

- [#476](https://github.com/ecopages/ecopages/pull/476) [`8e732e3`](https://github.com/ecopages/ecopages/commit/8e732e328ccba1b9595b9bd8cffce3bd88515a0a) Thanks [@andeeplus](https://github.com/andeeplus)! - Glob patterns in `additionalWatchPaths` now work in `ecopages dev`. A pattern such as `content/**/*.md` was never watched and never matched, so editing `content/blog/post.md` did not reload the page. Ecopages now watches the folder before the first wildcard (`content` here, or the project root for `**/*.config.ts`) and reloads only for files that match the pattern.

    Globs are anchored at the project root. `*.css` used to match any `.css` file and now matches only top-level files; write `**/*.css` to match at any depth. `*` and `**` skip names starting with a dot unless the pattern spells the dot, such as `.github/**/*.yml`. Only entries containing `*` are globs; to match a literal bracket inside a glob, write `[[]`.

    **Breaking:** A glob such as `*.css` no longer matches files in nested directories. Use `**/*.css` to include files at every depth.

- [#535](https://github.com/ecopages/ecopages/pull/535) [`3e5807e`](https://github.com/ecopages/ecopages/commit/3e5807e6c687cf3df90674b30c1a9bdbf3ce12a3) Thanks [@andeeplus](https://github.com/andeeplus)! - Island and lazy-entry browser modules for a Page are emitted together. Hydration scripts use the emitted URLs, so islands that import the same app module share one browser module instance.

- [#737](https://github.com/ecopages/ecopages/pull/737) [`830d848`](https://github.com/ecopages/ecopages/commit/830d84888431c7b56f020edfe1509698229bb6b8) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** `AppRuntime.moduleLoader.importModule()` no longer accepts `rootDir` or `buildExecutor`; imports always use the finalized app configuration and its build queue.

- [#707](https://github.com/ecopages/ecopages/pull/707) [`45ea9a1`](https://github.com/ecopages/ecopages/commit/45ea9a1e4b8dfaf37c85de8ded58c41dbeb0609b) Thanks [@andeeplus](https://github.com/andeeplus)! - Assemble one app runtime when a config is finalized. A config that skipped finalization has no runtime.

    **Breaking:** `RouteRendererFactory` now requires `runtime`. Import `requireAppRuntime` from `@ecopages/core/config/app-runtime` and pass `requireAppRuntime(appConfig)`.

- [#543](https://github.com/ecopages/ecopages/pull/543) [`342eb0b`](https://github.com/ecopages/ecopages/commit/342eb0bc56df6d0c49af2dee2298dee848639e09) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, routes listed in `devPrewarmPaths` and content collection `devPrewarm` render in the background. The server reports that it is listening without waiting for them, and Integration `setup()` now finishes before that message.

    When an app stops or a development server restarts, queued prewarm renders are skipped and any render in progress finishes first. Core then calls each Integration's `teardown()` and runs `setup()` again on the next start, so Lit workers no longer survive restarts. Integrations must keep `setup()` safe to run more than once.

    The content processor adds its collection pathnames to `devPrewarmPaths` in `setup()`, from the manifests it has just generated. An error reading a manifest there now fails startup, like any other `setup()` error, instead of being logged after the server is ready. Core renders the de-duplicated list in the background; a path that fails to render is skipped and logged at debug level.

    **Breaking:**

    - `devPrewarmBeforeReadyPaths` is removed; use `devPrewarmPaths`.
    - Content collection `devPrewarmReadiness` is removed; every declared path renders in the background.
    - `Processor.collectDevPrewarmPlan()` is removed. A Processor that owns pages to prewarm appends their pathnames to `this.context.config.devPrewarmPaths` from `setup()`; core renders that one list.

- [#504](https://github.com/ecopages/ecopages/pull/504) [`47f2b35`](https://github.com/ecopages/ecopages/commit/47f2b350e031f92c3afa4e134a807e5ccf6630b0) Thanks [@andeeplus](https://github.com/andeeplus)! - Builds call build plugin hooks only for modules they can match. The `onResolve` and `onLoad` filters of every build plugin, and the filters of source transforms, now reach the bundler as hook filters, so a module that no filter matches is resolved and loaded without calling into JavaScript.

    **Breaking:**

    - The bundler tests `onResolve` and `onLoad` filters against ids whose path separators are normalized to `/`, also on Windows. A filter that matches `\` separators no longer matches there; write `/` or `[\\/]`.
    - A build plugin must register its `onResolve`, `onLoad`, and `module` handlers before `setup` returns or its promise resolves. A later call throws, because the bundler reads hook filters before the build starts.

- [#653](https://github.com/ecopages/ecopages/pull/653) [`2937034`](https://github.com/ecopages/ecopages/commit/2937034542eda4ac6cb6055f992b0ecaeb786228) Thanks [@andeeplus](https://github.com/andeeplus)! - A failed build now throws one error that lists every log with its plugin, file, code frame and stack. The config bundle, the server entry, the unified pages graph, collection server modules, page module imports, the dev transform server, the HTML Page module scripts and page script bundles used to format failed logs in their own way, and some joined `log.message` and dropped the rest. Page script bundles used to hide a failed build behind a "No build output" error.

    **Breaking:** `build()` and `getTranspileOptions()` are removed from `@ecopages/core/build/build-adapter`, as is `getAppTranspileOptions()` and the `getTranspileOptions()` method of `BuildAdapter`. Run a build through the app's queue, `requireBuildQueue(appConfig).build(options)`, or call `buildOrThrow(appConfig, options, failure)` to get an error for a failed build. Browser defaults come from the request helpers.

- [#671](https://github.com/ecopages/ecopages/pull/671) [`caed6fe`](https://github.com/ecopages/ecopages/commit/caed6fea817ef0bebdd6ae9abb7b93f4ec7b94a7) Thanks [@andeeplus](https://github.com/andeeplus)! - `BuildResult` is a `BuildSuccess` or a `BuildFailure`. A successful build always has its outputs, warnings, loaded inputs, dependency graph, entry outputs and output graph, where they used to be optional, and a failed build has only its logs. Logs are `BuildLog`s rather than Rolldown's `RolldownLog`, and carry `message`, `code`, `plugin`, `hook`, `id`, `loc`, `frame` and `stack`.

    **Breaking:** code that reads `result.outputs` or `result.logs` without checking `result.success` first no longer type-checks, and a `BuildAdapter` or `BuildExecutor` of your own must return the new shapes. Rolldown's `binding`, `exporter`, `ids`, `meta`, `names`, `pluginCode`, `pos`, `reexporter`, `url` and `cause` are no longer copied onto a log.

- [#700](https://github.com/ecopages/ecopages/pull/700) [`d7c7b72`](https://github.com/ecopages/ecopages/commit/d7c7b721ff9e7961c302ac0019f31d643bb761fc) Thanks [@andeeplus](https://github.com/andeeplus)! - Add route lifecycle, per-render hook factories, and foreign-child normalization Integration hooks.

- [#529](https://github.com/ecopages/ecopages/pull/529) [`094a380`](https://github.com/ecopages/ecopages/commit/094a3805f1bf3ccb6d76e0de3831c7142ffe6b90) Thanks [@andeeplus](https://github.com/andeeplus)! - Build plugins can register source transforms through `EcoBuildPluginBuilder.transform`. The transform hook runs after a `load` plugin has supplied a module, so transformations still apply when a load plugin claims that file.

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

- [#601](https://github.com/ecopages/ecopages/pull/601) [`5ef3dfd`](https://github.com/ecopages/ecopages/commit/5ef3dfd5884b49fe36714822aa47b80b25770927) Thanks [@andeeplus](https://github.com/andeeplus)! - Build content collection server modules through the app's route-module build queue, and delete code only tests reached.

    Collection server builds now share the concurrency limit and in-flight deduplication of the app's other route-module builds instead of running on an unbounded standalone Rolldown adapter.

    **Breaking:** `@ecopages/core` removes the lazy `scripts-injector` wrapper that nothing emitted. The `ResolvedLazyScriptGroup` type and the `_resolvedLazyScripts` component config field are gone; lazy scripts load through the page-level injector map and each component's `data-eco-trigger` attribute, which is unchanged. Remove any reference to the type or the field.

    **Breaking (continued):** test-only members are gone from `@ecopages/core`. `AssetProcessingService` no longer has `clearCache()` or `getRegistry()` and `invalidateCacheForFile()` is private; the service already evicts assets when a build input changes. `PageCacheService` no longer has `generateCacheKey()`, `getDependencyIndex()` or `getStore()`. `ForeignSubtreeExecutionService` no longer has `createFailFastRuntime()`. `StaticSiteGenerator` no longer has `isRootDir()`. `@ecopages/core/diagnostics/request-pipeline-metrics` no longer exports `resetRequestPipelineMetrics`, `@ecopages/core/plugins/package-specifier` no longer exports `isSubpathOfPackageRoot`, and `@ecopages/core/route-renderer/page-loading/file-scoped-dependency-components` no longer exports `splitPageDependenciesResult`. A test that needs isolation should create a fresh app config or service per test instead of resetting shared state.

- [#641](https://github.com/ecopages/ecopages/pull/641) [`af9331a`](https://github.com/ecopages/ecopages/commit/af9331af8f4f8b8e398e72159bc6a117e98e6594) Thanks [@andeeplus](https://github.com/andeeplus)! - A build request is now identified by every build option except its plugins, so two requests that differ only in `runtimeOutdir` or `reportPackagesOutsideRoot` build separately instead of sharing one result. `EcoBuildPlugin` and `EcoSourceTransform` take an optional `cacheKey`. A factory that captures an option that changes its output sets it, as the `import.meta` transform does for its runtime directory, so plugins of one name built from different options stay apart. Plugins are identified by name, environments and `cacheKey`; the source of `setup` no longer is.

- [#721](https://github.com/ecopages/ecopages/pull/721) [`bad4aa8`](https://github.com/ecopages/ecopages/commit/bad4aa8afa086dfd4e3b3fce4ebc10f563c701d9) Thanks [@andeeplus](https://github.com/andeeplus)! - `createApp()` now returns the concrete `EcopagesApp`, which owns route registration and the Node HTTP server lifecycle. Command-line options are resolved once when the app is created. Concurrent startup and request-only calls share initialization, and `fetch()` after `stop()` initializes a fresh server adapter.

    ### Breaking Changes

    The exported `UniversalEcopagesApp` and `ResolvedEcopagesAppOptions` types have been removed. Use `EcopagesApp` and `EcopagesAppOptions` from `@ecopages/core/create-app`.

    The adapter internals `AbstractServerAdapter`, `ServerAdapterOptions`, `ServerAdapterResult`, and `NodeServerAdapterResult`, along with the `createAdapter()` facade, have been removed. Use `createApp()` for the supported application API. Custom `IHmrManager` implementations must implement `tryHandleDevClientRequest(request)` and return a response or `null`.

- [#747](https://github.com/ecopages/ecopages/pull/747) [`ac71172`](https://github.com/ecopages/ecopages/commit/ac71172a6b023740604add471a3828bb7debf072) Thanks [@andeeplus](https://github.com/andeeplus)! - Centralize asset processing state in `AssetProcessingService` and pass Integration ownership explicitly.

    **Breaking:** `AssetProcessingService.processDependencies()` now accepts the owning Integration object or `undefined` instead of a string processing key. Update callers to pass the Integration instance as the second argument, or pass `undefined` for app-wide processing.

- [#765](https://github.com/ecopages/ecopages/pull/765) [`a419298`](https://github.com/ecopages/ecopages/commit/a419298f811fa4402604aaa471587c43c03f6c94) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** Core now publishes role-based entries only. Imports below must move to their listed entry. The source transform in `packages/codemod` rewrites imports whose requested names exist in the destination entry and reports unresolved names for manual migration. `@ecopages/codemod` is an internal workspace package and is not published to npm; see its README for how to run it from the Ecopages repository.

    - `@ecopages/core/assets/hashed-browser-asset` -> `@ecopages/core/processor`
    - `@ecopages/core/build/browser-runtime-manifest` -> `@ecopages/core/build`
    - `@ecopages/core/build/browser-runtime-plugin` -> `@ecopages/core/build`
    - `@ecopages/core/build/build-adapter` -> `@ecopages/core/build`
    - `@ecopages/core/build/build-queue` -> `@ecopages/core/build`
    - `@ecopages/core/build/contracts/content-virtual-modules` -> `@ecopages/core/build/contracts`
    - `@ecopages/core/build/contracts/server-only-specifier` -> `@ecopages/core/build/contracts`
    - `@ecopages/core/build/jsx-ownership-plugins` -> `@ecopages/core/build`
    - `@ecopages/core/build/lit-static-render-worker-context` -> `@ecopages/core/build`
    - `@ecopages/core/build/server-module` -> `@ecopages/core/build`
    - `@ecopages/core/cache` -> `@ecopages/core/build`
    - `@ecopages/core/client/navigation-scripts` -> `@ecopages/core/client`
    - `@ecopages/core/client/scroll` -> `@ecopages/core/client`
    - `@ecopages/core/client/view-transitions` -> `@ecopages/core/client`
    - `@ecopages/core/config/app-runtime` -> `@ecopages/core/integration`
    - `@ecopages/core/constants` -> `@ecopages/core/build`
    - `@ecopages/core/dev-toolbar/build-error-contract` -> `@ecopages/core/client`
    - `@ecopages/core/dev-toolbar/define-dev-tool` -> `@ecopages/core/client`
    - `@ecopages/core/dev-toolbar/dev-toolbar-manifest-contract` -> `@ecopages/core/client`
    - `@ecopages/core/dev/development-restart` -> `@ecopages/core/build`
    - `@ecopages/core/dev/transform-server` -> `@ecopages/core/integration`
    - `@ecopages/core/diagnostics/request-pipeline-metrics` -> `@ecopages/core/build`
    - `@ecopages/core/eco/page-layout-normalization` -> `@ecopages/core/client`
    - `@ecopages/core/hash` -> `@ecopages/core/build`
    - `@ecopages/core/hmr/hmr-entrypoint-output` -> `@ecopages/core/integration`
    - `@ecopages/core/hmr/hmr-registered-entrypoints-context` -> `@ecopages/core/integration`
    - `@ecopages/core/hmr/hmr-strategy` -> `@ecopages/core/integration`
    - `@ecopages/core/internal/finalize-config` -> `@ecopages/core/config`
    - `@ecopages/core/plugins/define-integration` -> `@ecopages/core/integration`
    - `@ecopages/core/plugins/integration-plugin` -> `@ecopages/core/integration`
    - `@ecopages/core/plugins/jsx-import-source.utils` -> `@ecopages/core/integration`
    - `@ecopages/core/plugins/package-specifier` -> `@ecopages/core/build`
    - `@ecopages/core/plugins/processor` -> `@ecopages/core/processor`
    - `@ecopages/core/plugins/tsconfig-import-resolver` -> `@ecopages/core/build`
    - `@ecopages/core/route-renderer/orchestration/custom-element-scripts/custom-element-script-preloader` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/custom-element-scripts/custom-element-server-module-importer` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/custom-element-scripts/custom-element-ssr-preload-entrypoint` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/document-shell/document-shell-render.service` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/document-shell/layout-shell-props.service` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/foreign-child/component-render-context` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/foreign-child/foreign-subtree-execution.service` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/integration-renderer` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/page-browser-graph/page-browser-graph-merge.utils` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/orchestration/string-markup-renderer` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/page-loading/file-scoped-dependency-components` -> `@ecopages/core/integration`
    - `@ecopages/core/route-renderer/route-renderer` -> `@ecopages/core/integration`
    - `@ecopages/core/router/link-intent` -> `@ecopages/core/client`
    - `@ecopages/core/router/link-navigation-policy` -> `@ecopages/core/client`
    - `@ecopages/core/router/navigation-coordinator` -> `@ecopages/core/client`
    - `@ecopages/core/router/navigation-lifecycle` -> `@ecopages/core/client`
    - `@ecopages/core/router/navigation-pipeline` -> `@ecopages/core/client`
    - `@ecopages/core/services/asset-processing-service` -> `@ecopages/core/integration`
    - `@ecopages/core/utils/path-containment` -> `@ecopages/core/build`
    - `@ecopages/core/utils/resolve-entry-file` -> `@ecopages/core/build`

- [#602](https://github.com/ecopages/ecopages/pull/602) [`9c3ecf5`](https://github.com/ecopages/ecopages/commit/9c3ecf571740c4e15e2c247c899daee18fdfa0ff) Thanks [@andeeplus](https://github.com/andeeplus)! - Production builds no longer carry the incremental build cache. Every build runs in a fresh process, so no cached output, fingerprint, or core version check could match; `ecopages build` already emptied `dist` and rendered every page from source. The build now says so in code: it empties `dist` without consulting a manifest, no longer writes or reads `.build-cache.json`, and the unified pages graph and route-module transpile cache stay in memory for the current process. `ECOPAGES_UNIFIED_PAGES_GRAPH=0` still turns the unified graph off; `=1` never changed anything and is no longer read.

    **Breaking:**

    - `StaticExportContext` no longer has `preserveExportDirectory`, which was always `false`. Integrations that read it in `staticExport` or `afterStaticExport` should drop the check.

- [#536](https://github.com/ecopages/ecopages/pull/536) [`5dd032d`](https://github.com/ecopages/ecopages/commit/5dd032d588338cca493b55b55b4612c362f5139a) Thanks [@andeeplus](https://github.com/andeeplus)! - Development file edits now share one debounce window. The watcher marks server modules, Page Browser Graphs, HTML cache entries, and route-module records dirty and notifies the browser once; unopened Pages rebuild on the next request.

- [#584](https://github.com/ecopages/ecopages/pull/584) [`78f326c`](https://github.com/ecopages/ecopages/commit/78f326cf944968772d9128b1769b30f10dc648d3) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` runs the bundle that `ecopages build` wrote, whatever `distDir` the app sets, and the production server caches only content-hashed assets as `immutable`.

    **Breaking:** `ecopages start` no longer assumes `dist`. It runs the only directory one level below the project root that holds `.server/manifest.json` (dot-prefixed directories count; symlinked and nested outputs such as `out/web` do not), fails with the candidates listed when several exist, and fails with "run `ecopages build`" when none does. Pass `--dist-dir <dir>` to choose one, which an app that builds several outputs, such as `dist-<scope>`, has to do. A server bundle without a manifest is no longer started, and `resolveProductionServerEntry`, `assertProductionConfigIdentity` and `resolveEmittedEcoConfigPath` from `@ecopages/core/config` now require the `distDir` instead of defaulting to `dist`. Rebuild with `ecopages build` after upgrading.

    **Breaking:** Static files are no longer marked `immutable` because their name looks hashed. Only outputs that the build recorded as content-hashed are, which now includes Rolldown chunks whose hash contains `-`; exported `.html` pages and every other file, such as `public` files, are revalidated with an `ETag`. `isContentHashedAssetFilename` is removed from `@ecopages/core/assets/hashed-browser-asset`; there is no filename-based replacement, because a name cannot tell a content hash from a word.

    **Breaking:** The runtime file server and the Node preview share one response policy. Both answer `If-None-Match` with `304`, gzip responses included, and both send a gzip variant only to a client whose `Accept-Encoding` allows it, with `Vary: Accept-Encoding`; the runtime server used to send it unconditionally. In `ecopages dev`, static non-HTML files are sent with `Cache-Control: no-cache`.

    **Breaking:** The page cache stays off in `ecopages dev` unless `cache.enabled: true` is set, as `CacheConfig.enabled` documents. It was on by default in watch mode. Set `cache.enabled: true` to keep the old behavior.

    Dev vendor bundles are built in memory on the first request of each dev process and are no longer written under `dist/assets/vendors` or reused from an earlier process, so a transitive dependency update or a Core upgrade is picked up by restarting `ecopages dev`. The caching guide now lists the `static` page-cache strategy as `public, max-age=0, must-revalidate`, which is what it always sent.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`30f0640`](https://github.com/ecopages/ecopages/commit/30f0640d1cfe62171bef49a2fd7573ba8fa535c7) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `ecopages types`. It loads `eco.config.ts` (or `--config`), which makes processors write the types for virtual modules such as `ecopages:images` and `ecopages:content/*`, then exits; the app entry does not run. Run it before `tsc` on a fresh checkout or in CI, where those types do not exist yet: `"typecheck": "ecopages types && tsc --noEmit"`. The official templates now ship that script.

- [#609](https://github.com/ecopages/ecopages/pull/609) [`4f6b4e9`](https://github.com/ecopages/ecopages/commit/4f6b4e9a82432e3c842d3dbecf2a0a58213d5b0c) Thanks [@andeeplus](https://github.com/andeeplus)! - A full explicit view renders through the same route pipeline as a filesystem Page.

    **Breaking:** `renderToResponse` is removed. `ctx.render`, `ctx.renderServerModule`, explicit static routes, static export, and registered error pages call `renderExplicitView`, which runs a full view through the route pipeline. A full view receives every layout, default metadata, robots meta, and its own page client plan. The props passed to the render are the view's final props: they are available to its `metadata`, and the render does not run the view's `staticProps` (explicit static routes and static export run it once, with the route's params, before rendering). `ctx.render`, `ctx.renderServerModule` and `ctx.renderPartial` forward the handler's request locals, route params and query, so a view can read them and its `metadata` receives the params. Static export reuses the metadata of the render for the sitemap instead of calling `metadata` again. A partial render stays on the component path. Static export planning resolves the renderer without calling `staticProps`.

    Island entries are components whose Integration differs from their parent's. The Html shell is not an island.

- [#691](https://github.com/ecopages/ecopages/pull/691) [`fee1c6d`](https://github.com/ecopages/ecopages/commit/fee1c6d03e3816ff5b83d6348f3611393325d3a7) Thanks [@andeeplus](https://github.com/andeeplus)! - Source transforms are build plugins. The `sourceTransforms` config option, `EcoSourceTransform` and the `@ecopages/core/plugins/source-transform` entrypoint are gone; a transform is an `EcoBuildPlugin` that registers `build.transform({ filter }, callback)`. Component identity attribution and the `import.meta` rewrite are core's own plugins, added to every build request after all contributed plugins.

    **Breaking:**

    - Remove `sourceTransforms` from `defineConfig()`. Rewrite each entry as a plugin and register it in `loaders`: `{ name, setup(build) { build.transform({ filter }, (code, id) => ...) } }`. The callback returns the rewritten source, `{ code, map? }` or `undefined`, as before, but receives the module id with any query or hash still attached.
    - `enforce: 'pre' | 'post'` is gone. Transforms run in plugin order: loaders, then processors, then integrations, in the order each declares them. Core's own transforms run after all of them, so a user transform can no longer run after component identity attribution; one that used `enforce: 'pre'` or the default keeps its place before it.
    - `EcoSourceTransform`, `EcoSourceTransformResult`, `createEcoComponentMetaTransform` and `EcoPagesAppConfig.sourceTransforms` are removed from `@ecopages/core`.

- [#705](https://github.com/ecopages/ecopages/pull/705) [`4ddc338`](https://github.com/ecopages/ecopages/commit/4ddc338513a03f076ba3705cfa83813ea74d4b9d) Thanks [@andeeplus](https://github.com/andeeplus)! - Path invalidation now clears every query and development runtime variant for a pathname.

    **Breaking:** Custom `CacheStore` implementations must return keys evicted by `set()` and keys removed by `invalidateByTags()` and `invalidateByPaths()`, instead of returning nothing or a count. Return every removed key, or an empty array when none were removed, so the page cache can keep its dependency tracking in sync.

- [#699](https://github.com/ecopages/ecopages/pull/699) [`09d8c85`](https://github.com/ecopages/ecopages/commit/09d8c85c73877b010cf5626133cff8ec756dc703) Thanks [@andeeplus](https://github.com/andeeplus)! - Add component dependency and path resolution helpers to Integration renderer hooks; migrate Lit rendering to the hook factory.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`a055062`](https://github.com/ecopages/ecopages/commit/a0550627a2ed1cf0a8020f9bc2fb1f33f780410f) Thanks [@andeeplus](https://github.com/andeeplus)! - An HTML Page `<script src>` without `type="module"` is compiled on its own as a classic script, whether it is JavaScript or TypeScript: types are stripped, `this` stays the global object, its top-level functions stay global, and in production it is minified without renaming them. Any `tsconfig.json` is ignored, so the output depends on the file alone. A classic script that is JSX (`.jsx` or `.tsx`), uses `import`, `export`, `import.meta` or `import x = require()`, imports a relative file with `import()`, has a top-level `await`, or needs a compile helper such as one for a decorator is an error asking for `type="module"`, instead of failing in the browser.

    Script assets accept `classic: true`, which compiles the file as a classic script instead of bundling it. HTML Pages set it for these classic scripts.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`e702d0e`](https://github.com/ecopages/ecopages/commit/e702d0ebd02396706355531fd275e6b4cf8b4dab) Thanks [@andeeplus](https://github.com/andeeplus)! - HTML Pages derive their social tags: a Page that sets a `<title>` or description gets matching `og:title`, `og:description`, `twitter:title`, and `twitter:description` tags, which replace the shell's tags in place or are added to `<head>`. A tag the Page writes itself wins, whether it uses `name` or `property`, and a shell tag written either way is replaced in place.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`57933f0`](https://github.com/ecopages/ecopages/commit/57933f0b58f5b6a454584cc61df6c5cff4ebbfc0) Thanks [@andeeplus](https://github.com/andeeplus)! - Add HTML Pages: a plain `.html` file under `src/pages/` is a Filesystem Route that needs no Integration or option in your config. A Page can be a body fragment, a `<head>` plus body markup, or a complete document; without a `<head>`, its leading `<title>`, `<meta>`, `<link>` and similar tags form the head, as in a browser. It renders inside the app's `src/includes/html.*`, which can now also be plain HTML (`html.html` with one `<!-- eco:children -->` marker), or a built-in shell when there is none. Page `<title>`, `<base>`, canonical, and keyed `<meta>` tags replace the shell's in place, `<html>` and `<body>` attributes merge, and local stylesheets, `<style>` blocks, and scripts are processed and emitted where they were written; the module scripts of all Pages and the shell are built together, so a module they share runs once, also across browser-router navigations. A stylesheet must be linked with `<link rel="stylesheet">`: a module script that imports one, as in `import './styles.css'`, makes its Page fail to render with an error naming the HTML file and the stylesheet. A `<link rel="preload">` or `<link rel="modulepreload">` for a stylesheet or script the Page or its shell processes points at its output, and an inline `<script type="module">` that imports a relative path is an error naming the HTML file. `404.html` and `500.html` work as error pages, and Page head tags feed page metadata and the Sitemap.

    **Breaking:**

    - Every app now routes `.html` files under `src/pages/`, which core previously ignored. An existing `.html` file there becomes a Page; move it out of `src/pages/` (to `src/public/` to serve it as written).
    - Route discovery fails when two Page files produce the same route, such as `about.tsx` next to `about/index.tsx`, instead of letting discovery order pick one. Delete or rename one of the files. Dynamic `.html` filenames such as `[slug].html` are also rejected.
    - `.html` now counts for semantic templates, so `src/includes/html.html` next to `html.tsx`, or `src/pages/404.html` next to `404.tsx`, fails with "Multiple … templates found". Keep one of each.

    For integration and processor authors: a file script asset with `bundle: false` is now copied as written in development too, matching production, instead of being built by the HMR entrypoint server. Content stylesheet assets accept `processingOrigin`, the path processors receive for inline CSS.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`d252a24`](https://github.com/ecopages/ecopages/commit/d252a24b2c7003d305bfeae09181e6f5ee0b6657) Thanks [@andeeplus](https://github.com/andeeplus)! - Integrations can compile their own Page files and opt out of Params. `IntegrationPlugin.compilePageModule(filePath, appConfig)` returns a Page module, or a promise of one, for every file of the Integration that core loads, without the bundler, and an Integration that overrides `acceptsParams` with `false` makes route discovery reject the `[param]` and `[...param]` filenames it owns. A user Integration that registers a longer extension than `.html`, such as `.page.html`, keeps its own files.

    Core now matches a file to its Integration and its route path by the longest registered extension the file name ends with:

    - A static export includes Pages whose file name contains a dot, such as `release.notes.tsx` (route `/release.notes`). Before, rendering them failed with "No integration plugin found". The dev server does not serve these routes yet.
    - `about.kita.tsx` gets the route `/about` in any Integration order, and `notes.mdx` no longer becomes `/notesx` when `.md` is registered before `.mdx`.
    - A `.kita.tsx` or `.lit.tsx` Page whose Integration is not registered now renders with the Integration that owns `.tsx`, at a dotted route such as `/about.kita`, instead of failing with "No integration plugin found". Like other dotted routes, the dev server does not serve it yet.
    - A project inside a directory with brackets in its name, such as `/work/[client]/site`, no longer has every route treated as dynamic.

- [#478](https://github.com/ecopages/ecopages/pull/478) [`e749563`](https://github.com/ecopages/ecopages/commit/e749563892ca1b3c9a7cce6b968a35e0fe895fd0) Thanks [@andeeplus](https://github.com/andeeplus)! - Mark a component as an island only when it ships its own client script, excluding the scripts of Foreign Children (components of another integration nested inside it, whether declared in `dependencies.components` or rendered inside it). A Lit, Ecopages JSX, KitaJS, MDX or HTML component without scripts that wraps an island of another integration no longer gets `data-eco-component-id` or `data-eco-island-integration` on its root. The Page still receives every script.

    **Breaking:** `finalizeIslandComponentRender()` takes a required third argument. Custom integrations must pass the component's own assets, excluding those of Foreign Children, separately from the merged `assets` of the render result.

- [#615](https://github.com/ecopages/ecopages/pull/615) [`0a2c938`](https://github.com/ecopages/ecopages/commit/0a2c938528e09f0d4980646fedd40c1058a4d067) Thanks [@andeeplus](https://github.com/andeeplus)! - Browser-router always morphs the incoming body so persisted nodes stay connected and keep their scroll and lifecycle state when their ancestor structure remains compatible, including when View Transitions are disabled or rerun scripts are present. Rerun scripts refresh matching non-persisted nodes so event handlers do not stack. This is a breaking change: the core navigation-pipeline result no longer exposes a body-swap strategy, and the public browser-router `DomSwapper` no longer has a replacement method. Custom runtimes must choose their own body-swap behavior, and browser-router users should use `morphBody`.

- [#714](https://github.com/ecopages/ecopages/pull/714) [`71b5426`](https://github.com/ecopages/ecopages/commit/71b5426c5e818f68a1335efd632df3e239419682) Thanks [@andeeplus](https://github.com/andeeplus)! - Static production export builds page scripts, React island hydration entries, lazy entries, and HTML shell module scripts in compatible app-wide browser build groups. Entries in a group can share browser chunks when code splitting is enabled. Entry-specific plugins can join a group with a `bundleGroupKey` while keeping their per-entry configuration.

- [#572](https://github.com/ecopages/ecopages/pull/572) [`4ff37bf`](https://github.com/ecopages/ecopages/commit/4ff37bf7f15afef272367656d5badbdda3307327) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** `ProcessorWatchConfig` replaces `onCreate`, `onChange`, and `onDelete` with one `onChanges` callback. This lets processors rebuild once for a debounce batch instead of once per file. Migrate by implementing `onChanges({ created, changed, deleted, bridge })`; each path array contains the absolute paths for that event kind. The type `ProcessorWatchContext` is replaced by `ProcessorWatchChanges`. Watch extensions still select notifications, and capabilities still declare asset ownership.

- [#614](https://github.com/ecopages/ecopages/pull/614) [`4abe50a`](https://github.com/ecopages/ecopages/commit/4abe50a1fb6511f15cfb980742ce6fc366c457c1) Thanks [@andeeplus](https://github.com/andeeplus)! - Dispatch every HMR-eligible file in a save batch through one call, so strategies can preserve client state when the changes support it. A batch hot-updates every island it touches instead of reloading, and an edit to an include file or an explicit view now refreshes the page in place when the navigation runtime is available instead of reloading it. A file that fails to process no longer drops the rest of its batch.

    **Breaking:** `HmrManager.handleFileChanges(paths, options)` is now required. A custom HMR manager must implement it; the watcher no longer falls back to calling `handleFileChange` once per file.

- [#730](https://github.com/ecopages/ecopages/pull/730) [`b84c5b9`](https://github.com/ecopages/ecopages/commit/b84c5b930f36067a4af6f3d0eb71230443aa502b) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** A declared API body schema now validates `undefined` when the request has no body and no `Content-Type`, or when a supported JSON or plain text body is empty. Required schemas answer HTTP 400; mark a schema optional, such as with `.optional()`, when the route accepts a missing body. Unsupported content types and nonempty bodies without a `Content-Type` answer HTTP 415.

- [#710](https://github.com/ecopages/ecopages/pull/710) [`5aea490`](https://github.com/ecopages/ecopages/commit/5aea490205077855b55bb8fdaf2945ff8adc433c) Thanks [@andeeplus](https://github.com/andeeplus)! - Move build-side per-app state (build adapter, sealed build manifest, build queue, build-input dependency index, unified pages graph manifest, route-module build caches, and collection server build artifacts) onto `AppRuntime`, and remove fallback adapter and manifest creation when a config has not been assembled.

    **Breaking:** `getAppBuildOwnership`, `getAppBuildAdapter`, `setAppBuildAdapter`, `getAppBuildManifest`, and `setAppBuildManifest` are removed from `@ecopages/core/build/build-adapter`, and `getBuildQueue` is removed from `@ecopages/core/build/build-queue`. Read `buildAdapter`, `buildManifest`, and `buildQueue` from `requireAppRuntime(appConfig)` (or `requireBuildQueue(appConfig)`), and pass a finalized `EcoPagesAppConfig` to build services.

- [#711](https://github.com/ecopages/ecopages/pull/711) [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863) Thanks [@andeeplus](https://github.com/andeeplus)! - Move render and development per-app state (Page Browser Graph session, page cache, server invalidation state, entrypoint dependency graph, module loader, integration activation map, runtime asset preparation state, HTML Page module-script state, and registered script entrypoint change handlers) onto `AppRuntime`, delete the remaining per-config `WeakMap`/`WeakSet` stores and `getApp*`/`setApp*`/`registerApp*` accessors, and remove `runtime` from `EcoPagesAppConfig`.

    **Breaking:** `EcoPagesAppConfig.runtime` is removed. Read and update per-app runtime state through `requireAppRuntime(appConfig)` from `@ecopages/core/config/app-runtime`, and pass a finalized `EcoPagesAppConfig` to core render, cache, and development services.

- [#586](https://github.com/ecopages/ecopages/pull/586) [`f88f71a`](https://github.com/ecopages/ecopages/commit/f88f71a597dfb825ebea89e1bf9d8c02f98440da) Thanks [@andeeplus](https://github.com/andeeplus)! - Unify browser and React navigation through core's shared commit pipeline and fix toolbar navigation-owner telemetry.

    **Breaking:** `@ecopages/browser-router` no longer exports `ViewTransitionManager`; import `runNavigationViewTransition` from `@ecopages/core/router/navigation-pipeline` or use `commitNavigationPage`. `@ecopages/react-router` no longer exports `morphHead`; use `commitNavigationPage` with the React render as its `swap` callback, or `prepareNavigationHead` when staged head work is needed. In `@ecopages/core`, `dispatchAfterSwap` and `schedulePageLoad` are no longer exported; use `completeNavigationLifecycle` to emit both post-swap events. `documentHasNamedViewTransitions` is now private; use `navigationHasNamedViewTransitions`. The script barrel no longer re-exports low-level rerun queue and registry operations; use the navigation pipeline's script activation APIs. These operations are owned by the shared pipeline so custom runtimes should use `@ecopages/core/router/navigation-pipeline` for document commits and listen to lifecycle events rather than dispatching or scheduling individual signals.

    **Breaking (continued):** `@ecopages/browser-router`'s `DomSwapper` no longer has `morphHead`, `preloadStylesheets` or `flushScripts`; head work and script activation belong to the shared pipeline. `PrefetchOptions` requires `reloadAttribute`. `@ecopages/core/router/link-navigation-policy` no longer exports `assertHtmlPageResponse`: navigation accepts only `text/html` and `application/xhtml+xml` responses, so a server or test harness must send one of those types. Head reconciliation is now the same for both routers: after a navigation, head elements that the incoming page lacks are removed unless they carry the persist attribute, so elements injected into the head at runtime should carry it. The React router also activates head scripts that the incoming page adds.

- [#574](https://github.com/ecopages/ecopages/pull/574) [`8abf88a`](https://github.com/ecopages/ecopages/commit/8abf88a25e3b8ca1a24f36864cc9ac7b1f980f33) Thanks [@andeeplus](https://github.com/andeeplus)! - File system calls and content hashes use the Node implementation on every runtime. A path now has one component id on Node and on Bun.

    **Breaking:**

    - `BunFileSystem`, `bunFs`, and the `@ecopages/file-system/bun` export are removed. `fileSystem` is `NodeFileSystem`.
    - `rapidhash` no longer calls `Bun.hash`. It uses the SHA-256 prefix on every runtime, so ids generated on Bun change.

- Core owns the shared Integration render pipeline and exposes optional renderer hooks.

    ### Breaking Changes

    `RouteRenderOrchestratorAdapter` and `IntegrationRenderer.createRouteRenderOrchestratorAdapter()` are removed. The route orchestrator calls the Integration renderer directly; HTML Pages now use `finalizeDocument()` for post-transform head reconciliation. `ForeignSubtreeExecutionService` and `ForeignSubtreeRenderPayload` are removed. Import `createQueuedRuntime()`, `executeComponentRender()`, `resolveQueuedHtml()`, and `resolveQueuedTokens()` from the foreign-child execution module, and pass `ComponentRenderResult` directly.

    To configure renderer behavior without a subclass, use `createIntegrationRenderer()` and map the former extension points to hooks: `renderComponent`, `composeChildren`, `normalizePageModule`, `collectPageBrowserGraphContribution`, `documentContributions`, `documentAttributes`, `buildIslandClientAssets`, `beforeRender`, and `transformDocumentHtml`. A custom queued renderer can also provide `renderQueuedChildren`.

    Components whose `config.integration` override differs from their file identity now render and hydrate under that override consistently.

- [#647](https://github.com/ecopages/ecopages/pull/647) [`e65a3b3`](https://github.com/ecopages/ecopages/commit/e65a3b34a6d33c453d924e0a0d2114f4f6d30e2d) Thanks [@andeeplus](https://github.com/andeeplus)! - Every build the app's own build pipeline runs goes through one queue with three lanes: `build` (all cores but one), `hmr` (at most three) and `nested` (for a build that a running build waits for, such as a content collection bundle requested from a plugin hook, so it cannot wait for a slot its parent holds). A build the app does not own, such as the React hydration script compiler's, and a page module import with no app config, stay outside it. A build identical to one that is queued or running is shared, and so is a finished one within the same request, so the per-request build cache and the separate in-flight wrapper are gone. Server-entry builds use the `build` lane instead of running alone.

    **Breaking:** `@ecopages/core/build/build-runtime` is now `@ecopages/core/build/build-queue`. `installBuildRuntime` and `requireBuildRuntime` become `installBuildQueue` and `requireBuildQueue`, `appConfig.runtime.buildRuntime` becomes `appConfig.runtime.buildQueue`, `getProfile(...)` is replaced by `buildQueue.build(options, 'build' | 'hmr' | 'nested')`, and `disposeAppBuildRuntime` is removed because the queue holds nothing to release. `BrowserBundleOptions.executor` is removed; the lane follows the bundle's `profile`.

- [#655](https://github.com/ecopages/ecopages/pull/655) [`77895ca`](https://github.com/ecopages/ecopages/commit/77895cafb53c09afd8cbf710d3f8301d563dac28) Thanks [@andeeplus](https://github.com/andeeplus)! - The HMR client and the Dev Toolbar client now share one bundling, serving and HTML injection mechanism, and the server adapter asks the HMR manager whether to load them instead of reading the watch option itself.

    **Breaking:** `IHmrManager` has a new required method, `injectDevClientRuntimes(response)`. A custom manager must implement it: return the HTML response with a `<script type="module">import '<url>';</script>` for each client runtime that was built added before `</html>`, and return the response unchanged while `isEnabled()` is false. The server adapter injects dev client runtimes only when `isEnabled()` is true, so a manager that reports disabled receives no injection calls. Managers extending the core `SharedHmrManager` need no change.

    The Dev Toolbar now loads only while HMR is enabled. When the HMR runtime fails to bundle, the Node runtime disables HMR for the session and the Dev Toolbar is no longer loaded either, where before the page kept the toolbar. A toolbar that cannot be bundled still leaves HMR on.

- [#685](https://github.com/ecopages/ecopages/pull/685) [`e35d1f0`](https://github.com/ecopages/ecopages/commit/e35d1f066fea947cc58412f6e3c1b3b1a8b2da1d) Thanks [@andeeplus](https://github.com/andeeplus)! - One rule names the Integration that owns a Component: the `integration` override on its config, then the Integration of the file that created it, then its parent's. It is the new `getComponentOwner(component, inheritedOwner?)` export, and render routing, the component graph walk, the page client plan, dependency collection, the explicit view lookup, custom-element script preloading and the React renderer all use it.

    **Breaking:** `composeDocumentShell` and `renderPageDocumentShell` take the `integrationName` of the Integration rendering the shell. A shell component that names no owner reports that Integration instead of `'ecopages'`.

- [#688](https://github.com/ecopages/ecopages/pull/688) [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d) Thanks [@andeeplus](https://github.com/andeeplus)! - Plugins and Processors have one build phase. Core reads each `plugins(app)` once while finalizing the config and runs nothing else of a Processor there, so a Processor whose `setup()` fails no longer fails config loading, and collection generation, image syncing and PostCSS config loading no longer run during finalization.

    The content processor generates its collection modules in `setup()`, and a build that resolves a collection before then waits for the same generation. PostCSS loads its plugin list on the first stylesheet transform. `ecopages build` and `ecopages preview` now empty `dist/` and set Processors up before the router reads any Page, so a dynamic Page's `getStaticPaths()` can read what a Processor generates in `setup()`. The image processor restores and optimizes images in `setup()` and no longer has a Lit worker guard, because core already skips Processor setup in the Lit worker.

    **Breaking:**

    - `Processor.prepareBuildContributions()` and `IntegrationPlugin.prepareBuildContributions()` are gone. Move the work that reads or writes files into `setup()`, and the plugin list into `plugins(app)`. When a build can run before `setup()`, start the work from the plugin's own callback and share one promise between callers.
    - `plugins` is a method, `plugins(app: EcoPagesAppConfig): EcoBuildPlugin[]`, on `Processor` and `IntegrationPlugin`, no longer a getter or a field. Change `get plugins() { return [...] }` and `plugins = [...]` to `override plugins(app) { return [...] }`. It must not do I/O, and `Processor` no longer requires subclasses to declare it: the default returns no plugins.
    - `ecopages types` now sets the Processors up, because they write their virtual-module types in `setup()`. Image optimization and the first PostCSS pass run as part of it.
    - `PostCssProcessorPlugin.processSync()` is gone. It had no callers and ran no PostCSS plugin until a `transformStylesheet()` call had loaded them; use `transformStylesheet()`.
    - `sealAppBuildManifest()` is synchronous.

- [#681](https://github.com/ecopages/ecopages/pull/681) [`0a925b0`](https://github.com/ecopages/ecopages/commit/0a925b0255c714218af27fa60aaefd0bc5f178a4) Thanks [@andeeplus](https://github.com/andeeplus)! - Every render of an Integration uses one renderer: routes, handler renders and foreign children of other Integrations. A handler that calls `ctx.render`, `ctx.renderPartial` or `ctx.renderServerModule` no longer builds a renderer, its services and its runtime module lookups on each request.

    **Breaking:** `IntegrationPlugin.initializeRenderer()` is called when the Integration has no renderer yet, and again after its app config, runtime origin or HMR manager changes, not once per render. `IntegrationPlugin.setConfig()` with the config the Integration already has changes nothing; core reaches the renderer through the new `IntegrationPlugin.getRenderer()`. A custom Integration whose renderer keeps per-render fields must move that state into the render, because renders now share the instance and overlap.

- [#711](https://github.com/ecopages/ecopages/pull/711) [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863) Thanks [@andeeplus](https://github.com/andeeplus)! - Read runtime `origin` and `hmr` directly from `AppRuntime`, remove `RouteRendererFactory.setRuntimeOrigin()`, `IntegrationPlugin.setRuntimeOrigin()`, and mutable `runtimeOrigin` copies across adapters, route renderers, and integrations, and register script-entrypoint change handlers on the per-session HMR manager (`IHmrManager.onScriptEntrypointChanged`) instead of `AppRuntime`.

    **Breaking:** `IntegrationPlugin.setRuntimeOrigin()`, `IntegrationPlugin.runtimeOrigin`, `RouteRendererFactory.setRuntimeOrigin()`, `RouteRendererFactory.runtimeOrigin`, `IntegrationRendererOptions.runtimeOrigin`, the `runtimeOrigin` constructor option on `RouteRendererFactory`, `ServerAdapterOptions`, `NodeServerAdapterParams`, and `ServerStaticBuilderParams`, and `AppRuntime.registeredScriptEntrypointChangeHandlers` are removed. Read and update the active origin through `requireAppRuntime(appConfig).origin`, read the active HMR manager from `requireAppRuntime(appConfig).hmr`, and register script-entrypoint change handlers via `hmrManager.onScriptEntrypointChanged(handler)`.

- [#693](https://github.com/ecopages/ecopages/pull/693) [`718bbfe`](https://github.com/ecopages/ecopages/commit/718bbfeafc24d7532328ff0fc36bdf838afe4d8f) Thanks [@andeeplus](https://github.com/andeeplus)! - ### Breaking Changes

    `HtmlTransformerService` no longer stores queued dependencies. Subclasses that used `setProcessedDependencies()`, `setPagePackage()`, `getProcessedDependencies()`, or `getPagePackage()` must keep render state themselves and pass it to `transform(response, { pagePackage, contributions })`. Replace `transformHtml(html, contributions, pagePackage)` calls with `injectPageAssets(html, { pagePackage, contributions })`. The second argument to `transform()` is now a `PageAssetInjection` object instead of the contributions array.

    Pages of one integration can render at the same time because each render keeps its own async context, assets, and foreign-renderer cache.

    Route params and query remain authoritative over extra page props. Disabling Page Browser Graph caching for one render also bypasses both cached records and in-flight graph builds.

    Page-owned stylesheet and module-script bundles preserve declaration order around files that use custom attributes.

    Each Integration now lazily owns one renderer shared by route renders, explicit views, and foreign-child handoffs.

    Static export uses the metadata returned by each rendered route for sitemap eligibility instead of loading the page again.

- [#689](https://github.com/ecopages/ecopages/pull/689) [`e2b207c`](https://github.com/ecopages/ecopages/commit/e2b207c55ac975757ef1873dc2b096890f9898fc) Thanks [@andeeplus](https://github.com/andeeplus)! - Core no longer tells Processors to drop compiled server artifacts. The content processor compares the app module loader's development generation with the one its compiled collection bundle was built at, and rebuilds the bundle on the next request after any server source edit, such as a component an entry imports.

    **Breaking:**

    - `Processor.invalidateServerArtifacts()` is gone, and `DevelopmentInvalidationService.invalidateServerModules()` no longer calls it. A Processor that keeps compiled server output outside the route-module graph reads `appConfig.runtime.appModuleLoader.getDevelopmentGeneration()`, which advances on every server source edit, and rebuilds when it differs from the generation the output was built at.

- [#676](https://github.com/ecopages/ecopages/pull/676) [`cf63e63`](https://github.com/ecopages/ecopages/commit/cf63e63f98ea8bbc2f98a1eed7f02b6ecee3798c) Thanks [@andeeplus](https://github.com/andeeplus)! - Processors transform stylesheets through an optional `transformStylesheet(css, file)` method instead of the abstract `process()`, which core only ever called for stylesheets.

    **Breaking:**

    - `Processor.process()` is gone and a subclass no longer has to implement it. Delete the override. A Processor that transformed stylesheets in `process(input, filePath)` implements `transformStylesheet(css, file): Promise<string>` instead; both arguments are strings and the result is the new stylesheet.
    - A Processor takes part in stylesheet processing only when it has `transformStylesheet()` and declares a `stylesheet` capability that matches the file. Core no longer runs a Processor without capabilities because its name contains `postcss`; add `capabilities: [{ kind: 'stylesheet' }]`.
    - `PostCssProcessorPlugin.process()` is now `transformStylesheet()`, and its file path argument is required.
    - `ContentProcessorPlugin.process()` is gone. Core never called it; the watch callbacks keep their own behaviour.

- [#720](https://github.com/ecopages/ecopages/pull/720) [`c28450d`](https://github.com/ecopages/ecopages/commit/c28450d76af8de1bf0a000f00acb5cdf970d3d0d) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** Direct users of `@ecopages/core/diagnostics/request-pipeline-metrics` and the custom-element SSR preloader must pass the owning app runtime's state. Direct users of `@ecopages/mdx/core` and `@ecopages/mdx/mdx-loader-plugin` must pass `requestPipelineMetrics` when creating the MDX loader; obtain it from `requireAppRuntime(appConfig).requestPipelineMetrics`.

    Keep HTML Page warning state, custom-element SSR preload scopes, and request pipeline metrics on each app runtime. A config module can export `defineConfig(() => ({ ... }))` to create fresh integrations, processors, and loaders for multiple apps in one process. Reusing any integration, processor, or loader instance in another app now errors, including when a config factory returns fresh config objects.

- [#540](https://github.com/ecopages/ecopages/pull/540) [`96bf42d`](https://github.com/ecopages/ecopages/commit/96bf42de39bf6fe0578a66895b8a7c9ac757280e) Thanks [@andeeplus](https://github.com/andeeplus)! - During development, a change to a recorded build input marks only dependent Pages, HTML documents, browser entrypoints, and server routes dirty for rebuild. Changes matched by `additionalWatchPaths` invalidate all cached HTML documents because Ecopages cannot know which Pages read those arbitrary files. Public assets continue to trigger a browser reload.

- [#694](https://github.com/ecopages/ecopages/pull/694) [`476d694`](https://github.com/ecopages/ecopages/commit/476d69430cee598162434d1643422801995495b0) Thanks [@andeeplus](https://github.com/andeeplus)! - Allow Integration renderer hooks to be initialized from each renderer's app-owned options.

- [#602](https://github.com/ecopages/ecopages/pull/602) [`f1bebae`](https://github.com/ecopages/ecopages/commit/f1bebae9c14c2019c4341238f2196e1243ac2188) Thanks [@andeeplus](https://github.com/andeeplus)! - The deploy manifest of a server bundle, `dist/.server/manifest.json`, holds relative paths only, so a bundle built in one directory and moved to another starts with `ecopages start` there. It no longer records the build machine's `distDir`, source config path, or build time. `ecopages start` and the app share one lookup for the server entry, exported as `resolveProductionServerEntry` from `@ecopages/core/config`, and `resolveEcoConfigPath` and `resolveEmittedEcoConfigPath` take the app's `distDir` instead of assuming `dist`.

    **Breaking:**

    - `assertProductionConfigIdentity` takes the project root as its first argument; passing a finalized app config is no longer supported. Pass `appConfig.rootDir`, and `{ distDir: appConfig.distDir }` when the app sets one.
    - `manifest.json` loses `distDir`, `builtAt` and `sourceConfigPath`. Tools that read it should resolve `serverEntry` and `emittedConfigModule` against `dist/.server/` and `sourceConfigRelativePath` against the project root.

- [#500](https://github.com/ecopages/ecopages/pull/500) [`852398e`](https://github.com/ecopages/ecopages/commit/852398ebf178776da7f6de94345953fbab8151d4) Thanks [@andeeplus](https://github.com/andeeplus)! - A built server keeps running after it is moved to another directory, for example when it is built in CI and copied into a container image with a different root. Server output imports packages through paths relative to `dist/.server/` instead of absolute `file://` URLs from the build machine. `ecopages build` warns once per server output file that imports packages from outside the app folder, such as a workspace root, because those packages do not move with the app; each warning names the file and up to five packages.

    **Breaking:** A deployment must include `dist`, `src`, `package.json`, and the build's `node_modules` at their original relative paths. Start the deployed server with `node dist/.server/app.mjs`.

- [#497](https://github.com/ecopages/ecopages/pull/497) [`d6ea425`](https://github.com/ecopages/ecopages/commit/d6ea42557521af8ca257cdd6ea884c7a9cf992d7) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `buildOwnership` from the app config. An app always builds with Rolldown.

    **Breaking:** an `eco.config.ts` that sets `buildOwnership` no longer typechecks, and the field is ignored. Delete it from `eco.config.ts`.

- [#573](https://github.com/ecopages/ecopages/pull/573) [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53) Thanks [@andeeplus](https://github.com/andeeplus)! - `createApp()` always uses the Node HTTP host. A Bun process still logs `Bun server running at`, because that line names the runtime that launched the process.

    On Bun, `ssr: true` scripts in `dependencies.scripts` now load through the same server build as on Node, so their CSS, MDX and image imports resolve as they do on Node. A Lit SSR script the asset pipeline cannot build is reported as a failed SSR preload instead of being imported from source.

    Ecopages packages no longer add Bun's global types to a TypeScript compilation, and the `ecopages` CLI no longer lists `bun-types` as a peer dependency.

    **Breaking:**

    - `createApp({ adapter })` is removed. There is no Bun adapter and no `adapter: 'auto'`.
    - `createApp()` no longer takes a WebSocket data type argument.
    - On Bun, `serverOptions` no longer reach `Bun.serve`. Only `port` and `hostname` are read, so Bun-only keys such as `tls` and `idleTimeout` are ignored.
    - An app that uses the `Bun` global or `import.meta.env` and got their types through an Ecopages package must install `@types/bun` itself. `@ecopages/core/env` no longer extends `Bun.Env`; read `ECOPAGES_*` variables from `process.env`, which works on Node and Bun.
    - `CustomElementScriptPreloader` requires `importServerModule`, and its `preferSourceImports` and `resolvePreloadEntrypoint` options are removed. `createCustomElementSsrPreloadEntrypointResolver` is replaced by `createCustomElementSsrPipelineImporter`, which imports the pipeline output itself.
    - `resolveRequestPipelineRuntime` is removed from `@ecopages/core/diagnostics/request-pipeline-metrics`.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`c156bfd`](https://github.com/ecopages/ecopages/commit/c156bfd9ef34eb3050f52e7330cf7068c50431c5) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `ConfigBuilder` and the `@ecopages/core/config-builder` subpath. Author `eco.config.ts` with `defineConfig({ ... })` from `@ecopages/core/config`; `createApp()` loads and finalizes it. Validation and defaults are unchanged.

    **Breaking:** an `eco.config.ts` that exports `await new ConfigBuilder()...build()` no longer loads. Export `defineConfig({ ... })` instead. Most setters map to the field of the same name (`setIntegrations([...])` becomes `integrations: [...]`). The exceptions:

    - `setCacheConfig()` becomes `cache`.
    - `addProcessor()`, `addLoader()`, and `addSourceTransform()` become entries in `processors`, `loaders`, and `sourceTransforms`, keyed by each entry's `name`.
    - `setConfigModulePath()` is gone; Ecopages records the config file path itself.
    - `FinalizeEcoPagesConfigOptions` is no longer exported from `@ecopages/core/config`. The exported `finalizeEcoPagesConfig()` function still accepts inline `{ configFilePath, cwd }` options; `LoadEcoPagesConfigOptions` configures `loadEcoPagesConfig()`.

    `createApp()` and `loadEcoPagesConfig()` still load and finalize config automatically.

- [#572](https://github.com/ecopages/ecopages/pull/572) [`9bee11f`](https://github.com/ecopages/ecopages/commit/9bee11f8e1d60456d530d90235eafecdf0daef8b) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `ecopages dev:hot` and `-r` / `--react-fast-refresh`. On Node neither changed `ecopages dev`. Bun now launches the entry file with the same arguments, plus `--watch` when Node gets it.

    **Breaking:**

    - `ecopages dev:hot` is an unknown command. Use `ecopages dev`.
    - `-r` and `--react-fast-refresh` are unknown flags. There is no alias.
    - An app run directly (`node app.ts --dev --react-fast-refresh`) now fails with an unknown-option error for `--react-fast-refresh`.

- [#516](https://github.com/ecopages/ecopages/pull/516) [`93ec91b`](https://github.com/ecopages/ecopages/commit/93ec91b5de06086b0973cb07a9c079e7fd4378d0) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the `rendererModules` option from Integration renderers. No host passed it, so renderers always used the app's `html` template and added no island client script; that stays the behaviour.

    **Breaking:** `initializeRenderer()` on Integration plugins takes no arguments, and renderer constructors no longer accept `rendererModules`. Drop the option where a custom Integration passes it or overrides `initializeRenderer(options)`.

- [#686](https://github.com/ecopages/ecopages/pull/686) [`7b1a52c`](https://github.com/ecopages/ecopages/commit/7b1a52c3cc92b56d0d7e04e15b07301f5cd11ee4) Thanks [@andeeplus](https://github.com/andeeplus)! - A component render no longer reports the tag of its root element.

    **Breaking:** `ComponentRenderResult` and `ForeignSubtreeRenderPayload` lose `rootTag`, and `IntegrationRenderer` loses `getRootTagName()`. Nothing in core read the value; it was computed with a regex on every component render. A custom Integration that returns `rootTag` from `renderComponent` should drop it.

- [#661](https://github.com/ecopages/ecopages/pull/661) [`d4c4e1d`](https://github.com/ecopages/ecopages/commit/d4c4e1d3c9cf956d50c5e95d261e44f6fcf43e26) Thanks [@andeeplus](https://github.com/andeeplus)! - The browser runtime plugin now maps manifest specifiers to their public URLs only while the bundler resolves imports, and no longer reads and rewrites every JavaScript module.

    **Breaking:** `@ecopages/core/build/browser-runtime-plugin` no longer exports `rewriteBrowserRuntimeImports`, `getBrowserRuntimeImportRewriteMap`, `collectBrowserRuntimeManifests` or `collectBrowserRuntimeImportRewriteMap`, and `createBrowserRuntimePlugin` no longer takes `rewriteImports`. `applySourceTransforms` and `createEcoComponentMetaPlugin` are removed; use `createEcoComponentMetaTransform` with `createEcoBuildPluginFromSourceTransform`. `EcoBuildOnLoadResult` no longer has `resolveDir`, which nothing read. A source transform that has the name of another plugin in the same build request now throws instead of being dropped without notice. A browser build drops manifest specifiers (such as `react`) from `external`, so they still become their public URLs; and a tsconfig `paths` alias with the same name as a manifest specifier now wins over the public URL, where the old source rewrite ignored it.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`2b79877`](https://github.com/ecopages/ecopages/commit/2b79877690284fad9641449a52b7b27cc463c9c4) Thanks [@andeeplus](https://github.com/andeeplus)! - An app's build ownership now comes only from its installed build adapter.

    **Breaking:** `setAppBuildOwnership()` is removed from `@ecopages/core/build/build-adapter`. Register the adapter with `setAppBuildAdapter(appConfig, createBuildAdapter())` instead.

- [#496](https://github.com/ecopages/ecopages/pull/496) [`552dd03`](https://github.com/ecopages/ecopages/commit/552dd03eedce689c0918a7eea06c38a2ee84c6df) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove dev host helpers that nothing calls.

    **Breaking:** the `@ecopages/core/dev/hmr-manager-registry`, `@ecopages/core/hmr/hmr-file-change-prep` and `@ecopages/core/dev/dev-client-ownership` subpaths are gone. `planFileChange()`, `invalidateServerModules()`, `broadcastClientEvent()` and `isServerRenderedTemplatePlan()` have no replacement.

- [#600](https://github.com/ecopages/ecopages/pull/600) [`dcceabd`](https://github.com/ecopages/ecopages/commit/dcceabd4f831cb272ffe70a68a19208b4486ea09) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the hooks and options no plugin uses. `ecopages build` and `ecopages preview` render every Page from source on each run, and `ecopages build --help` now says what the build does.

    **Breaking:**

    - `didChange()` is gone from `Processor` and `IntegrationPlugin`. No shipped plugin overrode it; remove your override.
    - `runtimeCapability`, `RuntimeCapabilityDeclaration` and `RuntimeCapabilityTag` are gone from `Processor`, `IntegrationPlugin` and their configs, and config finalization no longer validates them. Remove the declaration.
    - `afterStaticExport` is gone from `IntegrationPlugin`. Remove the hook; `staticExport` replaces `beforeStaticExport`. With `sitemap.enabled`, `sitemap.xml` is still written after every page.
    - The `onLoad` callback of a build plugin no longer receives `addDependency`. Remove the call; core records the loaded path.
    - `EcoBuildLoader` is `js`, `jsx`, `ts`, `tsx` or `object`. A plugin that returned another kind, such as `css`, `json` or `text`, now gets the module type of its file extension; return `js` source or `object` exports instead.
    - `Processor.teardown()`, `IntegrationPlugin.options` and `ProcessorConfig.description` are gone. Remove the override, the `options` access and the `description` you pass. Integration `teardown()` stays and core still calls it.

- [#568](https://github.com/ecopages/ecopages/pull/568) [`1ac0930`](https://github.com/ecopages/ecopages/commit/1ac0930a56aa9d3cc6e7883ad575c1c39d6185b7) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the Vite host. Dev and build run on the Node and Bun adapters, and Rolldown owns every build.

    **Breaking:**

    - The Vite plugin package is removed.
    - `createApp()` no longer takes an embedded runtime or a host-owned dev client. `app.start()` always boots the server.
    - Build ownership is only Rolldown. `createBuildAdapter()` takes no arguments, and the host build-adapter marker is removed.
    - The Vite plugin adapters for source transforms and component metadata are removed.
    - The `@ecopages/core/dev/host-runtime` subpath is removed.
    - Hosts can no longer attach WebSocket upgrades on a shared server or leave unmatched upgrades for another listener. Unmatched upgrades are destroyed.

- [#678](https://github.com/ecopages/ecopages/pull/678) [`3bd811c`](https://github.com/ecopages/ecopages/commit/3bd811ceb711da4154821da7cd9c7a5bfcdd0841) Thanks [@andeeplus](https://github.com/andeeplus)! - Renders of one Integration run at the same time. A static export of a site with one Integration now renders as many pages in parallel as it has workers instead of one at a time.

    **Breaking:** An Integration renderer keeps no assets between renders. The assets a render collects belong to that render, and the HTML transformer injects the page package it is given on each call instead of holding one. A renderer that set or read the transformer's page package or processed dependencies, or called `appendProcessedDependencies` outside a render, must work from the page package of its render instead; appending outside a render now throws. `finalizeDocumentShellHtml`, `applyDocumentShellAttributeStamping` and the `DocumentShellAttributeStamping` type are removed from `@ecopages/core/route-renderer/orchestration/document-shell/document-shell-render.service`; nothing in core called them.

- [#668](https://github.com/ecopages/ecopages/pull/668) [`433b970`](https://github.com/ecopages/ecopages/commit/433b970e566951dc2cf68343a0424ab6ff408911) Thanks [@andeeplus](https://github.com/andeeplus)! - The app's build manifest is sealed once, with its plugins already split into a server list and a browser list, so a build request no longer filters a mixed list by environment on every read. The plugin order of a request is decided in one place and documented there: caller plugins, then the alias resolver, the manifest plugins, JSX ownership plugins, and source transforms.

    **Breaking:** `AppBuildManifest` has `server` and `browser` instead of `plugins`. `createAppBuildManifest` takes the registrations and the browser runtime manifest, `sealAppBuildManifest(appConfig)` replaces `collectConfiguredAppBuildManifestContributions`, `createConfiguredAppBuildManifest` and `updateAppBuildManifest`, and `getAppServerBuildPlugins`, `getAppBrowserBuildPlugins`, `getServerBuildPlugins`, `getBrowserBuildPlugins` and `getBrowserRuntimeManifest` are removed. Read a list from `getAppBuildManifest(appConfig)`.

- [#507](https://github.com/ecopages/ecopages/pull/507) [`5af0c5f`](https://github.com/ecopages/ecopages/commit/5af0c5f7d6a6d7091143760fb9d7c301301b6be2) Thanks [@andeeplus](https://github.com/andeeplus)! - A server built with the image processor now starts with `ecopages start --runtime node` instead of failing with `Could not load the "sharp" module`. Server output no longer bundles compiled packages from `node_modules` that the app does not declare, such as the dependencies of processors and integrations; it imports them through paths relative to `dist/.server/`, so packages with native bindings or files loaded relative to themselves keep working. Server code bundled into `dist/.server/app.mjs` and into the page modules built for rendering now keeps `import.meta.url`, `import.meta.dirname` and `import.meta.filename` pointing at its source files, as `eco.config.mjs` already did, for `.ts`, `.tsx`, `.js` and `.jsx` modules. A page that reads files relative to `import.meta.dirname`, such as a glob of `src/pages`, finds them again in production builds, and Core reads its own version and dependency list instead of a `package.json` next to the bundle.

    **Breaking:** Server output imports compiled dependencies from the dependency installation used at build time. Deploy that `node_modules` tree at the same relative path from the server output, including a workspace-level installation when packages resolved there.

- [#684](https://github.com/ecopages/ecopages/pull/684) [`0b01998`](https://github.com/ecopages/ecopages/commit/0b019986aec3fa7f63c15958d07de378c3f4e978) Thanks [@andeeplus](https://github.com/andeeplus)! - Static export decides the sitemap eligibility of a filesystem page from the metadata its render returned, as it already does for explicit views, instead of loading the page and resolving its `staticProps` and `metadata` a second time. A page whose render fails is not exported and not listed. Lit pages rendered in the static render worker send their resolved metadata back with the HTML.

    **Breaking:** `RouteRenderResult.metadata` is required. A custom Integration that overrides `execute` must return the metadata its render used, as `IntegrationRenderer.execute` does; before, a result without it was silently left out of the sitemap.

- [#767](https://github.com/ecopages/ecopages/pull/767) [`d9dd2eb`](https://github.com/ecopages/ecopages/commit/d9dd2eb2f6aeb3fa886eaf5ea509143d7e45780a) Thanks [@andeeplus](https://github.com/andeeplus)! - Replace `rapidhash` and duplicate SHA-1/SHA-256 recipes with `contentHash(input, length?)`, which returns a stable SHA-256 digest in lowercase hexadecimal.

    **Breaking:** Remove `rapidhash` from `@ecopages/core/build`. Use `contentHash(input, 16)` for its former 64-bit SHA-256 prefix in hexadecimal; convert that prefix to a bigint only when a numeric representation is required.

- [#533](https://github.com/ecopages/ecopages/pull/533) [`0e0a63f`](https://github.com/ecopages/ecopages/commit/0e0a63f011f3faf7ec6fe56f91418aaa452302b9) Thanks [@andeeplus](https://github.com/andeeplus)! - Build requests declare a server or browser environment. The React, MDX, and Ecopages JSX Integrations, and the Content, Image, and PostCSS Processors, contribute bundler plugins through `plugins` with environment selection. Duplicate plugin names in the same environment fail during configuration.

    **Breaking:** Custom Integrations must move `browserBuildPlugins` contributions to `plugins` with `environments: ['browser']`; custom Processors must do the same for `buildPlugins`. Replace transpile profile arguments with the `server` or `browser` environment.

- [#617](https://github.com/ecopages/ecopages/pull/617) [`f60ed39`](https://github.com/ecopages/ecopages/commit/f60ed39e1d875427226d8f64a739c0e211704c18) Thanks [@andeeplus](https://github.com/andeeplus)! - Preserve original source locations through core transforms, compose maps from chained build plugins and MDX compilation, and honor linked versus hidden sourcemap modes. The MDX module map now carries the `.mdx` source, so browser devtools can show it. The server bundle and the bundled config use `linked` maps, so `node --enable-source-maps` keeps mapping server stack traces.

    **Breaking:**

    - `BuildOptions.target`, `BuildOptions.format`, `BuildOptions.sourcemap` and the `BuildTranspileOptions` equivalents accept the `BuildTarget`, `BuildFormat` and `BuildSourcemap` unions instead of any `string`. Pass one of the documented values.
    - `sourcemap: 'linked'` now writes a `sourceMappingURL` comment, and `sourcemap: 'hidden'` writes the map file without one. `hidden` used to behave like `linked`; use `linked` if you want the comment.
    - `attributeMdxComponentIdentity()` from `@ecopages/core` returns `{ code, map }` instead of a string and takes the compiler map as an optional fifth argument. Read `result.code` where you used the string.

- [#728](https://github.com/ecopages/ecopages/pull/728) [`76f220c`](https://github.com/ecopages/ecopages/commit/76f220c1412a02c5330213e8e019bfd6bbe9851d) Thanks [@andeeplus](https://github.com/andeeplus)! - Static builds now fail when a filesystem or explicit Page fails to render, after collecting route-specific failures and finishing the remaining export work. `ecopages build --keep-going` retains the previous log-and-continue behavior.

- [#677](https://github.com/ecopages/ecopages/pull/677) [`94af66f`](https://github.com/ecopages/ecopages/commit/94af66f0293c9b50e53907ecb0e57d995201dd92) Thanks [@andeeplus](https://github.com/andeeplus)! - Static export releases what an Integration started for it. `IntegrationPlugin.staticExport(context)` replaces `beforeStaticExport(context)` and may return a function that core awaits once the export ends, on success or failure, in reverse order of the Integrations. The Lit Integration stops its render worker through it, so an in-process export no longer leaves the worker thread running. When `ecopages build` defers setup and the first page render runs the Lit `setup()`, it reuses the session `staticExport()` started instead of starting a second worker.

    `ecopages build` no longer calls `process.exit(0)` after the export; the process ends on its own once the releases have run.

    **Breaking:**

    - `IntegrationPlugin.beforeStaticExport()` is gone. Rename your override to `staticExport()`; it receives the same `StaticExportContext`. To clean up after the export, return an async function from it instead of relying on the process exiting. A release that throws is logged and does not fail the export.
    - `ecopages build` ends when nothing keeps the event loop alive. An Integration or Processor that leaves a worker, timer or socket running now keeps the build open; stop it in the release returned from `staticExport()` or in `teardown()`.
    - `StaticExportRelease` is exported from `@ecopages/core/plugins/integration-plugin`.

- [#506](https://github.com/ecopages/ecopages/pull/506) [`836cbea`](https://github.com/ecopages/ecopages/commit/836cbea28790fd284604acb395dbc1e8fd49fc5e) Thanks [@andeeplus](https://github.com/andeeplus)! - Build errors keep their details. A failed build's logs now carry Rolldown's `code`, `plugin`, `hook`, `id`, `loc`, `frame` and `stack` next to `message`, and the errors Ecopages raises from them name the plugin, the file and the position. An error thrown by a build plugin, in `setup`, a resolve or load callback or its `transform`, names that plugin and the file it was handling, and a successful build returns its warnings. During `ecopages dev`, when a client-side module that the dev server sends to the browser, such as a `*.script.ts` file or a hydrated component, fails to build, the error is shown at the bottom of the page until the next update.

    **Breaking:** the `BuildLog` type is no longer exported from `@ecopages/core/build/build-adapter`. Type a log entry as `BuildResult['logs'][number]`.

- [#769](https://github.com/ecopages/ecopages/pull/769) [`e7e48fa`](https://github.com/ecopages/ecopages/commit/e7e48fa2f53a5680dfb18393ff8e6d25265e9e83) Thanks [@andeeplus](https://github.com/andeeplus)! - Centralize Ecopages environment configuration and runtime mode access. Boolean settings now accept `true` or `1` to enable and `false` or `0` to disable; core exports typed environment helpers, and browser runtime helpers receive the mode used to build the bundle.

- [#590](https://github.com/ecopages/ecopages/pull/590) [`268ef9d`](https://github.com/ecopages/ecopages/commit/268ef9d0add25f8fe3fcfe2113ce59823b803c4a) Thanks [@andeeplus](https://github.com/andeeplus)! - **Breaking:** Remove layout runtime scanning. `LayoutOptions.runtimeProvider` is removed, and layout files no longer add npm packages to the shared vendor bundles. Migrate by deleting `runtimeProvider` from layouts and listing each shared package in `reactPlugin({ runtimeModules })` using the exact specifier that app code imports.

- [#729](https://github.com/ecopages/ecopages/pull/729) [`384b343`](https://github.com/ecopages/ecopages/commit/384b343e96f03049b4a1b305a0fa62e2fda56829) Thanks [@andeeplus](https://github.com/andeeplus)! - Breaking: Route params are decoded once per URL segment in every route kind, so handlers receive values such as `café` instead of `caf%C3%A9`. Encoded slashes remain within their original segment, and malformed escapes return HTTP 400. Remove manual decoding of route params.

- [#599](https://github.com/ecopages/ecopages/pull/599) [`9e495f2`](https://github.com/ecopages/ecopages/commit/9e495f2c0bdf136464da8d45468496cd7492e7bf) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove navigation coordinator and HMR manager members that nothing called.

    **Breaking:** `EcoNavigationRuntime` no longer has `setOwner`, `isOwnedByAnotherRuntime`, `subscribe` or `cleanupCurrentOwner`, and `@ecopages/core/router/navigation-coordinator` no longer exports `EcoNavigationRuntimeEvent` or `EcoNavigationRuntimeListener`. Call `claimOwnership` instead of `setOwner`, compare `getOwnerState().owner` with your own name instead of `isOwnedByAnotherRuntime`, call `cleanupOwner(getOwnerState().owner)` instead of `cleanupCurrentOwner`, and read `getOwnerState()` when you need the current owner; there is no replacement for change events. `IHmrManager` no longer has `getOutputUrl`, `getRuntimeWorkDir` or `getRuntimePath`; read an entrypoint's URL from `getRegisteredEntrypoints().get(path)?.outputUrl`, or use the `outputUrl` that `registerEntrypoint` and `registerScriptEntrypoint` return. `@ecopages/core/hmr/hmr-entrypoint-output` no longer exports `ResolvedHmrEntrypoint` or `HmrEntrypointRole`; import `ResolvedHmrEntrypoint` from `@ecopages/core`.

### Patch Changes

- [#695](https://github.com/ecopages/ecopages/pull/695) [`44ec56c`](https://github.com/ecopages/ecopages/commit/44ec56c0da5dab7f6df2b02f8ef4b5ef06a4addb) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep the generated Integration renderer's `name` property concrete in its constructor type so consumers can subclass the factory result without re-declaring it.

- [#716](https://github.com/ecopages/ecopages/pull/716) [`0e04ec6`](https://github.com/ecopages/ecopages/commit/0e04ec6008ca04f8de1ea6cb48377141f454d372) Thanks [@andeeplus](https://github.com/andeeplus)! - HTML Pages: a Page head tag whose key the shell repeats, such as a light and a dark `theme-color`, now replaces the shell tags in source order instead of leaving a stale shell copy behind. Two classic scripts that would be written to the same output, such as `legacy.ts` beside `legacy.js`, are rejected with an error naming both files, and a classic script is compiled once per source revision rather than once for validation and once for emit.

- [#715](https://github.com/ecopages/ecopages/pull/715) [`294a354`](https://github.com/ecopages/ecopages/commit/294a3544a444fcc2408374c65c0725a1810edfed) Thanks [@andeeplus](https://github.com/andeeplus)! - Builds that differ only in the browser runtime manifest, the project's tsconfig path aliases or the MDX compiler options no longer share one build identity, so a deduplicated or reused build cannot hand one configuration the output of another.

- [#726](https://github.com/ecopages/ecopages/pull/726) [`2c4044d`](https://github.com/ecopages/ecopages/commit/2c4044d45467ba31f395ba404ec81c9d87147ed7) Thanks [@andeeplus](https://github.com/andeeplus)! - Escape generated script and stylesheet URLs and declared HTML attribute values.

- [#571](https://github.com/ecopages/ecopages/pull/571) [`a5fd67d`](https://github.com/ecopages/ecopages/commit/a5fd67d38b5f47c81c9fefb5d6cf18845cd712ad) Thanks [@andeeplus](https://github.com/andeeplus)! - Watch source files recursively so server-only import edits invalidate affected pages

- [#582](https://github.com/ecopages/ecopages/pull/582) [`6e40453`](https://github.com/ecopages/ecopages/commit/6e4045372e195b65d2e1a96d6c36763f09fff171) Thanks [@andeeplus](https://github.com/andeeplus)! - The dev file watcher applies a continuous stream of edits at least once per second instead of waiting for it to pause, fails startup with a clear error if the watcher is not ready within 30 seconds, and logs error stacks for watcher, prewarm and static generation failures.

- [#637](https://github.com/ecopages/ecopages/pull/637) [`4513b61`](https://github.com/ecopages/ecopages/commit/4513b6108ee74160c680108f8a50f1aa613d8359) Thanks [@andeeplus](https://github.com/andeeplus)! - Build plugin transforms now run for a module id with a query, such as `/src/a.ts?v=1`, when the filter matches the path (`/\.ts$/`). On Windows, a path that starts with a drive letter (`C:\app\a.ts`) is no longer read as a plugin namespace, so transforms, `onResolve` and `onLoad` handlers see the full path.

- [#570](https://github.com/ecopages/ecopages/pull/570) [`15a9b79`](https://github.com/ecopages/ecopages/commit/15a9b799c52d35e6c2c0ec843a1d78a24a1bcf79) Thanks [@andeeplus](https://github.com/andeeplus)! - A production build made on Bun now server-renders a Lit custom element that a page from another integration renders without declaring it.

- [#511](https://github.com/ecopages/ecopages/pull/511) [`840cca6`](https://github.com/ecopages/ecopages/commit/840cca68f800a872180289a6ac0717cb97a90e68) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix `ecopages start --runtime bun` refusing a Bun build with "Ecopages config mismatch". The build now records the config hashes in `dist/.server/manifest.json` with SHA-256 under every runtime, the same hash `start` checks. Rebuild an existing Bun build once; Node builds are unaffected.

- [#733](https://github.com/ecopages/ecopages/pull/733) [`4157f71`](https://github.com/ecopages/ecopages/commit/4157f71b9715aaef4c0e6b3cc210c9242dacd308) Thanks [@andeeplus](https://github.com/andeeplus)! - Reuse app-wide browser assets for dynamic SSR routes covered by a route template when their grouped browser dependencies and page-client entries match.

- [#732](https://github.com/ecopages/ecopages/pull/732) [`80d07b4`](https://github.com/ecopages/ecopages/commit/80d07b43eec74e5b46844055c77ec7457056e343) Thanks [@andeeplus](https://github.com/andeeplus)! - Reuse the production app browser build during server startup

- [#538](https://github.com/ecopages/ecopages/pull/538) [`56d5df1`](https://github.com/ecopages/ecopages/commit/56d5df1cae2a872aa9afc85bbf6ab84f6f8ce75f) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages dev` now restarts when a project file that `eco.config.ts` imports changes, not only when the config or dotenv files change. Plugin option edits take effect without a manual restart. Components and helpers the config imports lose hot reload.

- [#537](https://github.com/ecopages/ecopages/pull/537) [`bfb12e5`](https://github.com/ecopages/ecopages/commit/bfb12e56842b89818ae77a466371a59ef71a4b96) Thanks [@andeeplus](https://github.com/andeeplus)! - Preview and production builds now resolve content collection `/browser` modules from disk so relative MDX imports work, emit empty transform maps so Rolldown does not warn, hydrate React islands on non-React routes from the page client plan, stamp lazy-trigger attributes onto serialized foreign-child HTML, keep resolved lazy triggers across a second dependency pass, give concurrent grouped content-script builds unique temp files, and re-export named island module exports so hydration scripts can resolve the component.

- [#659](https://github.com/ecopages/ecopages/pull/659) [`c7177f7`](https://github.com/ecopages/ecopages/commit/c7177f781903bf846450a427b078f0e3cc9a8e2a) Thanks [@andeeplus](https://github.com/andeeplus)! - Core's browser server-only guard and server CSS shim now declare Rolldown hook filters, so they no longer run for every module of a build. The Node builtin externalizer is gone: Rolldown's node platform already keeps builtins external. A failed output write no longer leaves the Rolldown bundle open.

- [#709](https://github.com/ecopages/ecopages/pull/709) [`9d8c968`](https://github.com/ecopages/ecopages/commit/9d8c968846cebbb993a4b7f203c44fa7e6e54e44) Thanks [@andeeplus](https://github.com/andeeplus)! - Pages with different grouped-script dependency sets no longer reuse one another's outputs.

- [#567](https://github.com/ecopages/ecopages/pull/567) [`32e5ab9`](https://github.com/ecopages/ecopages/commit/32e5ab9d27a43e262ad00081f11b42da32f182ac) Thanks [@andeeplus](https://github.com/andeeplus)! - Run development prewarm path collection in the background so slow or failed Processor hooks do not delay server readiness.

- [#776](https://github.com/ecopages/ecopages/pull/776) [`a225788`](https://github.com/ecopages/ecopages/commit/a22578874431df65e86f7683a57e24aadf0ea108) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep view-transition names correct when a later navigation commits, skips animation, fails, or becomes stale.

- [#454](https://github.com/ecopages/ecopages/pull/454) [`0fc9efd`](https://github.com/ecopages/ecopages/commit/0fc9efd66ae07c8f176def2aee7290dfd10d756c) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages dev` no longer treats a sibling folder whose name starts with the public, pages, includes or `src` folder's name as that folder. An edit to `src/public-api/client.ts` was handled as a public asset: it was copied outside `dist` and never reached the Page, because server modules were not invalidated. Files in folders such as `src/pages-old/` are now ordinary source files too.

- [#631](https://github.com/ecopages/ecopages/pull/631) [`cf5d3c0`](https://github.com/ecopages/ecopages/commit/cf5d3c016aaa8a5f41f137136f71b3d963337c2c) Thanks [@andeeplus](https://github.com/andeeplus)! - A Dev Toolbar that cannot be bundled no longer turns off hot reloading in `ecopages dev`. When `devToolbar.package` is not installed or fails to bundle, the log now reports that the Dev Toolbar could not be bundled, and pages keep their HMR client and receive updates. Before, a missing package stopped the dev server from finishing startup, and a package that failed to bundle left every page without HMR for the session.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`afdf6bf`](https://github.com/ecopages/ecopages/commit/afdf6bf52264f399e5b3620215436bd8e7bc086c) Thanks [@andeeplus](https://github.com/andeeplus)! - Development can hydrate islands whose source lives in a workspace-linked package. Those modules are served from `/assets/__eco_dev__/@fs/...` instead of being rejected for sitting outside the app `src` folder.

- [#492](https://github.com/ecopages/ecopages/pull/492) [`7542162`](https://github.com/ecopages/ecopages/commit/75421624b5d342e977f6b568b02e902e7610d51c) Thanks [@andeeplus](https://github.com/andeeplus)! - After upgrading a package used in the browser, the development server now serves the new version instead of a stale copy. Files under `/assets/vendors` are no longer marked `immutable` in development; browsers revalidate them on each load with an `ETag` and get `304 Not Modified` while a file is unchanged. This covers integration runtime files whose names do not change between versions, such as React's. Bare imports that are prebundled on demand are built on the first request of each dev process and kept in memory, so a restart always serves the installed packages.

- [#517](https://github.com/ecopages/ecopages/pull/517) [`2c88724`](https://github.com/ecopages/ecopages/commit/2c88724c8af009832ccc9340119cdff9959f9ce2) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, a browser import of a workspace-linked package (for example a pnpm `workspace:` dependency) now gets a new prebundled file after you edit any file of that package, not only its entry file, so restarting the development server serves the edited code instead of a stale copy.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`53bd531`](https://github.com/ecopages/ecopages/commit/53bd531bb017ba621b013512ad4dc0f995eb170b) Thanks [@andeeplus](https://github.com/andeeplus)! - Routes whose last segment contains a dot, such as `/v1.2` from `src/pages/v1.2.html`, are now served in development and by the Node static preview instead of returning 404. A path is treated as a static file only when it ends in a known static extension. Both static previews also serve a dotted directory such as `/release.notes/` from its `index.html`.

- [#633](https://github.com/ecopages/ecopages/pull/633) [`267917e`](https://github.com/ecopages/ecopages/commit/267917ecfed51d00df34821d0452b466abba5140) Thanks [@andeeplus](https://github.com/andeeplus)! - A build now hands each caller the file emitted for its own entry. Page script bundles, route modules, collection server modules, HTML Page module scripts and the dev transform server used to pick an output by file name or take the first JavaScript file, which returned a shared chunk when a build split code.

- [#580](https://github.com/ecopages/ecopages/pull/580) [`b5adb2c`](https://github.com/ecopages/ecopages/commit/b5adb2c3242df9c7a634daaa5e2ca12c0b889115) Thanks [@andeeplus](https://github.com/andeeplus)! - Development refreshes pages and browser bundles after an edit to any file a page reads on the server, including helpers outside the component folders and files plugins read while building.

- [#569](https://github.com/ecopages/ecopages/pull/569) [`b85997a`](https://github.com/ecopages/ecopages/commit/b85997a4457485c75cee3a2f3cc882249658198a) Thanks [@andeeplus](https://github.com/andeeplus)! - Invalidate affected caches when plugin-declared files change

- [#523](https://github.com/ecopages/ecopages/pull/523) [`ab6456b`](https://github.com/ecopages/ecopages/commit/ab6456ba8ee47bf495ccc307bb3bc874e9fbc5e5) Thanks [@andeeplus](https://github.com/andeeplus)! - During development, a shared module change marks every Page that imports it as dirty, including dependencies reached through dynamic imports. Browser script URLs come from the chunks emitted for that Page, including shared chunks.

- [#527](https://github.com/ecopages/ecopages/pull/527) [`d830944`](https://github.com/ecopages/ecopages/commit/d830944931e1736ac90a2c7f20db0eb74c23e6f8) Thanks [@andeeplus](https://github.com/andeeplus)! - Name production CSS, copied scripts, and image variants from a hash of the bytes that are written, so a content or encoding change gets a new URL. Development keeps source-relative CSS and copied-script paths so HMR can refresh the same href.

- [#526](https://github.com/ecopages/ecopages/pull/526) [`c6aefde`](https://github.com/ecopages/ecopages/commit/c6aefde210681db95b83a7f97c75aba86bdb7c1a) Thanks [@andeeplus](https://github.com/andeeplus)! - Server builds resolve Core runtime imports without changing authored text that happens to look like an import. Browser assets keep their final generated names and URLs.

- [#717](https://github.com/ecopages/ecopages/pull/717) [`f764dfb`](https://github.com/ecopages/ecopages/commit/f764dfb11ec4c9bde3e82b050c6aa5d6f319a424) Thanks [@andeeplus](https://github.com/andeeplus)! - Reload pages when a source module shared by an island changes.

- [#643](https://github.com/ecopages/ecopages/pull/643) [`017c524`](https://github.com/ecopages/ecopages/commit/017c5244e010775ed6d760a9a4eace707a5783f0) Thanks [@andeeplus](https://github.com/andeeplus)! - Saving a page or island entry in `ecopages dev` no longer marks its server modules stale a second time or imports them again on the file event. The server code is rebuilt on the next request, like every other edit, so a save does less work before the browser update is sent.

- [#488](https://github.com/ecopages/ecopages/pull/488) [`1390084`](https://github.com/ecopages/ecopages/commit/139008462ec6a812dcc2a119bb95c3cb438f2bb4) Thanks [@andeeplus](https://github.com/andeeplus)! - Editing a file in the public directory or one matched by `additionalWatchPaths` reloads the page in development. These edits previously needed a manual reload.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`b9095f9`](https://github.com/ecopages/ecopages/commit/b9095f9d0f163bf1071efb2e5647118d9ad9a1e0) Thanks [@andeeplus](https://github.com/andeeplus)! - React Pages hydrate their own Page, Layout, Html, and include content through the page bootstrap without extra per-component island scripts. React components rendered inside a Page owned by another Integration receive their own hydration scripts.

- [#520](https://github.com/ecopages/ecopages/pull/520) [`a204edd`](https://github.com/ecopages/ecopages/commit/a204edd8f094fc327149ead25e685670e1114b8a) Thanks [@andeeplus](https://github.com/andeeplus)! - Restart development when workspace-linked package files change, reloading server imports and rebuilding browser vendors with current dependency code.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`a73167d`](https://github.com/ecopages/ecopages/commit/a73167dcde8806b391cd9a59a33cab0a9856c038) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, the first visit to a page no longer reloads the browser just because the watcher started listening to a file that page already read.

- [#449](https://github.com/ecopages/ecopages/pull/449) [`1990d16`](https://github.com/ecopages/ecopages/commit/1990d16622d61feb39b3184699755f6eda579093) Thanks [@andeeplus](https://github.com/andeeplus)! - React island props that contain text outside Latin-1, such as `€`, CJK characters or emoji, no longer crash server rendering. The islands hydrate with the same text, and the dev toolbar's Islands panel previews it instead of garbled characters.

- [#482](https://github.com/ecopages/ecopages/pull/482) [`bd31dcb`](https://github.com/ecopages/ecopages/commit/bd31dcbba6b4402e0bad9eb067f2ba9b14c31c85) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, editing a script or server module that no browser module imports now reloads the page. Before, it sent hot updates for unrelated scripts and the page kept the old code. This also makes editing an HTML Page classic script (`<script src>` without `type="module"`) under `src/pages/` reload the page.

- [#490](https://github.com/ecopages/ecopages/pull/490) [`cee05ea`](https://github.com/ecopages/ecopages/commit/cee05eabb31dd0cf78317fd6eb19db7da4e07a87) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix Island Hosts rendered as a Foreign Subtree missing `data-eco-island`. Root attributes with an empty value were dropped, so the Dev Toolbar did not list these islands and React did not unmount islands nested in an element that was removed. Empty-valued root attributes are now kept as `name=""`.

- [#575](https://github.com/ecopages/ecopages/pull/575) [`87af373`](https://github.com/ecopages/ecopages/commit/87af373077358538e1bf9e46aba05870c247efeb) Thanks [@andeeplus](https://github.com/andeeplus)! - When shutdown fails during a development restart, the error is logged with its nested errors and causes, and the CLI starts a fresh server.

- [#692](https://github.com/ecopages/ecopages/pull/692) [`873e38b`](https://github.com/ecopages/ecopages/commit/873e38b4f2387f12dafe99bba080d0e1d7e5b5c4) Thanks [@andeeplus](https://github.com/andeeplus)! - Two renders that overlap and share a component with lazy client scripts both keep its lazy entries. Resolving the lazy triggers of one render no longer takes the pending entries away from the other, which could leave its page without the lazy scripts.

- [#468](https://github.com/ecopages/ecopages/pull/468) [`1bea878`](https://github.com/ecopages/ecopages/commit/1bea878fc8edae81839704b3d8aa3f391b7b890b) Thanks [@andeeplus](https://github.com/andeeplus)! - Build plugins: a filter registered with a `namespace` is now tested against the path after `<namespace>:`, as written. Before, a filter that did not start with `^` lost its first character, so `/\.md$/` in namespace `docs` did not match `docs:intro.md`, and a build with eleven or more virtual modules loaded the eleventh with the second one's contents.

- [#530](https://github.com/ecopages/ecopages/pull/530) [`13b96f1`](https://github.com/ecopages/ecopages/commit/13b96f1f081743b29e5edd9d1947e9d60d34c390) Thanks [@andeeplus](https://github.com/andeeplus)! - Edits to files imported by `eco.config.ts`, shared Page modules, and content under Processor watch paths appear in the next `ecopages build`; these inputs are no longer hidden by cached output from an earlier process.

    **Breaking:** `ecopages build --force`, `ecopages preview --force`, and `ecopages start --force` fail as unknown options. Remove `--force`; production builds no longer reuse persisted cache state.

- [#664](https://github.com/ecopages/ecopages/pull/664) [`cacb592`](https://github.com/ecopages/ecopages/commit/cacb59272bd03dc39f42b2d05b49070e5e01de28) Thanks [@andeeplus](https://github.com/andeeplus)! - Server builds take one set of defaults from the server environment. Route modules, collection modules and the unified pages graph used to override the server `node` target with `es2022`; they now keep the `node` target like the server entry. Server modules are therefore no longer lowered to ES2022: syntax newer than that reaches the runtime as written, so the runtime must support it. Ecopages requires Node 24 or newer, which does.

- [#683](https://github.com/ecopages/ecopages/pull/683) [`f9c09f7`](https://github.com/ecopages/ecopages/commit/f9c09f7a00784dae251ccd7295e1e3570869d716) Thanks [@andeeplus](https://github.com/andeeplus)! - A production render of a Page or explicit view that has not changed skips the dependency work it already did. The assets of its Html template, Layouts and Page, its client entries, and the assets of each component it renders are resolved on its first render and reused after that. A Page whose `dependencies` is a function still resolves them on every render, because they can depend on the props, params and query. Development, and any process with HMR enabled (even under `NODE_ENV=production`), resolves them on every render as before.

- [#616](https://github.com/ecopages/ecopages/pull/616) [`05592de`](https://github.com/ecopages/ecopages/commit/05592de5ea9db8a085c11d4467aecdfe1512cd3f) Thanks [@andeeplus](https://github.com/andeeplus)! - A production server no longer repeats development work on each request. It reuses a module it has imported, a processed asset, and a component's virtual imports without hashing or reading their sources again, gzips each emitted CSS and JS file once instead of on every render, skips collecting the source paths that only development invalidation reads, and shares one asset processor run between concurrent renders. Kitchen-sink `/latest`, which renders a view through `ctx.renderServerModule`, serves about 870 requests per second under 64 concurrent clients, up from 29 on the same machine before.

- [#708](https://github.com/ecopages/ecopages/pull/708) [`dfa6056`](https://github.com/ecopages/ecopages/commit/dfa6056f4ecdc4afca6122ffdc1477c69a214d78) Thanks [@andeeplus](https://github.com/andeeplus)! - Merge grouped browser options and scope React entry declarations

- [#687](https://github.com/ecopages/ecopages/pull/687) [`0652cd8`](https://github.com/ecopages/ecopages/commit/0652cd811de0b0cc10d1e76f0ba4648471e08c5c) Thanks [@andeeplus](https://github.com/andeeplus)! - The component render context always uses `AsyncLocalStorage`. The in-memory stack that stood in when `node:async_hooks` could not be imported is removed; a stack cannot follow renders that overlap, and every supported runtime provides `node:async_hooks`.

- [#528](https://github.com/ecopages/ecopages/pull/528) [`4de39b5`](https://github.com/ecopages/ecopages/commit/4de39b5b5ea1a99a145df06ca1487dc808f90e52) Thanks [@andeeplus](https://github.com/andeeplus)! - Send `must-revalidate` and an ETag on HTML under the `static` Cache Strategy so browsers revalidate after a redeploy. Keep `immutable` for content-hashed asset URLs only.

- [#521](https://github.com/ecopages/ecopages/pull/521) [`e280787`](https://github.com/ecopages/ecopages/commit/e2807879e5040fc7fdc544b1f3aa197148a0a6e4) Thanks [@andeeplus](https://github.com/andeeplus)! - Reject .server module imports in core-owned browser builds with an error naming the importer, while preserving React Pages that use server imports only in pruned server options.

- [#597](https://github.com/ecopages/ecopages/pull/597) [`1870c69`](https://github.com/ecopages/ecopages/commit/1870c6902ffcfb09b5421639662f97e7710dbcea) Thanks [@andeeplus](https://github.com/andeeplus)! - Editing a source file or a processor-owned asset in development evicts only the cached pages that used it, instead of every cached page. Pages rendered by the Lit worker and pages that import the HTML template's includes now record those files, so their cached output follows them.

- [#514](https://github.com/ecopages/ecopages/pull/514) [`155f913`](https://github.com/ecopages/ecopages/commit/155f91384d7e797ee95b3b7ce93ceb4e0ddac93b) Thanks [@andeeplus](https://github.com/andeeplus)! - A server started without the CLI, with `node dist/.server/app.mjs` or `bun dist/.server/app.mjs`, now loads the config compiled into `dist/.server/` even when `eco.config.ts` is in the folder. Before, it loaded `eco.config.ts`, and Node failed at startup because it does not strip TypeScript under `node_modules`. A deploy can now copy the whole project, `eco.config.ts` included.

- [#637](https://github.com/ecopages/ecopages/pull/637) [`60589f7`](https://github.com/ecopages/ecopages/commit/60589f7f2e2f2f5e960db22ec2a58e8019311428) Thanks [@andeeplus](https://github.com/andeeplus)! - A browser build now rejects a `.server` module reached through an alias. An import such as `#db`, mapped to `./src/db.server.ts` by `package.json` `imports` or a tsconfig path, used to reach the browser bundle because only the written specifier was checked. The error names the resolved module and its importer.

- [#609](https://github.com/ecopages/ecopages/pull/609) [`ad3abc0`](https://github.com/ecopages/ecopages/commit/ad3abc050683727fd4ca90465709fbb57560d6c8) Thanks [@andeeplus](https://github.com/andeeplus)! - A handler-rendered view reuses its Integration's asset-processing service, so an unchanged stylesheet or script is reused across renders until its source changes, its output is missing, or development invalidation drops the entry. Stylesheet attributes are part of that cache identity, so two declarations of the same file with different attributes stay apart.

- [#727](https://github.com/ecopages/ecopages/pull/727) [`79d642a`](https://github.com/ecopages/ecopages/commit/79d642a423d1759b2343710909d2bdca204cada2) Thanks [@andeeplus](https://github.com/andeeplus)! - Report and use one shared concurrency limit for builds and static export.

- [#706](https://github.com/ecopages/ecopages/pull/706) [`77954a0`](https://github.com/ecopages/ecopages/commit/77954a0d5281d37cffd3ed1112581abd4da7d8d0) Thanks [@andeeplus](https://github.com/andeeplus)! - Serve exported files through the same request handler in runtime fallbacks and preview, including correct gzip negotiation and safe path handling.

- [#577](https://github.com/ecopages/ecopages/pull/577) [`306454a`](https://github.com/ecopages/ecopages/commit/306454a704babb0bcafc6c83f8fd66d2b5f6b4fb) Thanks [@andeeplus](https://github.com/andeeplus)! - In development, an edited page is always imported again with its new code, on Node and on Bun.

- [#525](https://github.com/ecopages/ecopages/pull/525) [`5998a2b`](https://github.com/ecopages/ecopages/commit/5998a2bb2e0c2686d946a30204be1902cc83228b) Thanks [@andeeplus](https://github.com/andeeplus)! - Build output is found whether an entry is identified by its path or name, even when the project root is accessed through a symlink.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`6e0961e`](https://github.com/ecopages/ecopages/commit/6e0961e626bcd247621679fe0ad2363b57a2cdc0) Thanks [@andeeplus](https://github.com/andeeplus)! - - Running the app entry as `ecopages dev`, `build`, or `preview` no longer also reports the `start` command.
    - Errors about `src/includes/html.html` call it the HTML template, as the docs do.

- [#734](https://github.com/ecopages/ecopages/pull/734) [`eaee971`](https://github.com/ecopages/ecopages/commit/eaee9713018daf454b98ad6219f29e78f0cb8644) Thanks [@andeeplus](https://github.com/andeeplus)! - Restore registered Ecopages JSX page HMR and avoid duplicate public asset copies during export setup.

- [#519](https://github.com/ecopages/ecopages/pull/519) [`ee6f61c`](https://github.com/ecopages/ecopages/commit/ee6f61c88c53c34ed0c9543e9121a61af2251a21) Thanks [@andeeplus](https://github.com/andeeplus)! - Show development build errors in the Dev Toolbar with a count badge and a cancelable event contract for custom clients, preserving the in-page fallback for unclaimed errors.

- [#485](https://github.com/ecopages/ecopages/pull/485) [`343796d`](https://github.com/ecopages/ecopages/commit/343796d2e7c633bf41f952fc1264b576a2e8257f) Thanks [@andeeplus](https://github.com/andeeplus)! - Development HTML is sent with `no-store`. A stylesheet link added, changed, or removed by an edit would otherwise stay cached for a year under the default `static` strategy.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d) Thanks [@andeeplus](https://github.com/andeeplus)! - Vite no longer warns that the app config loader and Radiant SSR runtime dynamic imports cannot be analyzed. Those specifiers are resolved at runtime on purpose.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d) Thanks [@andeeplus](https://github.com/andeeplus)! - During development, edits to files used by Components, Includes, Layouts, explicit views, and discovered factory modules mark affected Pages dirty. New source files are observed even when copied with preserved timestamps, and server-source edits invalidate cached HTML documents.

    The dev server reports ready after filesystem subscriptions are active, so edits made immediately after startup are observed.

- [#489](https://github.com/ecopages/ecopages/pull/489) [`dfb5e6b`](https://github.com/ecopages/ecopages/commit/dfb5e6b5c5a065cd7c6161ff7eb4641a3ef59b1d) Thanks [@andeeplus](https://github.com/andeeplus)! - On Windows, `ecopages dev` now ignores `node_modules`, `.git`, the work directory and `distDir` again. They were watched, so a glob in `additionalWatchPaths` based at the project root, such as `**/*.config.ts`, crawled all of `node_modules`, and build output reached the change pipeline. `additionalWatchPaths` globs written with `\` separators, such as `content\**\*.md`, now watch the folder before the first wildcard.
- Updated dependencies [[`8160662`](https://github.com/ecopages/ecopages/commit/816066208a9ff738661a5591689001526965d3e6), [`1990d16`](https://github.com/ecopages/ecopages/commit/1990d16622d61feb39b3184699755f6eda579093), [`f88f71a`](https://github.com/ecopages/ecopages/commit/f88f71a597dfb825ebea89e1bf9d8c02f98440da), [`8abf88a`](https://github.com/ecopages/ecopages/commit/8abf88a25e3b8ca1a24f36864cc9ac7b1f980f33), [`bf2c0e4`](https://github.com/ecopages/ecopages/commit/bf2c0e4e14231f456cc9c7bc23edbcd63b72fbcf), [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53), [`ee6f61c`](https://github.com/ecopages/ecopages/commit/ee6f61c88c53c34ed0c9543e9121a61af2251a21)]:
    - @ecopages/file-system@0.3.0
    - @ecopages/dev-toolbar@0.3.0

## 0.2.0

### Minor Changes

- [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee) Thanks [@andeeplus](https://github.com/andeeplus)! - First stable release of the app-owned runtime. `createApp()` from `@ecopages/core/create-app` is the entrypoint: Bun when available, Node otherwise. Author-facing config is `defineConfig` and `EcoPagesUserConfig` in `eco.config.ts`. `createApp()` and the CLI load that file when you omit a config object; the CLI accepts `--config`. `rootDir` may be omitted and defaults to `process.cwd()`.

    Register an Integration for every route file type. The built-in ghtml Integration (`@ecopages/core/html`) is gone. Declare Pages, Layouts, Html, and Components with `eco.page()`, `eco.layout()`, `eco.html()`, and `eco.component()`. Nested layouts are an outer-to-inner array on `eco.page({ layout })`. Direct local Eco Component imports and relative CSS supply Dependencies by default. Filesystem discovery, matching, and static-generation planning live in `RouteRegistry`. Catch-all matching prefers the most specific discovered Page.

    Filesystem `pages/404.*` and `pages/500.*` are the highest-priority custom error pages. Semantic status pages cover 400, 401, 403, 404, 409, and 500. Explicit-route apps use `app.notFound()`, `app.serverError()`, and `app.errorPage()`. Built-in HTML documents exist when you do not author one. Valid `HttpError` statuses are preserved on HTML responses.

    Dev servers resolve port collisions through `PortManager`. Changing `eco.config` or supported `.env` files restarts supervised `ecopages dev`. HTML finalization uses one streaming rewriter on every runtime, so Node matches Bun output. `ssr: true` on `dependencies.scripts` registers custom elements on the server.

    Custom Integration authors resolve mixed-integration children with `this.resolveQueuedForeignSubtrees(...)`. Do not import `@ecopages/core/bun` or `@ecopages/core/eco`.

### Patch Changes

- Updated dependencies [[`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee), [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee)]:
    - @ecopages/dev-toolbar@0.2.0
    - @ecopages/file-system@0.2.0

All notable changes to `@ecopages/core` are documented here.

> Changelog tracking begins at version `0.2.0`. Prerelease history lives in git tags and GitHub Releases.
