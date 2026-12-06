---
'@ecopages/core': patch
---

An HTML Page with an inline `<style>` no longer reads the disk on every render to identify the style: the Page records the style's identity when it loads. In a measured render of a Page with two inline styles in `ecopages dev`, the render took about a tenth of the time it took before.
