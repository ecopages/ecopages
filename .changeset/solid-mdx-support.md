---
'@ecopages/solid': minor
'@ecopages/mdx': patch
---

Support MDX compilation in `@ecopages/solid` via `solidPlugin({ mdx })`, enabling `.mdx` Pages, imported `.mdx` content collection entries, `components` prop overrides, HTML/CSS attribute casing, TypeScript module declarations, HMR, and embedded interactive Solid 2 components without a second JSX Integration. Reject `@solidjs/web` and `solid-js` in standalone `mdxPlugin()` with guidance to use `solidPlugin({ mdx: {} })`.
