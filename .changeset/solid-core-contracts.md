---
'@ecopages/core': patch
---

Let a renderer put any value in the tree in place of a Component of another Integration: the `value` of a `resolved` `ForeignChildInterceptionResult` is now `unknown` instead of `string`. Code that reads it as text has to check its type. The Foreign Boundary rewrite writes plain export names in its imports where it wrote quoted ones, since Solid's compiler reprints quoted ones as invalid code. A production start leaves `@solidjs/compiler` out, as it does other build tools.
