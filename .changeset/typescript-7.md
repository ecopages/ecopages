---
'ecopages': minor
'@ecopages/codemod': minor
---

Require TypeScript 7.1 or later for type checking, up from TypeScript 5.

To upgrade an app, set `typescript` to `^7.1.0` and use an editor that runs the TypeScript 7 language server. TypeScript 7 removed `baseUrl`, so write `paths` relative to `tsconfig.json`, and it loads a global `@types` package only when `compilerOptions.types` names it: install `@types/node` and add `"types": ["node"]`. A script that imports the compiler API from `typescript` moves to `typescript/sync` and `typescript/ast`.

`@ecopages/codemod` no longer needs TypeScript installed.
