---
'@ecopages/core': patch
---

Fail a development `ctx.renderPartial()` that renders a Component its graph did not collect, with the error a Page render gives, instead of sending the fragment without that Component's stylesheets and scripts.
