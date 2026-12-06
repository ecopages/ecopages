---
'@ecopages/core': minor
'@ecopages/react': minor
---

Close gaps in `ecopages dev` module serving and in the Bun entry view scan.

- A dev module URL keeps its source extension (`/assets/__eco_dev__/pages/index.tsx`), so two modules of one base name, such as `a.ts` and `a.tsx`, each have a URL that leads back to their own file. Before, every `.ts`, `.tsx`, `.jsx`, `.js`, `.mdx` and `.md` module was served at a `.js` URL, and two of one base name shared it. Every module is still served as JavaScript.
- A named import of a project `.cjs` module links in the browser in `ecopages dev`: the import reads the module's `module.exports`, as an import of a CommonJS package already does and as the production build does.
- React's client graph reads a file an `fs.readFileSync(path.resolve('...'), 'utf8')` call inlines only when the browser module keeps that call, after the server-only code such as a Page's `props` is removed, so a file only `props` reads is no longer read or watched. In `ecopages dev` it reads the file through the dev server's access policy: a file the server may not read, such as `.env` or a file outside the allowed roots, fails the compile naming the module and the file, and is never opened.
- `DevTransformBundleContributor.getModulePlugins` receives the dev server's access policy as a third argument (`DevTransformFileAccess`), for a plugin that reads a file other than the module it compiles.
- In a Bun process launched with `--tsconfig-override`, builds resolve tsconfig `paths` from the override file, as Bun resolves the app's own modules, so the entry view scan finds a view imported through an alias only the override defines.
