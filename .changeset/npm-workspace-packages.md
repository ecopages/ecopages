---
'@ecopages/core': patch
---

A workspace package of npm or Yarn, listed with a range such as `"*"` in place of `workspace:`, is bundled into the server build like a pnpm one. Before, its compiled files were loaded as installed code, which no build plugin changes.
