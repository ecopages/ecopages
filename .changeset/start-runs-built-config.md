---
'@ecopages/core': minor
'ecopages': minor
---

`ecopages start` runs the serve config the build recorded. It fails before launching when given `--config`, pointing at `ecopages build`, and ignores `ECOPAGES_CONFIG_FILE`. The app loads `dist/server/eco.serve.mjs` next to its server graph, so a variable left in a deploy environment can no longer point a start at another file, and a start no longer fails because the variable names a source config the deploy does not ship. `dev`, `build` and `preview` still take `--config` and `ECOPAGES_CONFIG_FILE`.

Before:

```sh
ECOPAGES_CONFIG_FILE=site.config.ts ecopages build
ECOPAGES_CONFIG_FILE=site.config.ts ecopages start
```

After:

```sh
ECOPAGES_CONFIG_FILE=site.config.ts ecopages build
ecopages start
```
