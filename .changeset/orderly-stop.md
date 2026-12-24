---
'@ecopages/core': minor
---

A production server stops in order on `SIGTERM` and `SIGINT`. It takes no new connections, lets open requests finish for up to 8 seconds, then closes what is left, which aborts `request.signal`, and exits with code 0. Before, the signal cut every open response off. A second signal ends the process at once.

An app that listens for `SIGTERM` or `SIGINT` itself keeps that signal to itself, as before. A program that imports `dist/server/app.mjs` keeps its own signal handling.
