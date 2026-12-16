---
'@ecopages/docs-kit': minor
'@ecopages/core': minor
---

A docs-kit site can write a Markdown twin of its home page at `/index.md`, for agents: set `features.homeTwin: true` and add the route file `src/pages/index.md.file.ts` with `export default homeTwinFile(docs, entries)`. `ecopages dev` and `ecopages start` then answer a request for `/` that prefers `text/markdown` with it, and the home page's head advertises it as the Markdown alternate. It is off by default, so an existing site needs no change; the docs-starter and llm-wiki templates turn it on.

`site.organization` also takes `telephone`, `address` (a `PostalAddress`) and `contactPoint`, rendered in the `Organization` JSON-LD. The docs layout and the header are 90rem wide by default; set `--docs-container` to change it. The docs-starter ships `/about`, `/contact` and `/privacy` pages to edit.
