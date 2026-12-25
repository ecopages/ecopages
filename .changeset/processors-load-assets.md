---
'@ecopages/core': minor
---

A Processor can load the files modules import. Implement `loadAsset(file)`, and `import plant from './plant.jpg'` gives the importer what it returns, on the server and in the browser. An imported image that no Processor loads, or that does not exist, fails the build with the image and its importer named.
