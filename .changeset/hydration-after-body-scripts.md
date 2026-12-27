---
'@ecopages/core': patch
'@ecopages/react': patch
---

After a client navigation, `data-eco-rerun` scripts that are modules or have `defer` run after the scripts in the body, as on a page load. A script that hydrates the new page could start before the body had left the data for it. Classic `data-eco-rerun` scripts still run before the body scripts.

A visitor who leaves a React Page before its script has loaded, for a page without React, no longer causes the error "The React Page could not start" there.
