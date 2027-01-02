---
'@ecopages/core': patch
---

A partial render of an HTML Page returns the body of the file, with the stylesheets and scripts of the file in its asset manifest, so `applyPartial()` loads them. It failed with a `TypeError` before.
