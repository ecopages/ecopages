---
'@ecopages/content-processor': patch
---

A collection's `entryType` can name a package export, such as `@ecopages/docs-kit/config#DocsFrontmatter`, which the generated `ecopages:content/<name>` types import as written. It used to be resolved against the app root and point at a missing file.
