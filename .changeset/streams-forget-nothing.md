---
'@ecopages/react': patch
---

Fix a memory leak in Pages with `stream: true`: the server kept about 500 bytes for each request.
