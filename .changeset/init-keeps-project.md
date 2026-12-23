---
'ecopages': patch
---

`ecopages init --install` works with pnpm 11. The new project has a `pnpm-workspace.yaml` that approves the install script of esbuild. Before, pnpm stopped with `ERR_PNPM_IGNORED_BUILDS`. A project created inside a workspace does not get the file: approve esbuild in the workspace root.

`ecopages init` no longer deletes the project when the install or the dev server fails. The error names the command that failed and the one to run to continue.
