---
'@ecopages/core': minor
'@ecopages/file-system': minor
---

With `build.output: 'static'`, the build writes only the 404 page by default instead of one for every error status, and leaves no `.ecopages-hashed-assets` index in `dist/client/`. A `.gz` copy is written only for a file of 1024 bytes or more that compression makes smaller; `FileSystem.gzipFile()` follows the same rule and removes a stale copy.
