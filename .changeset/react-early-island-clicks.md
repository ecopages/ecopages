---
'@ecopages/react': patch
'@ecopages/core': patch
---

Clicks made on a React island before its script has run are no longer lost. A small inline script records them, only on pages with a React island, and they run once the island hydrates, with or without a trigger. A component such a click starts also keeps the events its `on:interaction` names while its code loads. A click the browser already acted on, such as on a link, a submit button or a checkbox, is not run again.

If your site sends a `Content-Security-Policy` without `'unsafe-inline'` on pages that have no nonce, such as static ones, add `'sha256-jH40mnuTsCiEAFj6Xk3Y2QZpxdGS5S6BMB1GxFck0gg='` to `script-src` to allow the script. Without it the browser reports the script and early clicks stay lost.
