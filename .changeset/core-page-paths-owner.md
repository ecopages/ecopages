---
'@ecopages/core': patch
---

The build fails, naming both files, when a dynamic or catch-all Page's `paths` lists a path another route ranks above it for, such as `/about` listed by `[...slug]/index.tsx` beside `about.tsx`. Before, a static Page rendered that path too and the build wrote whichever finished last to its output; a Dynamic Page (`cache: 'dynamic'`) planned scripts for a path no request would ever bring to it. A `paths` entry with a `.` or `..` segment, or a segment holding a slash or a backslash, which would resolve to another path, fails the build too.
