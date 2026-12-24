---
'@ecopages/browser-router': patch
'@ecopages/core': patch
'@ecopages/react': patch
---

Put the CSP nonce of a request on every tag core writes: scripts with a `src`, module preloads, stylesheet links and `<style>`, not only inline scripts. A policy with `'strict-dynamic'`, with a nonce alone, or with a nonce in `style-src` no longer blocks them.

A link followed with `browser-router` or `react-router` between two pages with a nonce now runs the scripts and styles of the next page. A page opens in place only when the open document enforces a policy with a nonce too, or when the page does not enforce one; otherwise the router loads the whole document, so a page no longer opens without its policy. To know the policy of the open document, the router sends one `HEAD` request for it, at the first page that enforces a nonce.

A link that redirects to another site always loads as a document. When that site allowed cross-origin requests, the routers showed its page inside the open one and ran its scripts there.

The nonce of a `<style>` or `<link>` in the body no longer becomes readable from its attribute after a navigation with `browser-router`.
