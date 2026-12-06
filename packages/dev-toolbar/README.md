# @ecopages/dev-toolbar

Development-only browser toolbar for Ecopages. Mounts during `ecopages dev` and does not ship to production builds.

User-facing docs: [Dev toolbar](https://ecopages.dev/docs/core/dev-toolbar) (enablement, manifest, built-in apps).

## Install

Add the package to your app and opt in from config:

```ts
import { defineConfig } from '@ecopages/core/config';
import { devToolbar } from '@ecopages/dev-toolbar/config';

export default defineConfig({ devToolbar: devToolbar() });
```

```bash
pnpm add -D @ecopages/dev-toolbar
```

During `ecopages dev`, the toolbar loads from `/assets/vendors/` and reads the dev manifest for the Deps panel. The toolbar uses the app's `@ecopages/core` peer dependency. Restart the dev server after toolbar client changes.

`@ecopages/dev-toolbar` mirrors the core manifest contract in `src/api/manifest-contract.ts`. The manifest contract test checks the mirror against core.

Disable per project with `devToolbar: { enabled: false }`, or per process with `ECOPAGES_DEV_TOOLBAR=false`.

## Built-in apps

- **Build errors** — opens automatically on HMR errors, reveals stealth mode, lists distinct messages as text, and shows an error count badge; any non-error HMR event clears messages and the badge
- **Navigation** — route timing archive, initial load, client navigation latency, HMR status, and page Integration (the current owner reported by core's navigation coordinator); writes `#__ECO_DEV_NAV_TELEMETRY__` in `document.head` (with `data-eco-persist`) for machine/AI debug
- **Deps** — Page Browser Graph entry/chunk assets, vendor URLs, lazy-load hints
- **Islands** — inspect island hosts stamped with `data-eco-island`, including SSR-emitted React `<eco-island>` hosts; repeated component instances are shown independently and hydration status reports `hydrated` (via `data-eco-hydrated` or verified component update completion), `registered` (for defined custom elements awaiting update completion), or `ssr-only`
- **A11y** — axe-core audit (with built-in fallback checks) and in-page highlights
- **Settings** — dock placement (top, bottom, left, right), stealth mode, and documentation link

## Bring your own dev toolbar

Core loads the configured package from `/assets/vendors/` and injects `#__ECO_DEV_MANIFEST__` per Page. Your package owns the dock UI and panels.

To replace this reference toolbar:

1. Create a client package that exports a browser bootstrap module. Declare `@ecopages/core` as a peer dependency if the package imports it.
2. Set `devToolbar.package` in `eco.config.ts` (use `defineDevTool` from `@ecopages/core/dev-client` for BYO packages).
3. Fork or copy this package if you want Radiant panels, manifest readers, and stealth dock behavior.

`@ecopages/dev-toolbar` is the reference implementation.

Custom clients take build errors with `subscribeToBuildErrors(listener)` from `@ecopages/core/dev-client`. The listener receives `{ messages, claim }` on every report, every clear (an empty list) and at once when it subscribes while errors are active; calling `claim()` synchronously suppresses the in-page fallback. Unsubscribe when unmounting.

## Package layout

- `src/bootstrap.ts` — injects toolbar CSS into `document.head`, boots navigation telemetry, and mounts `eco-dev-toolbar`; the telemetry runtime is module state, evaluated once per document
- `src/runtime/navigation-events.ts` — shares core's navigation lifecycle event names and one DOM listener across toolbar apps, removing it when the final subscriber unmounts
- `src/runtime/navigation-telemetry.ts` — reads the current owner from `getOwnerState()` so browser and React router ownership is reported consistently
- `src/shell/eco-dev-toolbar.tsx` — Radiant light-DOM host (JSX `render()`, no shadow root); panel positioning is pure CSS
- `src/shell/motion.ts` — WAAPI motion for stealth dock reveal only; panel show/hide is CSS
- `src/apps/*-panel.tsx` — Radiant JSX panels (navigation, deps, islands, a11y, settings)
- `src/api/manifest-contract.ts` — browser-local mirror of the core dev manifest contract
- `src/api/dev-manifest.ts` — internal DOM read/write for `#__ECO_DEV_MANIFEST__`
- `src/api/types.ts` — the badge type
- `src/shell/` — custom element host, SVG icons, styles, and `ensureDevToolbarStyles()` (optional CSS override for BYO toolbars)
