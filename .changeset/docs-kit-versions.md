---
'@ecopages/docs-kit': minor
---

Add `features.versions` to `defineDocs()`, off unless set: it keeps snapshots of earlier releases online beside the current docs. A build run with `ECOPAGES_DOCS_VERSION` set to a version id, or to `package` for the site's `package.json` version cut to its minor (or its major with `versions: { per: 'major' }`), is a snapshot served under `<basePath>/<id>`. A snapshot carries `noindex`, points its canonical links to the same page on the current docs and writes no sitemap, while its search index, `llms.txt` and Markdown twins link within it. Every page shows a version picker in the header, and an older snapshot shows a banner linking the current docs; both read `versions.json`, which the release workflow writes, in the browser, so a snapshot lists the releases made after it. `parseVersionsManifest()` validates that file, and the docs describe the release workflow.
