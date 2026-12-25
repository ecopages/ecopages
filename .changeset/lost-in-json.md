---
'@ecopages/core': minor
---

`findLostInJson(value, path)` in `@ecopages/core/integration` finds the first value JSON would drop or change, such as a `Date` or a function, and returns what it is and where, so an Integration can refuse props the browser would not get as the server had them.
