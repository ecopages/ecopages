---
'@ecopages/core': patch
---

Fix `ecopages preview` leaving `dist/server/` behind for a static-only site when SIGTERM, SIGINT or SIGHUP stops it, as a test runner or a terminal does. The server graph the preview serves from is now removed when a signal ends the process, as it already was when the process exited, so only `dist/client/` remains. A process killed with SIGKILL still leaves it until the next build.
