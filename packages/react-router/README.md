# @ecopages/react-router

Client-side SPA router for Ecopages React applications. Features single-page application navigation while preserving all the benefits of Server-Side Rendering (SSR).

## Features

- **SSR preserved**: Initial loads are fully server-rendered.
- **Opt-in via config**: A single line in your config enables SPA navigation across all pages.
- **Layout persistence**: Shared layouts stay mounted while page content swaps.
- **Standard links**: Works with regular `<a>` tags.
- **Head sync**: Automatically updates document metadata `<head>` during navigation.
- **View Transitions**: Built-in support for the browser View Transitions API.

The core navigation pipeline shares document fetching, parsing, caching, head reconciliation, script activation, named view transitions, and lifecycle events with `@ecopages/browser-router`. React-router supplies the page swap by rendering the next React page into the existing root and handles scroll restoration through the shared post-swap hook. Like the Browser Router, it dispatches `eco:page-load` once on first load and after each committed navigation, skipping it only when a newer navigation began before the frame.

## Cross-Runtime Handoff

`@ecopages/react-router` only performs SPA updates for React-managed documents. When a navigation resolves to a non-React document, it will:

- hand the already-fetched HTML document to `@ecopages/browser-router` when browser-router is registered on the page
- fall back to a normal document navigation when browser-router is not present

This keeps React-router focused on React rendering while still allowing mixed React and non-React pages to transition without a second fetch when browser-router is active.

## Installation

```bash
bun add @ecopages/react-router
```

## Quick Start

Pass the router adapter to the React plugin in your `eco.config.ts`:

```typescript
import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';

export default defineConfig({ integrations: [reactPlugin({ router: ecoRouter() })] });
```

SPA navigation is now enabled for all React pages in your project.

If your site mixes React pages with non-React pages, you can also run `@ecopages/browser-router` on the non-React shell. React-router will hand off non-React navigations to browser-router when it is available.

## Usage

### Layouts (Optional)

Configure your page with a layout to keep UI (headers, navs, sidebars) mounted across navigations. A layout is a plain function typed with `LayoutProps`, or an `eco.layout()` result when it declares browser scripts:

```tsx
// src/layouts/base-layout.tsx
import type { LayoutProps } from '@ecopages/core';
import type { ReactNode } from 'react';

export function BaseLayout({ children }: LayoutProps<ReactNode>) {
	return (
		<>
			<header>My Site</header>
			<main>{children}</main>
		</>
	);
}

// src/pages/index.tsx
import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	render: () => <h1>Welcome</h1>,
});
```

#### Nested layouts and shared parents

Pages declare an outer→inner stack with `layout: [Outer, Inner]` on `eco.page()`. Layouts persist by reference: a layout module has one URL in development and production, so every page that imports a layout gets the same function, and React keeps a tier mounted while consecutive pages pass the same function at the same position. Two routes such as `[AppShell, DocsSection]` and `[AppShell, SettingsSection]` share one mounted **AppShell** instance when `persistLayouts` is enabled (the default with `ecoRouter()`): React state in the shell survives SPA navigation while the inner tier swaps.

An HMR update to a layout imports a new module version, so the new function replaces the mounted tier. With `persistLayouts: false`, every page change remounts its layouts.

```tsx
// src/pages/docs/index.tsx
import { eco } from '@ecopages/core';
import { AppShell } from '../../layouts/app-shell';
import { DocsSection } from '../../layouts/docs-section';

export default eco.page({
	layout: [AppShell, DocsSection],
	render: () => <h1>Docs</h1>,
});

// src/pages/settings/index.tsx — imports the same AppShell function
import { eco } from '@ecopages/core';
import { AppShell } from '../../layouts/app-shell';
import { SettingsSection } from '../../layouts/settings-section';

export default eco.page({
	layout: [AppShell, SettingsSection],
	render: () => <h1>Settings</h1>,
});
```

### Links

Standard relative links are intercepted natively. To bypass the router and force a hard reload, use the `data-eco-reload` attribute.

If the router's HTML request gets a non-2xx response, it falls back to a full document navigation so the browser receives the server's error status. Redirects that finish with a 2xx response remain eligible for client-side navigation.

```tsx
// SPA navigation (intercepted)
<a href="/about">About</a>

// Force full reload
<a href="/external" data-eco-reload>External</a>
```

### Programmatic Navigation

