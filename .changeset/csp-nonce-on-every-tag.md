---
'@ecopages/core': patch
'@ecopages/react': patch
---

Put the CSP nonce of a request on every tag core writes: scripts with a `src`, module preloads, stylesheet links and `<style>`, not only inline scripts. A policy with `'strict-dynamic'`, with a nonce alone, or with a nonce in `style-src` no longer blocks them.

A link followed with `browser-router` or `react-router` between two pages with a nonce now runs the scripts and styles of the next page. Between a page with a nonce and one without, the router loads the whole document, so a page no longer opens without its policy.
