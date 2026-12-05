---
'@ecopages/core': minor
'@ecopages/react': patch
'@ecopages/ecopages-jsx': patch
'@ecopages/lit': patch
---

`ecopages start` loads views, assets and islands of a linked workspace package by the source key the build recorded, so a sealed start works with the package's folder gone, and a key never resolves to a folder found by searching `node_modules`. `ecopages build` and `ecopages dev` record the folder of every package they compile, and fail when one `<name>@<version>` is installed in two folders, naming both. A path a component declares that climbs out of the app root or its package is keyed as the build keyed it, so a sealed start reads no file for it. `ProcessedAsset.sourceFilepath` and `bundledSourceFilepaths` are renamed `sourceKey` and `bundledSourceKeys`; `FileScriptAsset.filepath` and `FileStylesheetAsset.filepath` are optional, since a file asset may name its source by `sourceKey` alone; `@ecopages/core/integration` exports the `FileAssetSource` type and `locateFileAssetSource`; `collectComponentConfigFilePaths` takes the app runtime's `SourceKeys` as `keys` in place of `rootDir`, and `@ecopages/core/build` exports `SourceKeys` in place of `resolveSourceKey`. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.
