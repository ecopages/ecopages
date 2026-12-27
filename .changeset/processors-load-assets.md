---
'@ecopages/core': minor
---

A Processor with the `image` capability can load the images modules import. Implement `loadAsset(file)`, and `import plant from './plant.jpg'` gives the importer what it returns, on the server and in the browser. Core calls it for the files that capability matches: its extensions, or the common image formats when it names none or `*`, and its `filter`. An imported image that no Processor loads, or that does not exist, fails the build with the image and its importer named.
