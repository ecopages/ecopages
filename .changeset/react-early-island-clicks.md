---
'@ecopages/react': patch
'@ecopages/core': patch
---

Clicks made on a React island before its script has run are no longer lost. A small inline script records them, only on pages with a React island, and they run once the island hydrates, with or without a trigger. A click the browser already acted on, such as on a link, a submit button or a checkbox, is not run again.

If your site sends a `Content-Security-Policy` without `'unsafe-inline'` on pages that have no nonce, such as static ones, add `'sha256-0gE1uKvTU3iWwX5pK5tGN4+/CHmWG7x90uQfD16uZ/M='` to `script-src` to allow the script. Without it the browser reports the script and early clicks stay lost.
