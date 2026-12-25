---
'@ecopages/core': minor
---

A script with `lazy: { 'on:idle': true }` now waits until the browser is idle, for two seconds at most. Before, it loaded as soon as the page had bound it. A browser without `requestIdleCallback`, such as many versions of Safari, loads it after the page's `load` event. For a script that must run early, leave `lazy` out.

An app that lists `@ecopages/scripts-injector` in its own `package.json` needs `^0.2.0` there, so that it has one copy with core.
