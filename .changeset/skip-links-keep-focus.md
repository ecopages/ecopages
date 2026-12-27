---
'@ecopages/core': patch
'@ecopages/browser-router': patch
'@ecopages/react-router': patch
---

Links to a part of the same page, such as a "Skip to content" link, no longer load the page again. The reload could take the keyboard focus away from the element the link had just moved it to. Going back from such a link does not load the page either.
