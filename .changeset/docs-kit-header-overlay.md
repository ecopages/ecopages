---
'@ecopages/docs-kit': patch
---

The search palette's overlay covers the whole viewport again. The site header's `backdrop-filter` made it the containing block of the palette's `position: fixed` dialog, which clipped the overlay to the header's height; the blur and translucent background now live on a `::before` pseudo-element of `.docs-site-header`.
