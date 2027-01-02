---
'@ecopages/content-processor': minor
'@ecopages/core': minor
'@ecopages/mdx': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/react': minor
'@ecopages/solid': minor
---

A content collection now reads the endings your Integrations compile, so `.md` entries need `.md` in one place, `mdx.extensions`. The collection's `extensions` option still overrides it, for example to read `.md` files as data in an app with no MDX. Importing the `/server` or `/component` module of a collection with an entry no Integration compiles fails with an error that names both settings, and a `.md` or `.mdx` file a collection leaves out is warned about.

Migration:

- A collection without `extensions` also reads `.md` when an Integration compiles it. Set `extensions: ['.mdx']` on the collection to keep the old set.
- An app with no MDX Integration must set `extensions` on each collection.
- `new ContentScanner()` requires `extensions`.
