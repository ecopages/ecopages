---
'@ecopages/docs-kit': minor
'@ecopages/core': minor
---

A docs-kit site writes a Markdown twin of its home page at `/index.md`, and `ecopages dev` and `ecopages start` answer a request for `/` that prefers `text/markdown` with it. The home page's head advertises it as the Markdown alternate. It needs a route file, `src/pages/index.md.file.ts` with `export default homeTwinFile(docs, entries)`; the build fails, naming it, until you add the file or set `features.homeTwin: false`.

`site.organization` also takes `telephone`, `address` (a `PostalAddress`) and `contactPoint`, rendered in the `Organization` JSON-LD. The docs layout and the header are 90rem wide by default; set `--docs-container` to change it. The docs-starter ships `/about`, `/contact` and `/privacy` pages to edit.
