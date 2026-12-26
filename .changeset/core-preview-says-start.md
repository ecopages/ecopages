---
'@ecopages/core': patch
---

`ecopages preview` serves only the files of the build. When it gets a request for an API handler or a server function, it now says so in its output and names `ecopages start`, instead of answering with a 405 and nothing else.
