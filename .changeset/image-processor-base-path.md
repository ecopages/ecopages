---
'@ecopages/image-processor': minor
---

With no options, serve images at `/assets/optimized` under the app's `basePath`, and include `publicPath` in the image cache key, so changing either one re-resolves the cached `src` and `srcset` instead of reusing URLs under the old path.
