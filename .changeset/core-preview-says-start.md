---
'@ecopages/core': patch
---

`ecopages preview` serves only the files of the build. When the build wrote a server, it now says so in its output and names `ecopages start`, on the first request with a method other than `GET` or `HEAD`, or the first `GET` with no file for one of the app's routes.
