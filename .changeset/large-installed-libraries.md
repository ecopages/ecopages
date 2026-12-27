---
'@ecopages/core': patch
---

Installed component libraries work in more cases:

- In development, a package that both a Page and a generated module import loads once in the browser. It could load twice, and a React context then had no value.
- Browser code that reads an environment variable Ecopages does not define, such as `process.env.MY_FLAG`, gets `undefined`. It failed with `process is not defined`.
- A package that imports an image which no Processor loads fails the build with the Processor to add, not with `Unknown file extension`.
