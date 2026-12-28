# @ecopages/solid

[Solid](https://www.solidjs.com/) 2 in Ecopages: Solid Pages that stream and hydrate in place, and Solid islands on Pages of another Integration.

## Installation

```bash
bun add @ecopages/solid solid-js @solidjs/web
```

`solid-js` and `@solidjs/web` `~2.0.6` are required peer dependencies. The range is narrow because the package reads the markup Solid writes, which can change between minor versions.

## Usage

Register the plugin in your `eco.config.ts`:

```ts
import { defineConfig } from '@ecopages/core/config';
import { solidPlugin } from '@ecopages/solid';

export default defineConfig({ integrations: [solidPlugin()] });
```

Pass `mdx: {}` (or remark/rehype/recma plugin options) to compile `.mdx` Pages and imported MDX modules with Solid 2:

```ts
export default defineConfig({ integrations: [solidPlugin({ mdx: {} })] });
```

Set Solid's JSX types in `tsconfig.json`:

```json
{ "compilerOptions": { "jsx": "preserve", "jsxImportSource": "@solidjs/web" } }
```

The Html template renders the document:

```tsx
// src/includes/html.tsx
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

export default eco.html<JSX.Element>({
	render: (props) => (
		<html lang="en">
			<head>
				<title>{props.metadata.title}</title>
			</head>
			<body>{props.children}</body>
		</html>
	),
});
```

A Page is a `.tsx` file in `src/pages`, and the whole Page hydrates:

```tsx
// src/pages/index.tsx
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

function Counter() {
	const [count, setCount] = createSignal(0);
	return <button onClick={() => setCount(count() + 1)}>Clicked {count()} times</button>;
}

export default eco.page<object, JSX.Element>({
	metadata: () => ({ title: 'Home', description: 'A Solid Page' }),
	render: () => <Counter />,
});
```

## Navigation

Links between Solid Pages navigate in the browser, and the Layouts both Pages declare keep their state. `solidPlugin({ router: false })` turns that off, and `useRouter` from `@ecopages/solid/router` navigates from code. See [Client router](https://ecopages.app/docs/integrations/solid#client-router).

## What a Page sends to the browser

- Its props, with Params and Query, the props of its Layouts and those of each island. They travel as JSON.
- The code of each loader, such as the function in a `createMemo`, and of the modules it imports, with the value the server got from it. Put no API key, database query or other secret in one.

Request `locals` stay on the server.

Solid Island Hosts inserted by a DOM swap hydrate when the bootstrap and hydration data are available. An owner that temporarily detaches a nested host keeps its state.

The [Solid docs](https://ecopages.app/docs/integrations/solid) cover streaming, other Integrations in one app, props, where private code goes and the differences from React.
