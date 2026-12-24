---
'@ecopages/react': patch
---

`dynamic()` without `ssr: true` no longer renders its component on the server in an app that also uses Radiant, whose server DOM defines `window`.
