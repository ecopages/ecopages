---
'@ecopages/core': patch
---

Connect an open page to a restarted dev server sooner. The page waited 1 second before its first try, then 2, 4 and more, so an edit that restarts the server showed up to several seconds after the server was back. It now waits a quarter of the time the server has been away, at most 5 seconds. It also no longer gives up after ten tries, so a page left open recovers whenever the server returns.
