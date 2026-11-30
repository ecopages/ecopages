---
'@ecopages/react-router': minor
---

The router imports a Page module at the URL its document names and keeps the URL of the instance the page runs when a hot update replaced it, so a client navigation between two routes of one module keeps the mounted tree instead of remounting it. It no longer adds a timestamp to the import.
