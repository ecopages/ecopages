---
'@ecopages/core': minor
---

Breaking for custom `IHmrManager` implementations: `resolveModuleUrl(specifier, importerPath)`, `registerEntrypoints(entrypointPaths)`, `invalidateCompiledModules()`, `markFilesChanged(filePaths)` and `markPluginModulesStale(plugins)` are now required, and the optional `getResolvedScriptOutput` is removed; register a Browser Script with `registerScriptEntrypoint` on each render instead. A `DevTransformBundleContributor` may now leave out `ownsModule` and `getModulePlugins`, so a contributor that only declares vendor entries or vendor plugins no longer stubs them.
