---
'@ecopages/core': minor
'@ecopages/react': minor
---

A React island on a page that another Integration renders, such as a Kita page, now takes an edit to its module in place in `ecopages dev`, with React Fast Refresh, and keeps its state, when the module exports only components, the Html template does not import it, and no route that reads it rendered React as plain HTML, whether a server-only React Page or a React component outside an island. Other edits still reload the page. An HMR strategy answers this for its Integration with `appliesInPlaceOnForeignPages(filePath)`, which `HmrStrategy` defaults to `false`. Breaking for a custom `IHmrManager` or a strategy that implements `HmrStrategyContract` without extending `HmrStrategy`: each now requires `appliesInPlaceOnForeignPages`.
