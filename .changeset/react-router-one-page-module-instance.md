---
'@ecopages/react-router': minor
---

One React Page module is one module instance across the first load, hot updates and client navigations, so a navigation between two routes of one module keeps the mounted tree instead of remounting it. In development the Page module is served at the URL its importers get, versioned by the change generation of its import closure, so a module of an import cycle holds one version. The router imports the Page at exactly the URL its fetched document names, without adding a timestamp or keeping a URL of its own, and a hot update's `update` event carries the URL the server issues for the module.
