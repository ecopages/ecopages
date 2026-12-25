---
'@ecopages/file-system': patch
---

`add()` of a file watcher reports a file that is modified after the call and before the watcher has indexed it. In development, an edit to a linked workspace package right after its first page load could be missed. `add(paths, modifiedSince)` takes an earlier time, for a caller that read the files before.

Neither `add()` nor the `modifiedSince` option reports a file dated in the future, which could restart the dev server again and again.
