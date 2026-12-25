---
'@ecopages/codemod': patch
---

`migrate-core-entrypoints` works in an app: it checks each import against the `@ecopages/core` installed there. Before, it changed no import outside the Ecopages repository. Exports that moved to `@ecopages/core/integration/build`, such as `IntegrationPlugin` and `HmrStrategy`, now go there, and an import whose names went to two entries is split. Install the core version you upgrade to before you run it.
