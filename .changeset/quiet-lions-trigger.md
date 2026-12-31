---
'@ecopages/core': patch
---

Fixed lazy scripts loading on another Component's trigger, or never, when two triggers of one Component share a kind, or two Components in one file share a script. Each trigger now loads its own scripts.
