---
'@ecopages/react': patch
---

Keep what the visitor filled in when a React Page fails in the browser, such as when a lazy chunk is gone after a new deployment. The server HTML that then replaces the page had empty fields. This covers inputs, checkboxes, selects, files and text areas, in a form or not, and not a `contenteditable` element. When the page added or removed fields or forms with the same name, those fields stay empty, since their old place is not certain.
