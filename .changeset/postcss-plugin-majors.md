---
'@ecopages/postcss-processor': minor
---

Update `postcss-nested` to 9 and `postcss-import` to 17. The Tailwind v4 preset uses both and the v3 preset uses `postcss-import`. Compiled CSS can change in four cases:

- Under a list of parent selectors, a nested selector with several `&`, or with `&` inside `:not()`, now matches what CSS nesting matches. `.a, .b { & + & {} }` gives all four pairs, not only `.a + .a` and `.b + .b`. If you relied on the old result, write the pairs you want as separate rules.
- A declaration after a nested rule inside an at-rule such as `@media` now stays after it. If the nested rule must win, move the declaration above it.
- An empty `@layer` statement after a block, as in `@layer components { ... } @layer base, components;`, now stays where it is. It moved to the top before, so the layer order, and with it which rule wins, can change without an error. Move the statement to the top of the file.
- Two imported files with the same content at different paths are both included. Remove the import you do not need.

With current browser data, the default targets of the presets start at Safari 26.6 and iOS Safari 18.5. Neither needs `-webkit-backdrop-filter`, so the presets no longer add it. To support older versions, set `browserslist` in your `package.json`, for example `[">0.3%", "not dead", "safari >= 16", "ios_saf >= 16"]`.
