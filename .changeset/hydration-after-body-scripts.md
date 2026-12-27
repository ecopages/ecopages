---
'@ecopages/core': patch
---

After a client navigation, `data-eco-rerun` scripts that are modules or have `defer` run after the scripts in the body, as on a page load. A script that hydrates the new page could start before the body had left the data for it. Classic `data-eco-rerun` scripts still run before the body scripts.
