---
'@ecopages/core': minor
'@ecopages/react': minor
---

Remove `dependencies.modules`. A package reaches the browser only through a module that imports it, so load one from a Browser Script (`scripts: ['./chart.script.ts']` with `import 'pkg/define'`) and keep a browser-only package an island needs behind a literal `import()` in an effect. A config that still sets `modules`, including an untyped MDX `export const config`, fails when core resolves its declarations, with a message naming this replacement.

Breaking behaviour change, acceptable before 1.0:

- The `ecopages:` virtual imports a module made were shipped as a generated `export { x } from 'ecopages:images'` script, so a Kita Component importing `ecopages:images` counted as shipping a script and was stamped as an Island Host. Neither happens now: the module that imports a virtual module resolves it in its own graph.
- A React Page hydrates only when a router adapter is configured or `explicitGraph` is set. Declaring `modules` no longer opts a Page in.
- The React client-graph boundary no longer reads `pkg{Name}` declarations or lets a declared server-only specifier through. Reachability still removes server-only imports the browser render does not reach, and an import it does reach still fails the build.
