---
'@ecopages/docs-kit': minor
---

Add heading anchors: each section heading gets a link icon, shown on hover and keyboard focus, that copies the heading's URL and sets the address bar's hash. Turn it off with `features: { headingAnchors: false }`. Sites call `registerHeadingAnchors()` from `@ecopages/docs-kit/components` in their Browser Script and import `@ecopages/docs-kit/css/heading-anchor.css`. The layout's copy live region is now `data-copy-status`, and `CODE_COPY_FEEDBACK_MS` is renamed `COPY_FEEDBACK_MS`.
