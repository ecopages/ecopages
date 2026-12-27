---
'@ecopages/react-router': patch
---

`useRouter()` works while the server renders a page, without `ClientOnly`: `isNavigating` is `false`, and `navigate` throws an error that says to call it in the browser. In the browser the hook still throws outside `EcoRouter`: in an app without `ecoRouter()`, and in a React island on a page of another Integration.
