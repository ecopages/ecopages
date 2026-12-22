---
'@ecopages/core': minor
'@ecopages/lightningcss-processor': minor
---

Type CSS Modules with a TypeScript content mapper instead of generated declarations.

To upgrade an app that uses CSS Modules:

- Add `"contentMappers": [{ "package": "@ecopages/core" }]` to `tsconfig.json`.
- Pass `--runExternalCode` to `tsc`, and [allow content mappers in your editor](https://ecopages.app/docs/ecosystem/lightningcss-processor#type-the-class-names).
- Remove `node_modules/@types/ecopages-css-modules` from `rootDirs` and `paths`. `ecopages types` and the dev server no longer write that folder.

An app without the mapper keeps the loosely typed default export; its named imports no longer type-check.
