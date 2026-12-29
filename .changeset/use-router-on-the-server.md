---
'@ecopages/react': patch
---

`useRouter()` works while the server renders a page, without `ClientOnly`: `isNavigating` is `false`, and `navigate` throws an error that says to call it in the browser. In the browser the hook still throws where no client router runs: with `router: false`, and in a React island.
