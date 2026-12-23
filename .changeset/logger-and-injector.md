---
'@ecopages/core': patch
'ecopages': patch
'@ecopages/content-processor': patch
'@ecopages/image-processor': patch
'@ecopages/lightningcss-processor': patch
'@ecopages/mdx': patch
'@ecopages/postcss-processor': patch
'@ecopages/react': patch
---

Update `@ecopages/logger` to 0.3.0 and `@ecopages/scripts-injector` to 0.1.6. `npm install` no longer warns about a TypeScript 5 peer dependency or installs a second TypeScript.

- Logged errors show their cause and properties.
- Output that goes to a file or a pipe has no color. Set `FORCE_COLOR` to keep it, or `NO_COLOR` to turn color off everywhere.
- A click, key press or touch on a component whose lazy script is still loading runs once the script is ready, with the modifier keys it was made with. This also works for labels in Firefox and for touch in Safari.
