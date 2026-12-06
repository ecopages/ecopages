---
'@ecopages/core': minor
'@ecopages/mdx': minor
---

Keep build tooling out of what a Page and a production start load. Importing `@ecopages/core` no longer loads the module parser, the tsconfig resolver or `magic-string`.

Breaking changes, acceptable before 1.0:

- `attributeMdxComponentIdentity` moves from `@ecopages/core` to `@ecopages/core/build`.
- The new `@ecopages/core/serve` entry exports the helpers a renderer or a running app uses, and `@ecopages/core/build` no longer exports them: `contentHash`, `findIntegrationForFile`, `SourceKeys`, `toSourceKey`, `loadProductionServerModules`, `missingProductionServerModuleError` and `isProductionRuntime`. `isProductionRuntime` stays on `@ecopages/core`, `@ecopages/core/integration` and `@ecopages/core/processor` too.
- `isViewModule` moves from `@ecopages/core/view-reference` to `@ecopages/core/server-graph`.
- `@ecopages/mdx/core` is removed. Import `createMdxLoaderPlugin` from `@ecopages/mdx/core/loader`. Import the option and extension helpers and their types (`resolveMdxCompilerOptions`, `appendMdxExtensions`, `MdxCompilerOptionsInput` and the rest) from `@ecopages/mdx/core/utils`, which loads no MDX compiler.
