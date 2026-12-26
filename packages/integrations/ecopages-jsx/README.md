# @ecopages/ecopages-jsx

Integration plugin for [@ecopages/jsx](https://www.npmjs.com/package/@ecopages/jsx) templates in Ecopages. Use it when Ecopages JSX should own `.tsx` routes, Radiant-backed web components, or MDX compiled against the `@ecopages/jsx` runtime.

## Installation

```bash
bun add @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant
```

`@ecopages/jsx` and `@ecopages/radiant` are required peer dependencies for this package.

## Usage

Register the `ecopagesJsxPlugin` in your `eco.config.ts`.

```ts
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';

export default defineConfig({ integrations: [ecopagesJsxPlugin()] });
```

The app needs one HTML template, and a page is a `.tsx` file in `src/pages`:

```tsx
// src/includes/html.tsx
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

export default eco.html<JsxRenderable>({
	render: ({ children, metadata, language = 'en' }) => (
		<html lang={language}>
			<head>
				<title>{metadata.title}</title>
			</head>
			<body>{children}</body>
		</html>
	),
});
```

```tsx
// src/pages/index.tsx
import { eco } from '@ecopages/core';

export default eco.page({
	metadata: () => ({ title: 'Home', description: 'An Ecopages JSX page' }),
	render: () => <h1>Hello from Ecopages JSX</h1>,
});
```

The [Ecopages JSX docs](https://ecopages.app/docs/integrations/ecopages-jsx) list every option.

## What This Integration Owns

- `.tsx` route files by default. Use `extensions` to change the JSX route suffix list.
- Optional Radiant SSR/runtime wiring through the public `@ecopages/radiant` entrypoints.
- Optional `.mdx` routes compiled against the `@ecopages/jsx` runtime.

## Route Extensions

Use `extensions` when JSX routes should use a custom suffix instead of the default `.tsx`.

```ts
ecopagesJsxPlugin({
	extensions: ['.page.tsx'],
});
```

## Streaming

A component can be async, and `<Loading>` from `@ecopages/jsx` marks content that may arrive late. A Dynamic Page with `stream: true` sends the fallback first; every other render waits for the content. See [the Ecopages JSX docs](https://ecopages.app/docs/integrations/ecopages-jsx#streaming) for the limits.

## Radiant Support

Radiant support is on by default: Radiant elements render on the server and hydrate in place in the browser. Set `radiant: false` when the app does not use Radiant web components.

```ts
ecopagesJsxPlugin({
	radiant: false,
});
```

Page and Layout JSX itself does not hydrate. Radiant elements and declared browser scripts add interactivity. See [the Radiant docs](https://ecopages.app/docs/ecosystem/radiant).

### Registered Radiant scripts (`ssr: true`)

Declare custom-element registration once in `dependencies.scripts`. Ecopages JSX preloads entries marked `ssr: true` on the server before render so hosts can SSR without a redundant `import './my-element.script.ts'` in the component file.

```ts
export const ThemeToggle = eco.component({
	dependencies: {
		scripts: [{ src: './theme-toggle.script.ts', ssr: true, lazy: { 'on:interaction': 'mouseenter,focusin,click' } }],
	},
	render: () => <theme-toggle />,
});
```

Keep `import type` when you only need props from the script module. Do not add `ssr: true` to browser-only scripts that touch `window` or `document` without guards.

## MDX Support

Add an `mdx` object to treat `.mdx` files as JSX routes compiled against the `@ecopages/jsx` runtime. Omit the property to disable MDX. Put `remarkPlugins`, `rehypePlugins`, and `recmaPlugins` next to `compilerOptions`, not inside it.

```ts
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';

export default defineConfig({
	integrations: [
		ecopagesJsxPlugin({
			mdx: {
				extensions: ['.mdx', '.md'],
			},
		}),
	],
});
```

## Mixed Rendering

Ecopages JSX can own the page or only a Component inside a page of another Integration. To render a Component of another Integration, or pass children to one, use `EcoEmbed` from `@ecopages/ecopages-jsx/eco-embed`. See [Mixed Rendering](https://ecopages.app/docs/integrations/ecopages-jsx#mixed-rendering).
