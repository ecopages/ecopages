---
'@ecopages/core': minor
'@ecopages/content-processor': minor
'@ecopages/image-processor': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
'@ecopages/react': minor
---

Ecopages writes one types entry, `.eco/types.d.ts`, from `eco.config.ts`. It types CSS, MDX, image, content and env imports, and it works on TypeScript 7, which no longer loads generated `@types` packages.

To update an app:

1. Add `"include": [".eco/types.d.ts", "**/*"]` to `tsconfig.json`, and remove `.eco` from `exclude`.
2. Delete `modules.d.ts`. Move declarations of your own to another file, such as `src/env.d.ts`.
3. Delete `node_modules/@types/ecopages-content-processor` and `node_modules/@types/ecopages-image-processor`.
4. Run `ecopages types` before `tsc`.

Other changes:

- A content `entryType` outside `src/` now types its entries, which were `any`. One inside `src/` no longer needs the `@/` alias.
- An MDX import has the component type of the Integration that owns its extension, `.md` included. `@ecopages/mdx/declarations` and `@ecopages/react/declarations` are removed.
- `ImageSpecifications` and the other image types are no longer global. Import them from `@ecopages/image-processor`.
- A Processor or an Integration declares types by returning them from `appTypes()`. `writeGeneratedTypesPackage` and `serializeStylesheetModuleDeclarations` are removed from `@ecopages/core/processor`; core types the stylesheet extensions a Processor's capabilities declare.