```tsx
import { useRouter } from '@ecopages/react-router';

const MyComponent = () => {
	const { navigate, isNavigating } = useRouter();

	return (
		<button onClick={() => navigate('/about')} disabled={isNavigating}>
			Go to About
		</button>
	);
};
```

`navigate(url)` pushes a history entry like following a link, so the address bar updates and back returns to the previous page. Pass `navigate(url, { replace: true })` to replace the current entry instead.

## View Transitions

The router automatically integrates with the [View Transitions API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transitions_API).

When enabled (default), the router opts the document out of the UA root view-transition group and only runs `startViewTransition` for `data-view-transition` shared-element morphs. Set `viewTransitions: false` to disable entirely.

**Visual regression check:** dark background page → SPA navigate → no lighter flash with defaults.

To animate elements between pages using Shared Element Transitions, mark them with a unique `data-view-transition` id that matches across both pages:

```tsx
// List Page
<img src={post.image} data-view-transition={`hero-${post.id}`} />

// Detail Page
<img src={post.image} data-view-transition={`hero-${post.id}`} />
```

By default, we impose a "clean morph", disabling default cross-fade ghosting. To use standard crossfades on elements, opt-out:

```tsx
<div data-view-transition="my-hero" data-view-transition-animate="fade">
	...
</div>
```

## Page data protocol

Router-enabled documents emit a JSON script that SPA navigation reads without parsing hydration JavaScript:

```html
<script id="__ECO_PAGE_DATA__" type="application/json">
	{
		"schemaVersion": 2,
		"moduleUrl": "/assets/pages/about.js",
		"props": { "params": {}, "query": {} }
	}
</script>
```

In a React HTML shell, pass the transport field explicitly:

```tsx
import { EcoPropsScript } from '@ecopages/react-router';

render: ({ children, metadata, headContent, language = 'en', pageProps, pageModuleUrl }) => (
	<html lang={language}>
		<head>
			{/* … */}
			<EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />
		</head>
		<body>{children}</body>
	</html>
);
```

Important:

- Hydration imports the Page module at envelope `moduleUrl` and renders it with envelope `props`; navigation reads the same `moduleUrl` to discover the module of the next document.
- Pass `HtmlTemplateProps.pageModuleUrl` into `<EcoPropsScript moduleUrl={...} />`.
- `pageModuleUrl` is transport-only; it is not page component state.
- For the live document, if `#__ECO_PAGE_DATA__` yields no valid envelope `moduleUrl`, discovery uses the active Page module URL that hydration published.
- An HMR reload discovers the Page module from the fetched document like a navigation: the dev server names the Page by the URL its importers name, so the reload does not create a second instance.
- To wait for hydration in a browser test, use `body[data-eco-hydrated]`. The Page root gains the attribute after React's first commit and loses it on cleanup.

## How It Works

The router relies on **HTML-First** navigation to sync perfectly with SSR:

1. **SSR**: Initial page arrives completely rendered.
2. **Hydration**: Client hydrates and the router attaches.
3. **Navigation**: On click, `resolveReactNavigation` returns an explicit outcome:
    - `spa`: core fetches and parses HTML → read `#__ECO_PAGE_DATA__` → dynamic-import `moduleUrl` → the shared pipeline reconciles `<head>` and runs the React page swap inside a named view transition when enabled.
    - `handoff`: fetched document has no React page module → coordinator hands off to browser-router (hard `assign` if handoff fails).
    - `hard-navigation`: static-asset URL, failed fetch, or a page module that fails to load or evaluate (the error is logged) → `location.assign` / `location.href`.
    - `stale`: a newer navigation superseded this attempt.
    - A render error after a committed navigation, such as a `React.lazy` chunk that fails to load, also becomes a full navigation to the destination URL, so the document is never left empty (coordinator and HMR reloads count as navigations). After that first navigation, any later render error in the Page on screen reloads the document the same way, so client state in that document is lost. The router does not reload when the error happens before its first navigation, such as a failing lazy chunk while the first Page hydrates: reloading there would loop for as long as the failure lasts. Without a Page-level error boundary, React tears the root down and `@ecopages/react` puts the server HTML back, readable but no longer interactive. A Page-level error boundary around the entry catches the error first: the rest of the Page stays, the boundary fallback is shown, and the router still does not reload.
    - `isNavigating` clears on every non-stale terminal (including handoff and hard fallback); stale attempts leave it for the newer owner.

Coordinator-driven reloads fetch the current HTML instead of reusing prefetched navigation content, and keep the active URL fragment. A reload with `clearCache` also removes the current document and redirect target from the shared navigation cache.
