---
'@ecopages/ecopages-jsx': patch
---

The ids that Radiant's `createRenderId()` gives in a Page, its Layout and the Html template are the same each time a URL renders, so a rebuild without changes writes the same HTML. Before, only a Page with `stream: true` had this.
