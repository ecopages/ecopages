---
'@ecopages/react': minor
---

Stream React Pages. With `cache: 'dynamic'` and `stream: true`, a Page sends each `<Suspense>` fallback first and its content when it is ready, then hydrates. Ecopages does not send the data of a slow component to the browser, so a Page that hydrates must be able to load it there too. A streamed Page has the 10-second limit of Ecopages instead of `renderTimeoutMs`. A streamed Page that hydrates needs React Layouts.

Finished React HTML changes in two ways:

- A Page and its React Layouts now render as one tree when they contain Components of another Integration too, so a Layout's context reaches the Page. The `useId` values of these Pages change.
- The script React adds for a form whose `action` is a function carries the nonce of the request.
