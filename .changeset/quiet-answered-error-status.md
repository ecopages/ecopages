---
'@ecopages/browser-router': patch
---

A link to a page the server answers with an error status, such as the 403 of a guard, loads that page without logging `[ecopages] Navigation failed`. A request that fails is still logged.
