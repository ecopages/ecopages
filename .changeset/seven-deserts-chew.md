---
'@ecopages/core': patch
---

`ecopages start` from a complete build no longer reads the source tree, and renders what the build rendered. A React or ecopages-jsx Page whose `dependencies()` stylesheets the build bundled into one Page stylesheet now gets that one stylesheet at start, with or without `src/` deployed, instead of a link per stylesheet. Routes and Html templates that are symlinks, and the Html and error-page templates, resolve as the build resolved them. Run `ecopages build` again after upgrading: `processed-assets.json` moves to format 8.
