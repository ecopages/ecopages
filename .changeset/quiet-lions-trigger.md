---
'@ecopages/core': patch
---

Fixed lazy scripts loading on another Component's trigger, or never, when two triggers share a script or a kind. Each trigger now loads its own scripts.
