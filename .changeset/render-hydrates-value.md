---
'@ecopages/core': patch
---

Pass whether the browser hydrates a render as `hydrates` on `ComponentRenderInput`, and add the `hydratesPages` renderer hook. A custom Integration that hydrates its Pages sets `hydratesPages: true` to get `hydrates: true` for its Pages and its own Layouts of those Pages.
