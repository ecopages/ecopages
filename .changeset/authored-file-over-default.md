---
'@ecopages/core': patch
---

A Generated File now replaces a file the framework writes by default. `src/pages/robots.txt.file.ts` or `src/pages/404.html.file.ts` used to fail the build, because the default `robots.txt` or built-in error page was already in the output. The built-in files are now written last, only where the app wrote none, and a not-found response uses `404.html.file.ts` in `ecopages dev` and `ecopages start` too. Two files of your own for one path still fail the build.
