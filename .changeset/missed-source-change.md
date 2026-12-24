---
'@ecopages/core': patch
'@ecopages/react': patch
---

Show a change saved while a page is loading or reconnecting to the dev server. The page learned of a change only over an open connection, so such a save stayed invisible until the next one or a manual reload. A page that missed a change now reloads when it connects. Saving a file twice in quick succession also keeps the state of the page: the second save could make the browser reload in place of applying the first.
