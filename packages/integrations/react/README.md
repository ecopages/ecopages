# @ecopages/react

[React 19](https://react.dev/) in Ecopages: server rendering, hydrated React pages, and React islands inside pages of another integration.

## Installation

```bash
bun add @ecopages/react react react-dom
bun add -d @types/react @types/react-dom
```

`react`, `react-dom` and their types, version 19, are required peer dependencies.

## Usage

Configure the plugin in your `eco.config.ts`:

```ts
import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';

export default defineConfig({ integrations: [reactPlugin()] });
```

The HTML template renders the document, and a page is a `.tsx` file in `src/pages`:

```tsx
// src/includes/html.tsx
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

export default eco.html<ReactNode>({
	render: ({ children, metadata }) => (
		<html lang="en">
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
	metadata: () => ({ title: 'Home', description: 'A React page' }),
	render: () => <h1>Hello from React</h1>,
});
```

The server renders every React page. The browser hydrates the whole page, and links between React pages navigate without a full load. Set `router: false` to load a full page on each link, or `hydratePages: false` for static pages with islands. The [React docs](https://ecopages.app/docs/integrations/react) list the options and cover hydration, streaming, server-only code and `ClientOnly`.

## Component-Level Islands

A React component inside a component of another integration is an island. On a React Page that does not hydrate, a component is one when it says so:

```tsx
export const AddToCart = eco.component({
	island: true, // or { 'on:visible': true }, { 'on:idle': true }, { 'on:interaction': 'mouseenter,focusin' }
	render: ({ productId }: { productId: string }) => <AddToCartButton productId={productId} />,
});
```

A trigger delays the code of the island and its hydration. A click made before the island hydrates is kept and runs once it has, with or without a trigger; a strict Content Security Policy has to [allow the script](https://ecopages.app/docs/integrations/react#islands) that records it. A submit is kept only on an island with a trigger, once the island's script has run. Props travel as JSON, and the island takes no children and renders one root element. See [Islands](https://ecopages.app/docs/integrations/react#islands).

For component-level islands, Ecopages React uses this contract:

- SSR output preserves the authored DOM structure (no unnecessary wrapper elements).
- A stable island host contract is stamped on the component SSR root via core (`data-eco-island`, `data-eco-island-integration`, `data-eco-component-id`, optional `data-eco-component-key` / `data-eco-props`).
- Each island file is one entry of the browser build, whatever number of components it exports, and each host hydrates the export whose identity matches the `data-eco-component-ref` it carries.
- The island runtime keeps the SSR host and its children in place and hydrates that host with `hydrateRoot()`. The host uses `display: contents` so it does not introduce an extra layout box. Full-page hydration paths also use `hydrateRoot()`.
- React Island Hosts inserted by a DOM swap hydrate when the bootstrap is present. A nested host retains its state if its owner detaches and reinserts it.
- In browser tests, wait for `body[data-eco-hydrated]` to see when the React Page root has committed. The marker clears when the root is cleaned up or the server HTML is restored.
- Hydration runs from two static bootstraps, `@ecopages/react/page-bootstrap` (or the router's) and `@ecopages/react/island-bootstrap`, which load on Pages with a React Page root or an eager React Island Host, respectively. Islands with a trigger use a third, `@ecopages/react/late-island-bootstrap`, which loads no React until a trigger fires. Nothing is generated per Page or island: the bootstrap reads `__ECO_PAGE_DATA__` or the host's attributes, imports the Page or island module they name, and hydrates it. Outside HMR the bootstraps and every Page and island module are entries of one grouped browser build (the app-wide build in production), so React and the lifecycle are content-hashed chunks the entries share and a page loads React once; the Page and island modules are preloaded with their static chunks. With HMR a bootstrap is served from the vendor graph and a module at its dev transform URL. No server process compiles a bootstrap, so `ecopages start` serves islands from the bundled server.
- In `ecopages dev`, an edit to a React component module is applied in place with React Fast Refresh, and each component keeps its state. A module refreshes only when it exports components and nothing else, `eco.component` declarations included; any other edit updates the Page. A React island on a page that another Integration renders refreshes in place too when its module exports only components, the Html template does not import it, and no page that imports it rendered React as plain HTML; otherwise the edit reloads that page. `react-refresh` is loaded only in development.

> [!TIP]
> **Client-side navigation:**
> `useRouter()` from `@ecopages/react/router` navigates from code, and `reactPlugin({ router: { ... } })` takes the router's options. See [React Router](https://ecopages.app/docs/ecosystem/react-router).

## MDX Support

The React plugin includes built-in MDX support. Add an `mdx` object to enable it; omit the property to disable MDX. You can write `.mdx` pages alongside `.tsx` pages with unified client-side routing, hydration, and HMR. Put `remarkPlugins`, `rehypePlugins`, and `recmaPlugins` next to `compilerOptions`, not inside it.

```ts
import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';

export default defineConfig({
	integrations: [
		reactPlugin({
			mdx: {
				remarkPlugins: [],
				rehypePlugins: [],
				recmaPlugins: [],
			},
		}),
	],
});
```

## Mixed Rendering

React can own the page, or render components inside a page of another integration. It can also use a Page, Layout or Html template of another integration, whose output must be an HTML string.

Foreign Children that a component imports directly from a local file are discovered. Declare the others, such as those behind an `export *` barrel or in a package, in `dependencies.components`, and render them with `EcoEmbed` from `@ecopages/react/eco-embed`.

## Server Components (experimental)

`serverComponent()` renders on the server only, and the browser gets none of its code. `serverFunction()` runs on the server when browser code calls it. The API may change in a minor version.

Install `react-server-dom-parcel`, React's own package, at exactly the version of `react`, 19.3.1 or later, and turn the option on:

```ts
reactPlugin({ experimental: { serverComponents: true } });
```

Then declare a server component, and use it in a page as any other:

```tsx
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { db } from './db';

export const Product = serverComponent({
	input: z.object({ id: z.string() }),
	render: async ({ id }) => <h2>{(await db.product(id)).name}</h2>,
});
```

**What a guard does not protect.** A guard on a Page does not protect the functions the Page uses: anyone can call them without opening it, so each function has its own. And a guard knows who calls, not what they ask for: check in the handler that the record belongs to the caller. The guard and `check` of a component's `refresh` do not run when a Page renders the component: the Page decides who sees it.

The [Server components docs](https://ecopages.app/docs/integrations/react/server-components) cover interactive parts, refresh, server functions and who may call them, limits, runtimes and React security updates.

## Server-Only Code

Pages can import databases, Node built-ins and other server code for `props`, `middleware` and the other server-only page options: the browser build removes those options and the code only they use. Code the browser needs that uses a server-only import fails the build. See [Server-only code](https://ecopages.app/docs/integrations/react#server-only-code).
