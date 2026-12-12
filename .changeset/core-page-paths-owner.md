---
'@ecopages/core': patch
---

The build fails, naming both files, when a dynamic or catch-all Page's `paths` lists a path another route ranks above it for, such as `/about` listed by `[...slug]/index.tsx` beside `about.tsx`. Before, both Pages rendered that path and the build wrote whichever finished last to its output.
