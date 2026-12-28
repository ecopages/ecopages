# Integrations

## Contents

- Stack comparison
- MDX ownership rules
- Ecopages JSX
- React
- Islands, server components and server functions
- Mixing integrations
- Cross-integration rendering

## Stack comparison

| Integration           | Technology                                | Default extension | Primary use                                             |
| --------------------- | ----------------------------------------- | ----------------- | ------------------------------------------------------- |
| Ecopages JSX          | `@ecopages/jsx` + Radiant (on by default) | `.tsx`            | Default: Pages, optional MDX                            |
| KitaJS                | `@kitajs/html`                            | `.kita.tsx`       | String-rendered Pages                                   |
| React                 | React 19                                  | `.tsx`            | Dashboards, rich interactivity                          |
| Solid                 | Solid 2 (`solid-js`, `@solidjs/web`)      | `.tsx`            | Interactive Pages, fine-grained updates                 |
| Lit                   | Web Components                            | `.lit.tsx`        | Portable UI, micro-frontends                            |
| Standalone MDX        | `@ecopages/mdx`                           | `.mdx`            | Third-party JSX runtime with explicit `jsxImportSource` |
| HTML Pages (built in) | Plain HTML                                | `.html`           | Pages with no props or Layout; no plugin needed         |

## Solid

- It is Solid 2: `<Loading>` and `<Errored>` from `solid-js` replace `<Suspense>` and `<ErrorBoundary>`, `createEffect` takes two functions, and JSX types come from `@solidjs/web`. Read `node_modules/solid-js/CHEATSHEET.md` first.
- Type a Page as `eco.page<Props, JSX.Element>` and read `props.name` in the JSX. Do not destructure `props`.
- Load async data with `createMemo(async () => ...)` and read it inside a `<Loading>`. Put `<Errored>` around that `<Loading>`, or one failed part stops the whole Page. The loader's code ships to the browser and runs there too: put no secret or database query in it. `fetch` an API handler instead, or load what only one visitor may see in `props`.
- `<html>`, `<head>` and `<body>` go in the Html template only, and page metadata in `metadata`, not `useHead`.
- Links between hydrating Solid Pages navigate in the browser by default, and the Layouts both Pages declare keep their signals, DOM and context. Turn it off with `solidPlugin({ router: false })`. A Layout must read `props.x` where it uses it, or it shows the first Page's values.
- Details: [/docs/integrations/solid.md](https://ecopages.app/docs/integrations/solid.md).

## MDX ownership rules

Pick the MDX path that matches the owning runtime:

| Runtime                   | Plugin                                                                |
| ------------------------- | --------------------------------------------------------------------- |
| React                     | `reactPlugin({ mdx: {} })`                                            |
| Solid                     | `solidPlugin({ mdx: {} })`                                            |
| Ecopages JSX              | `ecopagesJsxPlugin({ mdx: {} })`                                      |
| Third-party (e.g. KitaJS) | `mdxPlugin({ compilerOptions: { jsxImportSource: '@kitajs/html' } })` |

Standalone `mdxPlugin()` requires `compilerOptions.jsxImportSource`. With `react`, `@ecopages/jsx`, or `@solidjs/web` / `solid-js` it throws; configure `reactPlugin({ mdx })`, `ecopagesJsxPlugin({ mdx })`, or `solidPlugin({ mdx })` instead.

## Ecopages JSX

```typescript
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';

ecopagesJsxPlugin({ mdx: {} });
```

Defaults: `extensions: ['.tsx']`, `radiant: true` (set `radiant: false` when Pages use no Radiant web components), and `.mdx` for MDX when `mdx` is set.

Radiant hydration follows the Ecopages JSX SSR Policy, per Page or Component, not one global hydration bundle.

## React

```typescript
import { reactPlugin } from '@ecopages/react';

reactPlugin({ mdx: {} });
```

A React Page hydrates, and links between React Pages navigate in the browser, without any option. `reactPlugin({ router: false })` makes each link load a full page. With `hydratePages: false` a React Page is static HTML and only components with `island` are interactive. Ecopages writes the hydration scripts and data. Render `<head>` and `<body>{children}</body>` in `src/includes/html.tsx`, never `<body>` in a layout of a hydrating Page: that is an error.

Use React only when the user requests it or a dependency requires the React ecosystem.

## Islands, server components and server functions

**`island`:** `eco.component({ island: true, render })`, with `eco` from `@ecopages/core`, makes one React or Solid component interactive on a Page that does not hydrate. A trigger such as `{ 'on:visible': true }` loads it later. Details: [/docs/integrations/react.md](https://ecopages.app/docs/integrations/react.md#islands), [/docs/integrations/solid.md](https://ecopages.app/docs/integrations/solid.md#islands).

**Server components and server functions** (React, experimental): turn on `reactPlugin({ experimental: { serverComponents: true } })`, then `import { serverComponent, serverFunction } from '@ecopages/react/server'`. A server function, and the `refresh` of a component, take `middleware` with a guard or `anyone`, both from `@ecopages/core`; check in the handler that the record belongs to the caller. Details: [/docs/integrations/react/server-components.md](https://ecopages.app/docs/integrations/react/server-components.md).

## Mixing integrations

Multiple Integrations can coexist in one `eco.config.ts`. A Page belongs to the Integration that registers its extension, and each extension belongs to exactly one Integration, or config fails. React and Ecopages JSX both default to `.tsx`: when you mix them, give one distinct `extensions` (for example `['.react.tsx']`).

- Core adds the `.html` Integration unless one of yours registers `.html`.
- No Integration may register an extension that ends in a role suffix: `.api`, `.file`, `.server` or `.script` before `.ts`, `.tsx`, `.js` or `.jsx`. Config fails naming the Integration.

## Cross-integration rendering

Authoring rule: when a Component renders a Foreign Child (a Component owned by another Integration), wrap it in that Integration's `EcoEmbed`. `@ecopages/ecopages-jsx`, `@ecopages/react`, `@ecopages/solid` and `@ecopages/kitajs` export `./eco-embed`; it wraps `eco.embed()` so the owning renderer renders the subtree.

```tsx
import { EcoEmbed } from '@ecopages/react/eco-embed';

<EcoEmbed component={Widget} props={{ title: 'Hi' }}>
	{children}
</EcoEmbed>;
```

Plain opaque objects (values that would stringify to `[object Object]`) throw at the foreign-subtree queue. Pass already-serialized HTML strings, or use `EcoEmbed`. Template results, markup nodes, arrays, and framework element markers (`$$typeof`) are accepted.

Runtime contract (for custom Integrations): renderers built with `createIntegrationRenderer()` (or `StringMarkupRenderer`) already queue Foreign Children and resolve the queued subtrees in their owning renderers; supply the `renderQueuedChildren` hook if needed.
