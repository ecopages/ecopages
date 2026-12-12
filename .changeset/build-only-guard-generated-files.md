---
'@ecopages/core': patch
---

A module that only Generated Files import may now import a build-only package, such as an MDX parser: the build runs Generated Files and a production start never loads them. The build-only import guard now walks from the modules a start loads instead of from every module of the server graph.
