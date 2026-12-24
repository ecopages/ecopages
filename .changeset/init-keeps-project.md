---
'ecopages': patch
---

`ecopages init --install` works with pnpm 11. The new project has a `pnpm-workspace.yaml` that approves the install script of esbuild. Before, pnpm stopped with `ERR_PNPM_IGNORED_BUILDS`. A project created inside a pnpm workspace does not get the file: approve esbuild in the workspace root. One created inside an npm, Yarn or Bun workspace gets it only when pnpm runs `init`.

`ecopages init` no longer deletes the project when the install or the dev server fails. The error names the command that failed and the one to run to continue.

`ecopages init` no longer deletes or writes into something it did not create at the target: a link that leads nowhere, or a folder that appears during the download, is refused and kept.

`ecopages init --install` and `--start` start npm and pnpm on Windows, where Node cannot run their `.cmd` files directly.
