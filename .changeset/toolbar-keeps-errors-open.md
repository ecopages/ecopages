---
'@ecopages/dev-toolbar': patch
---

Keep the Build errors panel open while there are errors when an edit reloads the page, on back and forward, and when code navigates. A click outside the toolbar still closes it. An edit that both reloaded the page and failed to build could show the error for a moment and then only its badge.
