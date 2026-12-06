---
'@ecopages/core': minor
'ecopages': minor
---

Only the `ecopages` CLI sets an app's mode now. It passes the mode to the app process in an internal environment variable instead of a command-line flag. `createApp()` no longer reads `--dev`, `--build`, `--preview`, `--port` or `--hostname` from the command line, so a host program with flags of those names no longer switches the app into dev mode, a build or another port. Without the CLI, `createApp()` also leaves the process's `NODE_ENV` as it is. Run `ecopages dev`, `ecopages build` or `ecopages preview` instead of `node app.ts --dev`, `--build` or `--preview`, and set the port with `--port` on the CLI or `ECOPAGES_PORT`.
