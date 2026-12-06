---
'@ecopages/core': minor
'@ecopages/react': patch
'@ecopages/dev-toolbar': patch
---

The development browser API moves from `@ecopages/core/client` to the new `@ecopages/core/dev-client`, so a server-rendered package that imports the client navigation helpers, such as `@ecopages/react-router`, no longer loads HMR or dev toolbar code at a production start. `@ecopages/core/client` keeps the navigation, scroll, view transition and rerun script helpers, `IS_PRODUCTION_BUILD` and `setActivePageModule`.

Breaking, acceptable before 1.0: import these from `@ecopages/core/dev-client`: `registerHmrHandler`, `HmrHandler`, `isHmrConnected`, `reportHydrationDuration`, `readHydrationDuration`, `reportBuildError`, `subscribeToBuildErrors`, `BuildErrorListener`, `BuildErrorSnapshot`, `recoverRefusedImport`, `getHmrUpdateBatch`, `defineDevTool`, `DefineDevToolOptions`, `DEV_MANIFEST_ELEMENT_ID`, `DevManifestAsset`, `DevManifestPageBrowserGraph` and `EcoDevManifest`.

Before:

```ts
import { defineDevTool, registerHmrHandler, subscribeToBuildErrors } from '@ecopages/core/client';
```

After:

```ts
import { defineDevTool, registerHmrHandler, subscribeToBuildErrors } from '@ecopages/core/dev-client';
```
