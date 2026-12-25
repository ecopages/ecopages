---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': patch
'@ecopages/react': patch
---

Add `@ecopages/core/integration/browser-graph`, for an Integration that hydrates. `removeServerOnlyCode` removes server-only imports, the server-only options of `eco.page()` and the code only they used from a module before you compile it for the browser, and returns a source map. `createForeignBoundaryPlugin` replaces the Components of other Integrations that a browser module imports with a component of yours that keeps their server HTML.

React uses both. Its browser modules now have source maps that lead back to the source as you wrote it. The build error for a foreign Component whose module changed while the build ran names the Integration as `react`.

**Breaking:** `HmrStrategy` no longer has `ownsDevTransformEntrypoint`, which core never called. Answer `ownsModule(sourcePath, variant)` of your `DevTransformBundleContributor` instead.
