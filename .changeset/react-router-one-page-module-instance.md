---
'@ecopages/react-router': minor
---

One React Page module is one module instance across the first load, hot updates and client navigations, so a navigation between two routes of one module keeps the mounted tree instead of remounting it. In development the Page module is served at the URL its importers get, versioned by its source; the router imports it at the URL its document names, without adding a timestamp, and keeps the URL of the instance the page runs when a hot update replaced it.
