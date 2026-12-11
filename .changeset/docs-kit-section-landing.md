---
'@ecopages/docs-kit': minor
---

Add section landing pages: `content/docs/<section>/index.mdx` is served at `/docs/<section>` by the docs route, with its Markdown twin at `/docs/<section>.md`, search records under its section, and the first link of its section in `llms.txt`. The sidebar's section title links to it, the section crumb points to it, and the previous and next links reach it before the section's pages. `DocsNavSection` has an optional `landing` item, which `buildDocsNav()` fills from its new `isLanding` option; `isDocsLanding()` and `docsEntryPath()` are exported from `@ecopages/docs-kit/config`. A page with one slug segment still fails the build, and the message now names the landing page as an option.
