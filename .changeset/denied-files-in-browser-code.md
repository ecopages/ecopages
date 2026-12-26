---
'@ecopages/core': minor
'@ecopages/react': minor
---

Browser code can no longer import a file that may hold secrets. `ecopages build` put the content of such a file into the scripts it wrote; it now fails, and `ecopages dev` shows the same error, which lists each import with the file it leads to.

The files are the ones the development server never serves: `.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, a file with the extension `.pem`, `.key`, `.crt`, `.cer`, `.der`, `.p12` or `.pfx`, anything inside `.git`, and a link to or from one of these. The check covers page and layout scripts, component scripts, hydrated components and the packages they import. In a TypeScript file, an import whose value is never used is removed first and does not count. With `@ecopages/react`, `fs.readFileSync(path.resolve('.env'), 'utf8')` in browser code fails too; a read that only `props` makes still works.

To fix the error, read the value on the server, for example in the page's `props`, and return only what the browser may see. If the content is public, rename the file: `.env.json` to `settings.json`, for example. If a package ships the file, use that package on the server only. Server code still imports these files.

If you call `build()` from `@ecopages/core/build`, remove `refuseDeniedFiles`: the option is gone, and each build for the browser runs the check.

A stylesheet that a Component or an HTML file declares, or that a module imports, is refused in the same way when it is one of these files or a link to one.
