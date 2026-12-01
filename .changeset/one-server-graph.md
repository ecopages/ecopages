---
'@ecopages/core': minor
'ecopages': minor
'@ecopages/lit': patch
---

Build and run production from one server graph. `app.ts`, the config, every route and view, and the `ssr: true` scripts are entries of one build, so `ecopages start` evaluates each server module, core included, once: `app.ts`, Pages and Endpoints share module state and classes. `ecopages build` and `ecopages preview` now prepare that graph first and render from it, so the static export uses exactly the modules `start` serves; a static-only build leaves no `dist/server/`. `dist/server/app.bundle.mjs` is gone: `app.mjs` is the compiled `app.ts`, and a wrapper that imports it needs no environment. Only a direct import of a view from the server entry becomes a View Reference; another module that imports an HTML view fails the build with both files named. App code's `import.meta` names its emitted file in production, as before, so declare the files it reads at runtime in `serverFiles`; `eco.config.ts` and the project files it imports now keep their source `import.meta`, so `rootDir: import.meta.dirname` is the app root wherever the emitted config runs.
