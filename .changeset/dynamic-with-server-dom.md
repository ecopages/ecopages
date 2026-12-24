---
'@ecopages/react': patch
---

`dynamic()` without `ssr: true` no longer renders its component on the server in an app that also uses Radiant, whose server DOM defines `window`. App tests that run in Node with a simulated DOM, such as jsdom or happy-dom, get the server version too, so `dynamic()` renders nothing there without `ssr: true`: run such a test in a real browser, for example with Vitest browser mode, or mock `@ecopages/react/utils/dynamic` with a `dynamic` that returns `React.lazy()`.
