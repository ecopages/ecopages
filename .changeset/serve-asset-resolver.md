---
'@ecopages/core': minor
'@ecopages/react': minor
---

Resolve assets at `ecopages start` from the asset ledger alone, without loading the Processors or the bundler. Renderers now depend on an `AssetResolver`: a sealed start gives each Integration one that reads the ledger, and `ecopages build` and `ecopages dev` give it the `AssetProcessingService`, which runs the Processors.

Breaking changes, acceptable before 1.0:

- The renderer option and hook-factory field `assetProcessingService` is now `assetResolver`, typed `AssetResolver` (exported from `@ecopages/core/integration` and `@ecopages/core/serve`), with `processDependencies()` and `processDependenciesInDeclarationOrder()`.
- `IntegrationRenderer.setHmrManager()`, `AssetProcessingService.setHmrManager()` and `AssetProcessingService.getHmrManager()` are removed. Renderers read the HMR manager from `appConfig.appRuntime.build?.hmr`.
- An app finalized for serving only, whose asset ledger is not sealed, fails Integration `setup()` with `Missing build runtime` instead of processing assets on request.
