# @ecopages/react-server

Server components and server functions for React Pages in [Ecopages](https://ecopages.app). Experimental: the API may change in a minor version.

- `serverComponent()` renders on the server only. The browser gets its HTML and none of its code.
- `serverFunction()` runs on the server when browser code calls it. It says who may call it, or the build fails.

**What a guard does not protect.** A guard on a Page does not protect the functions the Page uses: anyone can call them without opening it, so each function has its own. And a guard knows who calls, not what they ask for: check in the handler that the record belongs to the caller.

## Installation

```bash
pnpm add @ecopages/react-server react-server-dom-parcel
```

`react-server-dom-parcel` is React's own package for the format server components travel in. No Parcel is installed or used. Its version must be exactly the version of `react`, and the build says so when it is not.

```ts
import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
import { serverComponents } from '@ecopages/react-server/plugin';

export default defineConfig({
	integrations: [reactPlugin({ router: ecoRouter(), serverComponents: serverComponents() })],
});
```

## Usage

```tsx
import { serverComponent } from '@ecopages/react-server';
import { z } from 'zod';
import { AddToCart } from './add-to-cart';
import { db } from './db';

export const Product = serverComponent({
	input: z.object({ id: z.string() }),
	render: async ({ id }) => {
		const product = await db.product(id);
		return (
			<section>
				<h2>{product.name}</h2>
				<AddToCart id={id} />
			</section>
		);
	},
});
```

`AddToCart` is an island: `eco.component({ island: true, render })` in a file of its own. The full guide is in [Server components](https://ecopages.app/docs/integrations/react-server).

## Runtimes

`ecopages build` and `ecopages start` are tested on Node and Bun, and `ecopages dev` on Node.

## React security updates

`react` and `react-server-dom-parcel` are peer dependencies, so the app decides their version, and a fix in React does not wait for an Ecopages release:

```bash
pnpm update react react-dom react-server-dom-parcel
```

Then build and deploy again: a production build contains the code of `react-server-dom-parcel`.
