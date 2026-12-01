---
'@ecopages/core': minor
---

Emit production Page modules and server files once, and publish the server entry alongside them. A Filesystem Page that cannot be loaded now fails `ecopages build` before the server entry is bundled, even with `--keep-going`; `--keep-going` still logs and skips a Page that loads but fails to render.
