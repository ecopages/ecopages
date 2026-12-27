---
'@ecopages/core': patch
---

A package linked from a workspace gets its own version of a dependency on the server when it lists another version in its `dependencies` than the app has. It got the app's version. A peer dependency, such as React, is still the app's, and so is a dependency of the same version.
