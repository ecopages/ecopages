---
'@ecopages/core': minor
---

A build fails when app code imports the Ecopages config and the config reaches a build-only package, such as `sharp` through the image processor. A production start loads every module app code imports, so it would load the build tooling. The error names the chain from the app module to the package; move what app code shares with the config into a module of its own and import it from both.
