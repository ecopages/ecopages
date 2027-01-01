---
'@ecopages/core': patch
---

An `.html` view can live anywhere in the app. One outside `src/pages` failed to load, and the module script of a private one such as `src/pages/_card.html` failed to render after `ecopages build`. Both now build and render like any other HTML Page.
