---
'@ecopages/core': patch
'@ecopages/file-system': patch
---

Fix full page reloads in `ecopages dev` that no edit called for: when a file was only cloned (as a Bun build does on macOS), when a Page sharing the edited module had been prefetched but never opened, and when a syntax error was fixed right after it appeared, which lost the state of the page.
