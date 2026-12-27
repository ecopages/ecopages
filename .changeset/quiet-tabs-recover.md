---
'@ecopages/core': patch
---

Fix a page in development that stayed without updates when the dev server restarted right after sending it, such as when you reload as you save a file that restarts the server. The page now reloads once the server is back. Under a Content Security Policy from the app's `headers` config, one that limits scripts without naming a nonce for them, or one in a `<meta>` of a document without a `<head>`, the page loads the recovery script from the server instead, and stays without updates if the server is gone before it asks.
