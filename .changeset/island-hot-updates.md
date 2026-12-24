---
'@ecopages/react': patch
---

Leave the code for hot updates out of the production scripts of React Pages and islands, so they are smaller. In development, an island's component module now loads once, where it could load twice when another module imported it too, with its module state held twice. An edit saved while no island of the module is on the page could be missed; it now shows in the next island, and in a React Page that imports the module.
