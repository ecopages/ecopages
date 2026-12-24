# Kitchen Sink

One app that uses every Integration and most features of Ecopages. The menu groups its pages by what they show, and `e2e/` checks them.

```bash
pnpm install
pnpm dev:node   # or pnpm dev, which runs on Bun
```

`build:node`, `preview:node` and `start:node` build and serve it on Node; the same names with `:bun` use Bun.

## Shared browser vendors (dev fixture)

Routes `/vendor-share/a` and `/vendor-share/b` exercise the shared-vendor contract: both pages import the same `zod` runtime vendor via `src/data/vendor-share.ts` while keeping thin page modules.

E2E coverage: `e2e/shared-vendors.test.e2e.ts` (runs under `cross-integration-dev-e2e`).

To inspect locally:

1. `pnpm dev`
2. Open `/vendor-share/a`, then `/vendor-share/b`
3. In Network, filter `/assets/vendors` — React and `zod` should each appear once and reuse across navigations

## Dependency discovery fixtures

`/discovery` and `/discovery-explicit` compare imported versus explicit Lit Dependencies. `/discovery-foreign` exercises the same custom element under Kita, and `/discovery-react` verifies imported CSS and React hydration. The parity and preview suites check server shadow markup, delayed browser registration, interactivity, and stylesheet delivery. Registration policy stays explicit in both Lit variants; inference removes the parent Component list and the stylesheet declaration.

E2E coverage for Lit hydration on a fresh dev cache: `e2e/lit-hydration.fresh-dev.test.e2e.ts` (runs under `cross-integration-fresh-dev-e2e` on a private copy of the app with no `.eco`).
