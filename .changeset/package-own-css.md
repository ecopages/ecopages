---
'@ecopages/core': minor
---

An installed package whose ES modules import their own CSS, such as `import './panel.css'`, now works: the Page that uses the component links the stylesheet. Before, the build failed with `Unknown file extension ".css"`, and so did the page in development. A package that imports images or leaves out file extensions works on the server too.

- A Page can now link package CSS it did not link before. A package's `index` file brings the CSS of everything it exports, so import `ui-kit/button` where the package offers it.
- Package CSS that no Page would get fails the build and names the file, for example when only an `import()` loads the package. An endpoint file (`*.api.ts`), a Generated File and `app.ts` render no document, so a package only they import loads without its CSS.
- A standalone build no longer fails on a `'use client'` file of a linked package that does not depend on `@ecopages/react`.
