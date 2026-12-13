---
'@ecopages/image-processor': patch
---

`imageProcessorPlugin({ options })` accepts a partial config, as it already behaved: a field left out keeps its default, so a site that sets `sourceDir`, `quality` or `sizes` and no `publicPath` still serves its images under the app's `basePath`. The official templates no longer set `outputDir` and `publicPath`, which fixed the images' URL at `/images`.
