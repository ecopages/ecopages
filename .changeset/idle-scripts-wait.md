---
'@ecopages/core': minor
---

A script with `lazy: { 'on:idle': true }` now waits until the browser is idle, for two seconds at most. Before, it loaded as soon as the page had bound it. A browser without `requestIdleCallback`, such as many versions of Safari, loads it at the page's `load` event or after two seconds, whichever is first. A click that comes before the script has loaded is lost, as before, and that time is longer now. For a script that must run early, leave `lazy` out; for a control, use `on:interaction` with `click` in the list, which keeps the first click.

An app that lists `@ecopages/scripts-injector` in its own `package.json` needs `^0.2.0` there, so that it has one copy with core.
