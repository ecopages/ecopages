---
'@ecopages/core': patch
---

In `ecopages dev`, a request no longer waits indefinitely while repeated package installs keep restarting the vendor build. After 5 seconds the request is refused, and the page reloads once the installs settle. A page rendered while an install moved the HMR client is also refused instead of loading the old client.
