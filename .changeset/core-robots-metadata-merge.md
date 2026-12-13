---
'@ecopages/core': patch
---

Merge a Page's `metadata.robots` over `defaultMetadata.robots` one directive at a time. A Page that sets `robots: { follow: false }` under a default `robots: { index: false }`, such as a docs snapshot's, now renders `noindex, nofollow` instead of dropping `noindex`.
