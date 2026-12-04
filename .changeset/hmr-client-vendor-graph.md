---
'@ecopages/core': minor
---

Register HMR handlers with `registerHmrHandler(moduleUrl, handler)` from `@ecopages/core/client`, which returns the function that removes the handler. `window.__ECO_PAGES__.hmrHandlers` is gone. A handler can return `false` to decline an update it cannot apply in place.

The HMR client now loads from the development vendor graph instead of `/_hmr_runtime.js`, and the dev server loads it and the Dev Toolbar client with `<script type="module" src="...">` instead of an inline import. A Content Security Policy that allows `'self'` scripts allows both, so drop any hash or rule that named `/_hmr_runtime.js`.
