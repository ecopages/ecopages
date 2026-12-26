---
'@ecopages/core': patch
'@ecopages/lightningcss-processor': patch
'@ecopages/postcss-processor': patch
---

A relative `@import` in a partial that cannot be inlined, such as one of a missing file, now names the same file after the partial's CSS moves to the stylesheet that imports it. Before, it kept the path as written, so it named another file, whose CSS could be inlined instead. PostCSS does the same for a partial in a linked folder. The warnings for such an `@import` now say that it is not inlined.
