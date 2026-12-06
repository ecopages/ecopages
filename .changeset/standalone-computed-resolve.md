---
'@ecopages/core': patch
---

A standalone build now also copies the optional dependencies and required peers of a package that resolves a module by a computed name, such as `require.resolve(name)`, or that loads one through an aliased `require`, such as `const load = require`, `module.require(name)` or `__non_webpack_require__(name)`. Before, only `createRequire` and a computed `import()` or `require()` counted, so the copy in `dist/server/node_modules` could miss the package such code loads.
