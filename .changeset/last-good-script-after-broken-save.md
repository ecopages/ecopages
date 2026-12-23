---
'@ecopages/core': patch
---

In `ecopages dev`, a page loaded while a script or a module it imports does not compile runs the last version that compiled, with its other imports up to date, and shows the error until it is fixed. Before, the script could fail to load, so its component did not respond until another reload, and an update of another file could hide the error. An import of a file that does not exist counts as such an error, where the browser used to get the import as written, and so does one of a stylesheet that was deleted. The error leaves the page with the save that fixes it, also when that save changes nothing for the browser. A page that is still on an earlier version when it runs an `import()` reloads, where the import used to fail.
