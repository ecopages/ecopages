---
'@ecopages/core': patch
---

A tab no longer gets stuck on the browser's connection error page when it reloads while the dev server restarts. In `ecopages dev`, every reload the dev server asks an open tab for now waits until the server answers again, then reloads, so the tab ends on the restarted server's page, or on its error page when the restart failed.
