---
'@ecopages/core': patch
'@ecopages/react': patch
---

A Component of another Integration keeps its server HTML in a React page when the modules that import it import each other. Depending on the order of the imports, the page could load such a module without the boundary around that Component.

The same goes for `import * as ui from './components'` when that file re-exports components of several Integrations from one other file: all of them render, not only when the first one is of another Integration. It also holds for a namespace that a second file exports under another name.
