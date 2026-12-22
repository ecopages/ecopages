---
'@ecopages/kitajs': minor
---

Require `@kitajs/html` 5 and drop the `@kitajs/ts-html-plugin` peer dependency.

To upgrade an app, install `@kitajs/html@^5`, uninstall `@kitajs/ts-html-plugin`, and remove its entry from `compilerOptions.plugins` in `tsconfig.json`. `kita-html check` from `@kitajs/html-cli` replaces `xss-scan` and needs TypeScript 7.1 or later. Kita 5 also throws on function attribute values, so `onclick` takes a string. See [Migrating from v4](https://html.kitajs.org/guide/reference/migrating-from-v4).
