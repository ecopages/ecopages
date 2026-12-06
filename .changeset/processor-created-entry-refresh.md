---
'@ecopages/core': patch
---

In `ecopages dev`, a content collection entry created while a page that lists the collection is open now updates that page without a full reload, whatever the entry's extension or folder. Before, a `.md` or `.json` entry reloaded the page, and the update of other entries depended on which HMR strategy their extension matched.
