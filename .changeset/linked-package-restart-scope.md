---
'@ecopages/core': patch
---

Restart the development server only for a linked workspace package file the app read, or for the package's `package.json`. Other files of the package, such as tests, stories or screenshots written by a test run, no longer restart it.
