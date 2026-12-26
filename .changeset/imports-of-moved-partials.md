---
'@ecopages/core': patch
'@ecopages/lightningcss-processor': patch
---

A relative `@import` in a partial that cannot be inlined, such as one of a missing file, now names the same file after the partial's CSS moves to the stylesheet that imports it. Before, it kept the path as written, so it named another file, whose CSS could be inlined instead.
