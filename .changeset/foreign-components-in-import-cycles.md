---
'@ecopages/core': patch
'@ecopages/react': patch
---

A Component of another Integration keeps its server HTML in a React page when the modules that import it import each other. Depending on the order of the imports, the page could load such a module without the boundary around that Component.
