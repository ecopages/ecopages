---
'@ecopages/core': minor
---

Browser code can no longer import a file that may hold secrets. `ecopages build` put the content of such a file into the scripts it wrote; it now fails, and `ecopages dev` shows the same error, which lists each import with the file it leads to.

The files are the ones the development server never serves: `.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, a file with the extension `.pem`, `.key`, `.crt`, `.cer`, `.der`, `.p12` or `.pfx`, anything inside `.git`, and a link to or from one of these. The check covers page and layout scripts, component scripts, hydrated components and the packages they import. An import counts even when the browser code does not use the value.

To fix the error, read the value on the server, for example in the page's `props`, and return only what the browser may see. If the content is public, rename the file: `.env.json` to `settings.json`, for example. Server code still imports these files.
