---
'@ecopages/core': patch
'@ecopages/lit': patch
'@ecopages/react': patch
---

A Page can throw a `Response`, such as a redirect, while it renders. It answered with a 500 before. A static build that meets one says to set `cache: 'dynamic'`.

A cached Page that starts to redirect or answer with a 4xx no longer keeps its old HTML: the next revalidation removes it.

The React renderer no longer logs an error that fails the whole render, which core logs or answers.
