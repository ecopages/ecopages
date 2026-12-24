---
'@ecopages/core': patch
---

Cross-document view transitions (`@view-transition { navigation: auto }`) also run in `ecopages dev`. Chrome dropped most of them, with the error `Transition was aborted because of invalid state`, while the scripts of the Dev Client loaded.
