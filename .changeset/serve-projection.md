---
'@ecopages/core': minor
'ecopages': minor
'@ecopages/content-processor': minor
---

The config now runs at build time only. `ecopages build` no longer emits `dist/server/eco.config.mjs`: it writes `dist/server/eco.serve.mjs`, the serve config, which records the config fields a server reads (`baseUrl`, the directories, `maxRequestBodySize`, `trustProxy`, `allowedHosts`, `csrf`, `headers`, `defaultMetadata`, `cache`) and each Integration's serve module with its options, as data. `ecopages start` and `node dist/server/app.mjs` load that file and never import `eco.config.ts`, so a start sets up no Processor and loads none of the build tooling the config imports. `loadEcoPagesConfig()` in `app.ts` returns that serve config at start, with serving Integrations and no Processor or loader. `ECOPAGES_BASE_URL` still overrides the recorded `baseUrl` at start; other per-deploy values are read from the environment in `app.ts`. A `dist/` built by an earlier version fails to start with a message to run `ecopages build` again.

Before:

```text
dist/server/
  app.mjs
  eco.config.mjs   # the config, run again by every start
  manifest.json
```

After:

```text
dist/server/
  app.mjs
  eco.serve.mjs    # serve fields and Integration serve options, recorded at build
  manifest.json
```

The config is build-time code, so a value it computes when it runs is fixed at build:

```ts
// eco.config.ts
export default defineConfig({ baseUrl: process.env.SITE_URL });
// Before: `ecopages start` ran the config again, so SITE_URL was read at start.
// After: SITE_URL is read by `ecopages build`; set ECOPAGES_BASE_URL at start to serve another origin.
```

The serve options an Integration records must be JSON. A function, a class instance, a symbol or a cycle in them fails the build, naming the Integration and the option's key path, such as `Integration "react" declares serve options that are not JSON: options.router.onNavigate is a function`.

The build guard now also covers Ecopages build entries. When app code, such as an upload Endpoint, imports an Ecopages package entry whose code reaches build tooling, such as the main entry of `@ecopages/image-processor`, the build fails, naming the entry and the chain to the build-only package. Import the value from a runtime export of the package, or use the package it wraps, such as `sharp`, directly. A package app code imports itself is still allowed.

The content collection scanner reads frontmatter with a YAML parser and no longer loads `vfile`, so a Dynamic Page that scans a collection at request time loads no build tooling.
