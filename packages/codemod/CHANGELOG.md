# @ecopages/codemod

## 0.19.0

No changes in this release.

## 0.18.1

No changes in this release.

## 0.18.0

### Minor Changes

- [#1610](https://github.com/ecopages/ecopages/pull/1610) [`1f03d75`](https://github.com/ecopages/ecopages/commit/1f03d756291f108188ee698a4842ceda1ae918cc) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `migrate-image-imports`, which turns `ecopages:images` names into imports of the image files, and updates `EcoImage`, front matter and the options of `imageProcessorPlugin()` or `new ImageProcessorPlugin()`. What it cannot carry over, it reports.

    It reads `.mts`, `.cts`, `.mjs`, `.cjs` and Markdown files too, and migrates `eco.config` only once no module of the app imports `ecopages:images`.

### Patch Changes

- [#1639](https://github.com/ecopages/ecopages/pull/1639) [`e4082d4`](https://github.com/ecopages/ecopages/commit/e4082d450da4c8a6bd96a6eccd5ca34d6f88bd93) Thanks [@andeeplus](https://github.com/andeeplus)! - `migrate-core-entrypoints` works in an app: it checks each import against the `@ecopages/core` installed there. Before, it changed no import outside the Ecopages repository. Exports that moved to `@ecopages/core/integration/build`, such as `IntegrationPlugin` and `HmrStrategy`, now go there, and an import whose names went to two entries is split. Install the core version you upgrade to before you run it.

- [#1639](https://github.com/ecopages/ecopages/pull/1639) [`e4082d4`](https://github.com/ecopages/ecopages/commit/e4082d450da4c8a6bd96a6eccd5ca34d6f88bd93) Thanks [@andeeplus](https://github.com/andeeplus)! - `migrate-data-hooks` keeps the indentation of a file that uses spaces.

- [#1686](https://github.com/ecopages/ecopages/pull/1686) [`f79044f`](https://github.com/ecopages/ecopages/commit/f79044fda69e007163114b35310edb55dd3119c6) Thanks [@andeeplus](https://github.com/andeeplus)! - `--dry=true` is a dry run. The command wrote the files.

- [#1656](https://github.com/ecopages/ecopages/pull/1656) [`8ee07ca`](https://github.com/ecopages/ecopages/commit/8ee07ca33862a130471c708faf129004b0f7e35d) Thanks [@andeeplus](https://github.com/andeeplus)! - Exit with `1` when a transform fails on a file or a file does not parse. The command exited with `0` and left the file as it was.

## 0.17.1

No changes in this release.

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

### Patch Changes

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - Update dependencies, with security fixes in `ws` (`@ecopages/core`) and `sharp` (`@ecopages/image-processor`).

## 0.16.2

No changes in this release.

## 0.16.1

No changes in this release.

## 0.16.0

### Minor Changes

- [#1532](https://github.com/ecopages/ecopages/pull/1532) [`d1ff375`](https://github.com/ecopages/ecopages/commit/d1ff3757c9062c48af9b430f56ae3e095ba9296d) Thanks [@andeeplus](https://github.com/andeeplus)! - Require TypeScript 7.1 or later for type checking, up from TypeScript 5.

    To upgrade an app, set `typescript` to `^7.1.0` and use an editor that runs the TypeScript 7 language server. TypeScript 7 removed `baseUrl`, so write `paths` relative to `tsconfig.json`, and it loads a global `@types` package only when `compilerOptions.types` names it: install `@types/node` and add `"types": ["node"]`. A script that imports the compiler API from `typescript` moves to `typescript/sync` and `typescript/ast`.

    `@ecopages/codemod` no longer needs TypeScript installed.

## 0.15.1

No changes in this release.

## 0.15.0

No changes in this release.

## 0.14.1

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.1

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.3

No changes in this release.

## 0.12.2

No changes in this release.

## 0.12.1

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.3

No changes in this release.

## 0.11.2

No changes in this release.

## 0.11.1

No changes in this release.

## 0.11.0

### Minor Changes

- [#1342](https://github.com/ecopages/ecopages/pull/1342) [`47f2f15`](https://github.com/ecopages/ecopages/commit/47f2f150f49d87fc23dac7bdcf493b35f9c2c854) Thanks [@andeeplus](https://github.com/andeeplus)! - `migrate-core-entrypoints` drops the argument of `getEcoNavigationRuntime(window)`, which takes none now, and reports an import of the removed `@ecopages/core/dev-toolbar/build-error-contract` subpath, with `subscribeToBuildErrors()` as its replacement, instead of pointing it at `@ecopages/core/client`, which does not export its symbols.

## 0.10.3

No changes in this release.

## 0.10.2

No changes in this release.

## 0.10.1

No changes in this release.

## 0.10.0

### Minor Changes

- [#1252](https://github.com/ecopages/ecopages/pull/1252) [`0860a11`](https://github.com/ecopages/ecopages/commit/0860a117985d907749ac09d108aed04eff6170ce) Thanks [@andeeplus](https://github.com/andeeplus)! - New `migrate-middleware-locals` transform. It moves the `ctx.locals.x = value` assignments of a `FileRouteMiddleware` or `Middleware` into `createMiddleware` and `next({ x: value })`, moves the `locals` a simple dynamic page with a `middleware` list reads unconditionally in `render` into a new `props` hook and drops its `requires`, and prints a migration brief for the cases it leaves: `EcoMiddleware<Context>` forms, assignments it cannot move, pages that still declare `requires` or read `locals` in `render`, and `interface RequestLocals` augmentations of `@ecopages/core`, which type nothing now that the global interface is removed.

- [#1254](https://github.com/ecopages/ecopages/pull/1254) [`bf235ef`](https://github.com/ecopages/ecopages/commit/bf235ef0c62855d861ac432cce44adf30536472a) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `migrate-radiant-bindings` transform for `@ecopages/radiant` 0.10.0, which removed the `$name` companion bindings and the `bind` option. Run `npx @ecopages/codemod migrate-radiant-bindings src`. It rewrites `this.$count` to `this.$.count` in JSX and in plain code, reads of a custom `bind: 'name'` to `this.$.<field>`, removes literal `bind` options, and adds the members it rewrote to the `RadiantElement<{ ... }>` or `RadiantController<{ ... }>` type argument. It reports with file and line what it cannot rewrite safely, such as `defineReactiveBinding`, `shouldAutoBindReactiveMembers`, `ReactiveBindingOption` imports and computed `$` access.

    Add the `migrate-radiant-refs` transform for the ref/query split of `@ecopages/radiant` 0.11.0. Run `npx @ecopages/codemod migrate-radiant-refs src`. Without renaming fields, it rewrites `@query({ ref })` to `@ref()` or `@ref('name')`, `@query({ ref, all: true })` to `@refAll`, `@query({ selector })` to `@query(selector)` or `@queryAll(selector)`, and `createQuery(host, { ... })` to `createQuery(host, selector)` or `createQueryAll(host, selector)`. It drops `cache` and updates the imports. It reports with file and line `cache: true`, `QueryConfig` imports, options it cannot read, `getReactiveMember(...).set(...)`, controller identifiers containing `:`, string `ref` attributes in JSX, and `data-hydration-key` values in files that register controllers. After the run, the CLI explains the change it cannot detect: `@ref`, `@refAll`, `getRef`, `@onEvent({ ref })` and `@bindTo({ ref })` now only see the parts their own host owns.

## 0.9.0

### Patch Changes

- [#1216](https://github.com/ecopages/ecopages/pull/1216) [`48649de`](https://github.com/ecopages/ecopages/commit/48649defc0cdc6158685fa4c93bada71ca2c8719) Thanks [@andeeplus](https://github.com/andeeplus)! - Publish `@ecopages/codemod` to npm with a CLI: run `npx @ecopages/codemod <transform>` from a project to migrate it, with `--list` to see the transforms and jscodeshift flags such as `--dry --print` passed through. The transforms are also importable as `@ecopages/codemod/<transform>`.
