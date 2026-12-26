---
'@ecopages/core': patch
---

Fix a page in development that stayed without updates when the dev server restarted right after sending it, such as when you reload as you save a file that restarts the server. The page now reloads once the server is back, unless its Content Security Policy refuses an inline script.
