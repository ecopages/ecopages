---
'@ecopages/core': minor
'@ecopages/react': minor
---

A script entry with `content` is an authored classic script, and a script entry with `src` is the only way to ship a module. `content` is written into the `<head>` exactly as authored, so it runs before first paint, and it can no longer import: core rejects `import`, `export`, `import()`, `import.meta`, a top-level `await` and a `type` attribute when it resolves the declaration, naming the file. `content` excludes `src` and `lazy` in the types and at runtime, and `ssr` in the types, so a lazy script is always a `.script.ts` file (`{ src: './idle.script.ts', lazy: { 'on:idle': true } }`).

Breaking behaviour change, acceptable before 1.0: a `content` script was an unbundled inline script that could be a module or a lazy entry, and every one of those now fails with a message that names the replacement. The theme scripts of the templates stay `content`; drop a `defer` attribute from them, since it does nothing on an inline classic script. A node-module script whose `importPath` is a package specifier is served in development at the URL an import of the package gets, instead of a bundle of its own, and core boots the global lazy injector from `@ecopages/core/global-injector-bootstrap`, one package script, instead of generating a bundle for every page.
