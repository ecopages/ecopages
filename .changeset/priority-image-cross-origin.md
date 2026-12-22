---
'@ecopages/browser-router': patch
---

An image marked `crossorigin` and its preload marked `crossorigin="anonymous"` ask for the same request, so link prefetching now warms that image once instead of twice.
