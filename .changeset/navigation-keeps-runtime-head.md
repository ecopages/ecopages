---
'@ecopages/browser-router': patch
'@ecopages/react-router': patch
---

A client navigation keeps the head elements a script inserted at runtime, such as the styles of a CSS-in-JS library or a resource React 19 hoisted, and removes only the elements the previous page's server render put there. Before, it removed every head element the next page lacked, so a library that caches what it inserted left the next page unstyled. browser-router also honours its `persistAttribute` in head updates that another runtime applies on its page, such as the refetch after a hot update.
