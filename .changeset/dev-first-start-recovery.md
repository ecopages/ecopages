---
'ecopages': patch
---

A first `ecopages dev` start that fails now waits for a fix instead of exiting. While the dev server is down, after its first start or a restart, the CLI serves the error and the server's stderr on the dev port, to the hosts the dev server answers; the next change in the project starts the server again on the same port, and the error page reloads itself once it answers.
