# @ecopages/react-server

React server components and server functions for [`@ecopages/react`](https://ecopages.app/docs/integrations/react). `serverComponent()` renders on the server only, and the browser gets none of its code. `serverFunction()` runs on the server when browser code calls it. Experimental: the API may change in a minor version.

**What a guard does not protect.** A guard on a Page does not protect the functions the Page uses: anyone can call them without opening it, so each function has its own. And a guard knows who calls, not what they ask for: check in the handler that the record belongs to the caller. The guard and `check` of a component's `refresh` do not run when a Page renders the component: the Page decides who sees it.

## Installation

```bash
bun add @ecopages/react-server react-server-dom-parcel
```

`react-server-dom-parcel` is React's own package, and must have exactly the version of `react`, 19.3.1 or later. `@ecopages/react`, `react` and `react-dom` are required peer dependencies.

## Usage

Configure the plugin in your `eco.config.ts`:

```ts
import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { serverComponents } from '@ecopages/react-server/plugin';

export default defineConfig({
	integrations: [reactPlugin({ serverComponents: serverComponents() })],
});
```

Then declare a server component, and use it in a page as any other:

```tsx
import { serverComponent } from '@ecopages/react-server';
import { z } from 'zod';
import { db } from './db';

export const Product = serverComponent({
	input: z.object({ id: z.string() }),
	render: async ({ id }) => <h2>{(await db.product(id)).name}</h2>,
});
```

The [Server components docs](https://ecopages.app/docs/integrations/react-server) cover interactive parts, refresh, server functions and who may call them, limits, runtimes and React security updates.
