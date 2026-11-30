---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/react-router': minor
---

Core no longer generates JavaScript text for a Browser Script to bundle. A script is a file or a package, so every entry of the app-wide browser build is a real source path and its dependency key is that path; an inline `content` script is written as authored and never processed, cached or recorded in the Processed Asset Ledger.

Breaking for Integration authors: the `content` script processor and the `InlineContentScriptAsset` bundling path are gone, with `AssetFactory.createContentScript`, `createInlineContentScript` and `createVerbatimScript` (use `createInlineScript`). `IHmrManager.rewriteModuleImports` is removed, `packagePageDependencies` merges only consecutive stylesheets, and `@ecopages/ecopages-jsx` no longer groups page scripts into a generated bundle through `prepareAssetDependencies`. A `prepareAssetDependencies` hook that relied on a generated script now receives the script files themselves.
