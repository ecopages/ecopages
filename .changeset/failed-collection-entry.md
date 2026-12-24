---
'@ecopages/react': patch
---

Stop a collection entry that fails to load in the browser from being requested again without end. The entry of `createLazyCollectionComponents()` now keeps its error until the next client navigation, so the router falls back to one full navigation, or your own error boundary shows the error. Resetting that boundary does not load the entry again: a retry button should call `location.reload()`.
