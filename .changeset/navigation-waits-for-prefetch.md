---
'@ecopages/browser-router': minor
'@ecopages/core': minor
---

A click on a link whose hover prefetch is still in flight waits for that prefetch instead of requesting the page a second time, so a hover and a click request a reusable page once. `fetchNavigationPage()` takes a `prefetch` option for this. A page that forbids reuse, such as a cart or any Dynamic Page, is never shown from a prefetch: the click fetches it again.
