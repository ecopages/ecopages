---
'@ecopages/core': patch
---

A file whose whole name is one of the denied extensions, such as `.pem` or `.key`, is now denied like `server.pem`: the development server no longer serves it, a build fails when browser code imports it, and a build no longer copies it for server code that names it with `new URL()`. List it in `serverFiles` if the server must have it.

In development, a module whose file is deleted while the server handles a request for it now counts as missing, instead of failing the request with a file read error.
