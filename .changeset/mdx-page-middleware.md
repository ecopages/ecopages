---
'@ecopages/core': patch
---

A Page that declares `middleware` outside `eco.page()`, such as an MDX Page with `export const middleware` or `config.middleware`, fails the build and shows the error in `ecopages dev`. Before, the middleware was ignored, so a guard declared that way left the page open. Import the MDX content into an `eco.page()` Page that declares the middleware.
