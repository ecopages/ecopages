# @ecopages/dev-toolbar

Development-only browser toolbar for Ecopages. Mounts during `ecopages dev` and does not ship to production builds.

User-facing docs: [Dev toolbar](https://ecopages.app/docs/core/dev-toolbar) (enablement, manifest, built-in apps).

## Install

```bash
pnpm add -D @ecopages/dev-toolbar
```

Then turn it on in `eco.config.ts`:

```ts
import { defineConfig } from '@ecopages/core/config';
import { devToolbar } from '@ecopages/dev-toolbar/config';

export default defineConfig({ devToolbar: devToolbar() });
```

During `ecopages dev`, the toolbar loads from `/assets/vendors/` and reads the dev manifest for the Deps panel. The toolbar uses the app's `@ecopages/core` peer dependency.

Disable it in the project with `devToolbar: devToolbar({ enabled: false })`, or for one process with `ECOPAGES_DEV_TOOLBAR=false`.

## Built-in apps

- **Build errors** — opens automatically on HMR errors, reveals stealth mode, lists distinct messages as text, and shows an error count badge; any non-error HMR event clears messages and the badge
- **Navigation** — route timing archive, initial load, client navigation latency, HMR status, and page Integration (the current owner reported by core's navigation coordinator); writes `#__ECO_DEV_NAV_TELEMETRY__` in `document.head` (with `data-eco-persist`) for machine/AI debug
- **Deps** — Page Browser Graph entry/chunk assets, vendor URLs, lazy-load hints
- **Islands** — inspect island hosts stamped with `data-eco-island`, including SSR-emitted React `<eco-island>` hosts; repeated component instances are shown independently and hydration status reports `hydrated` (via `data-eco-hydrated` or verified component update completion), `registered` (for defined custom elements awaiting update completion), or `ssr-only`
- **A11y** — axe-core audit (with built-in fallback checks) and in-page highlights
- **Settings** — dock placement (top, bottom, left, right; default bottom), stealth mode (on by default: the dock hides when idle), and documentation link

## Bring your own dev toolbar

Core loads the configured package from `/assets/vendors/` and injects `#__ECO_DEV_MANIFEST__` per Page. Your package owns the dock UI and panels.

To replace this reference toolbar:

1. Create a client package that exports a browser bootstrap module. Declare `@ecopages/core` as a peer dependency if the package imports it.
2. Set `devToolbar.package` in `eco.config.ts` (use `defineDevTool` from `@ecopages/core/dev-client` for BYO packages).
3. Fork or copy this package if you want Radiant panels, manifest readers, and stealth dock behavior.

`@ecopages/dev-toolbar` is the reference implementation.

Custom clients take build errors with `subscribeToBuildErrors(listener)` from `@ecopages/core/dev-client`. The listener receives `{ messages, claim }` on every report, every clear (an empty list) and at once when it subscribes while errors are active; calling `claim()` synchronously suppresses the in-page fallback. Unsubscribe when unmounting.

## How it works

The modules of the client and how they fit together are on the [Dev Toolbar client](../../apps/docs/src/content/dev/dev-toolbar-client.mdx) developer page.
