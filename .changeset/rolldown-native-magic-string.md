---
'@ecopages/core': patch
'@ecopages/react': patch
---

Builds no longer print `Invalid input options` for `experimental.nativeMagicString`. Rolldown 1.4 removed the option and made native MagicString the default, so Ecopages no longer sets it and now requires `rolldown` 1.5.
