---
'@ecopages/core': minor
---

A renderer can put any value in the tree in place of a Component of another Integration: the `value` of a `resolved` `ForeignChildInterceptionResult` is now `unknown` instead of `string`. If your Integration reads it as text, check its type first.
