---
'@ecopages/core': patch
---

Stop building an unused island module for a Layout of another Integration, such as a React Layout around a Kita Page. Islands declared inside that Layout still hydrate.
