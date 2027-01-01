---
'@ecopages/core': patch
---

Fixed lazy scripts of a Component that only a partial renders never loading. A partial now ships its triggers, and `applyPartial()` registers them until the next client navigation.
