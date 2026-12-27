# @ecopages/react-router

Client-side navigation for the pages React renders in Ecopages.

- The server renders every page in full on the first load.
- Works with regular `<a>` tags, without a link component.
- Layouts stay mounted while the page changes.
- Shared elements are animated with the View Transitions API.

## Installation

```bash
bun add @ecopages/react-router @ecopages/react react react-dom
```

Peer dependencies: `@ecopages/core` and [`@ecopages/react`](../integrations/react/README.md).

## Usage

Pass the router to the React plugin in `eco.config.ts`:

```typescript
import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';

export default defineConfig({ integrations: [reactPlugin({ router: ecoRouter() })] });
```

Every React page then hydrates and navigates on the client. Mark a link with `data-eco-reload` to load the full page instead:

```tsx
<a href="/about">About</a>
<a href="/logout" data-eco-reload>Log out</a>
```

`useRouter()` navigates from code. While the server renders, `isNavigating` is `false` and `navigate` throws, so call it from an event handler or an effect. In the browser the hook throws in an app without `ecoRouter()` and in a React island on a page of another Integration.

If the site also has pages without React, run [`@ecopages/browser-router`](../browser-router/README.md) on them. The two routers hand navigations to each other.

The [React Router docs](https://ecopages.app/docs/ecosystem/react-router) cover the options, nested layouts, view transitions, scroll positions, errors and custom routers.
