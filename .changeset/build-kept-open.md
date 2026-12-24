---
'@ecopages/core': patch
---

`ecopages build` says what keeps its process open when it does not end after the build, such as a timer or a connection a server module opens as it loads. Open those in the callback of `app.start()`, which runs only when the server listens.
