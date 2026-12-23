# @ecopages/kitajs

Integration plugin for [KitaJS](https://kitajs.org/html/) HTML in Ecopages. Use it when Kita should own `.kita.tsx` routes, page shells, and document shells in HTML-first apps.

## Installation

```bash
bun add @ecopages/kitajs @kitajs/html
```

`@kitajs/html` 5 is a required peer dependency of this package.

## Usage

Import and register the `kitajsPlugin` in your `eco.config.ts`.

```ts
import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';

export default defineConfig({ integrations: [kitajsPlugin()] });
```

## What This Integration Owns

- `.kita.tsx` route files.
- Page, layout, and document shells rendered by `@kitajs/html`.
- HTML-first outer shells that host nested foreign subtrees from other integrations.

`KitaRenderer` is built with core's `createIntegrationRenderer()` factory, and core owns the common route and document-shell pipeline.

## Streaming

`AutoSuspense` from `@kitajs/html/suspense` works in Pages, Layouts, the Html template and Components. A Page with `stream: true` sends each fallback first; any other render puts the content in place. See the [Kita docs](https://ecopages.app/docs/integrations/kitajs#streaming).

## Mixed Rendering

Kita works well as the outer renderer in mixed apps. When a Kita-owned page encounters a nested foreign child from another integration, Ecopages resolves that foreign subtree with its owning renderer and inserts the resulting HTML back into the Kita shell.

Important:

- Components that may render foreign children must declare those children in `config.dependencies.components`.
- Ecopages validates mixed-renderer ownership from declared dependencies during render preparation instead of inferring every foreign child from rendered HTML.
- Route-level dependency resolvers can supply Components at request time; Kita includes those resolved roots through the shared string renderer when deciding whether a Foreign Subtree needs handoff.
- Kita remains an HTML-first outer shell. Same-integration Kita children do not go through a separate universal child serialization contract.
