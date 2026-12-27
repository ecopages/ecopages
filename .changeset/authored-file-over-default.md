---
'@ecopages/core': patch
---

A Generated File now replaces a file the framework writes by default. `src/pages/robots.txt.file.ts` or `src/pages/404.html.file.ts` used to fail the build, because the default `robots.txt` or built-in error page was already in the output. The built-in files are now written last, only where the app wrote none, and an error response in `ecopages dev` and `ecopages start` uses the Generated File named after its status too: `400`, `401`, `403`, `404`, `409` or `500`, as in `404.html.file.ts`. Two files of your own for one path still fail the build.
