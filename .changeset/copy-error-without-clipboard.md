---
'@ecopages/core': patch
---

**Copy error** on the built-in development error page also works when the browser denies clipboard access. It tries the browser's copy command first. If that fails too, it selects the stack, or the message of an error with no stack, for you to copy with the keyboard, and says so.
