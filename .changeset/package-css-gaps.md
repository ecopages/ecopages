---
'@ecopages/core': patch
---

A package can import its own CSS through the `imports` field of its `package.json`, such as `import '#styles/panel.css'`. An installed package that imports a stylesheet that is not CSS, such as `./button.scss`, fails the build and names the file, where a Page linked the uncompiled source.
