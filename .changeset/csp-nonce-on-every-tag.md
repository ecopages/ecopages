---
'@ecopages/browser-router': patch
'@ecopages/core': patch
'@ecopages/react': patch
---

Put the CSP nonce of a request on every tag core writes: scripts with a `src`, module preloads, stylesheet links and `<style>`, not only inline scripts. A policy with `'strict-dynamic'`, with a nonce alone, or with a nonce in `style-src` no longer blocks them.

A link followed with `browser-router` or `react-router` between two pages with a nonce now runs the scripts and styles of the next page. When only one of the two pages has a nonce on its tags, or the open one only reports violations and the next enforces its policy, the router loads the whole document. For that, a document whose nonce belongs to a `Content-Security-Policy-Report-Only` header alone carries a `Server-Timing` entry, `eco-csp-report-only`.

A link that redirects to another site always loads as a document. When that site allowed cross-origin requests, the routers showed its page inside the open one and ran its scripts there.

The nonce of a `<style>` or `<link>` in the body no longer becomes readable from its attribute after a navigation with `browser-router`.
