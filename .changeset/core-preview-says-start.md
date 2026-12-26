---
'@ecopages/core': patch
---

`ecopages preview` serves only the files of the build. On the first request it cannot answer for one of the app's routes, such as an API handler, a server function or a Dynamic Page, it now says so in its output and names `ecopages start`.
