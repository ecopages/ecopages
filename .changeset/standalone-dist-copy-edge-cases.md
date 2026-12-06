---
'@ecopages/core': patch
---

A standalone `dist/` now holds what the build resolved in more cases. `build.standalone.include` copies the dependencies of a package the server also imports. An npm alias, such as `"string-width-cjs": "npm:string-width@^4"`, is copied under its alias. A package export map pinned to a `--conditions` of the build keeps the target an earlier condition chose, as the build did. A package that server code names in a literal `import.meta.resolve()` or `require.resolve()` is copied. Source maps of the server modules still point at the right columns.

On Windows, `ecopages build` fails at once, naming the locked file, when a running `ecopages start` of the previous build holds `dist/` open; stop the server, then build again. A `dist/` that an older core built fails with a request to run `ecopages build` again.
