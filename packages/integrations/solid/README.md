# @ecopages/solid

Integration plugin for [Solid](https://www.solidjs.com/) 2 in Ecopages. Solid Pages render on the server and hydrate in place in the browser.

## Installation

```bash
pnpm add @ecopages/solid solid-js @solidjs/web
```

It supports `solid-js` and `@solidjs/web` `~2.0.6`. The range is narrow because the package reads the markup Solid writes, which can change between minor versions.

## Usage

```ts
import { defineConfig } from '@ecopages/core/config';
import { solidPlugin } from '@ecopages/solid';

export default defineConfig({ integrations: [solidPlugin()] });
```

Set Solid's JSX types in `tsconfig.json`:

```json
{ "compilerOptions": { "jsx": "preserve", "jsxImportSource": "@solidjs/web" } }
```

Solid owns `.tsx` by default. In an app with another JSX Integration, give it its own extension, and start each file with `/** @jsxImportSource @solidjs/web */`:

```ts
solidPlugin({ extensions: ['.solid.tsx'] });
```

```tsx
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

## Streaming

A Page with `stream: true` sends its shell at once, with the fallback of each `<Loading>`, and then each content as it is ready:

```tsx
export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Report', description: 'Streams its rows' }),
	render: () => (
		<Loading fallback={<p>Loading the report</p>}>
			<Report />
		</Loading>
	),
});
```

A render may take 10 seconds. In a streamed Page, a `<Loading>` that takes longer keeps its fallback. In any other Page the browser renders its content. The Page fails when content outside every `<Loading>` takes longer.

## Beside other Integrations

A Solid Component works as an island on a Page of any other Integration. In a Solid file, render a Component of another Integration with `EcoEmbed`, which types its props:

```tsx
import { EcoEmbed } from '@ecopages/solid/eco-embed';

<EcoEmbed component={ReactChart} props={{ year: 2026 }} />;
```

List it in `dependencies.components`, as in every Integration. The server renders it, and its own Integration runs it in the browser. These limits follow:

- It keeps the props the server rendered it with. With other props it has no HTML, so it shows nothing.
- When Solid removes it and renders it again, it starts from its server HTML. A React Component then no longer responds, so hide it with CSS instead.
- Solid Components among its `children` are static: their buttons do nothing. When Solid renders the Component again, it renders its children in the browser, and those respond.
- A `<Loading>` among its `children` fails when it has to wait. Put it around the Component instead.

## The document head

Set the title and description in the `metadata` of a Page, and other tags in the Html template (`src/includes/html.tsx`). Solid's `useHead` works in the Html template only. In a Page, a Layout or an island it fails on the server.

## Development

An edit to a module that exports only components appears in the running page. The state inside the edited component starts again and the rest stays. An edit to a Page, a Layout or any other module reloads the page.

## What a Page sends to the browser

- What the `props` of the Page returned, its Params and Query, and the props of its Layouts. Request `locals` never leave the server.
- The props of each island.
- The code of each loader, such as the function in a `createMemo`, and of the modules it imports. Put no API key, database query or other secret in one.
- The value of each async computation the server waited for, so the browser does not ask for it again.
- For an error, a general message. In production, Solid keeps the message of a server error out of the document.

Props travel as JSON. Pass strings, finite numbers, booleans, `null`, and plain objects or arrays of them. A `Date`, a `Map`, `NaN` or a function would arrive changed or not at all, so it is an error in development that names the prop.
