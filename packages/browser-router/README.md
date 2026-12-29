# @ecopages/browser-router

Client-side navigation and view transitions for server-rendered Ecopages pages. It intercepts same-origin link clicks and GET form submissions, fetches the next page, and updates the DOM with [morphdom](https://github.com/patrick-steele-idem/morphdom) instead of loading a new document.

- **Persistence**: elements with `data-eco-persist` keep their state across navigations.
- **Prefetching**: links are prefetched on hover and focus.
- **View Transitions**: shared elements are animated between pages.
- **Lifecycle events**: `eco:before-swap`, `eco:after-swap` and `eco:page-load`.

> [!WARNING]
> Pages that React or Solid hydrates as a whole use the router of [@ecopages/react](https://ecopages.app/docs/ecosystem/react-router) or [@ecopages/solid](https://ecopages.app/docs/integrations/solid#client-router) instead. Islands work with this router. A site with both kinds of pages can use both routers, which hand navigations to each other.

## Installation

```bash
bun add @ecopages/browser-router
```

Peer dependency: `@ecopages/core`.

## Usage

Create the router in a script that every page loads, such as `src/layouts/base-layout.script.ts`. Pages without it use normal document navigation.

```ts
import { createRouter } from '@ecopages/browser-router/client';

const router = createRouter({
	viewTransitions: true,
	scrollBehavior: 'auto',
});
```

Declare the script on the layout:

```tsx
// src/layouts/base-layout.tsx
import { eco } from '@ecopages/core';

export const BaseLayout = eco.layout({
	dependencies: { scripts: ['./base-layout.script.ts'] },
	render: ({ children }) => <main>{children}</main>,
});
```

All options are optional. Load the script at the same place in the `<head>` of every page: a different order makes the browser load stylesheets again.

Navigate from code with `router.navigate('/new-page')`, or `router.navigate('/new-page', { replace: true })` to replace the history entry.

To load a full page instead, mark a link, a form or its submit button with `data-eco-reload`:

```html
<a href="/logout" data-eco-reload>Logout</a>
```

Mark an element with the same key on each page to keep it:

```html
<audio controls src="/music.mp3" data-eco-persist="player"></audio>
```

The [Browser Router docs](https://ecopages.app/docs/ecosystem/browser-router) cover every option, custom elements, scripts on navigation, prefetching and its cache, GET forms, view transitions and events.
