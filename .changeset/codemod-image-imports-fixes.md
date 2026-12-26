---
'@ecopages/codemod': patch
---

Fix `migrate-image-imports`:

- Code no longer ends up inside a `//` comment, or next to a stray comma, when a prop of `EcoImage` is removed.
- A path to a file, not only to a folder, is accepted.
- An `import * as` of `ecopages:images` that reads an image without a file is left whole, without extra imports.
- `eco.config` is migrated only when every file could be transformed and no module of the app still imports `ecopages:images`. Otherwise it is left as it was, and the command names the modules that remain, or a folder it cannot read. An app below the root, with an `eco.config` of its own, is not counted.
- `.mts`, `.cts`, `.mjs` and `.cjs` files are read too.
