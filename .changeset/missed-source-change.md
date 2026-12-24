---
'@ecopages/core': patch
---

Show a change saved while a page is loading or reconnecting to the dev server. The page learned of a change only over an open connection, so such a save stayed invisible until the next one or a manual reload. The page now reloads once when it connects.
