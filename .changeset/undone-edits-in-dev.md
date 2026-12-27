---
'@ecopages/core': patch
---

In development, undoing an edit to a `'use client'` file, or restoring it after an error, renders the restored file. The server kept the edited version until the file got new content.
