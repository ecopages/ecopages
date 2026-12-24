---
'@ecopages/react': patch
---

Leave the code for hot updates out of the production scripts of React Pages and islands, so they are smaller. In development, an island's component module now loads once, where it could load twice when another module imported it too, with its module state held twice. Leaving a page while an island loads no longer reloads the page you moved to.
