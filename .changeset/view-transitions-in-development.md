---
'@ecopages/core': patch
---

The Dev Client no longer stops cross-document view transitions (`@view-transition { navigation: auto }`) in `ecopages dev`. Chrome dropped most of them, with the error `Transition was aborted because of invalid state`, while its scripts still loaded. A module script of your own that loads after them can still have that effect in development.
