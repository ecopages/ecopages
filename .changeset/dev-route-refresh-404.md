---
'@ecopages/core': patch
---

The dev server no longer answers 404 for existing routes right after it starts. A route refresh started by a file saved during startup could overlap the end of startup, and every route then answered 404 until the refresh finished.
