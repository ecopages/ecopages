---
'@ecopages/react': patch
---

Stop wrapping the Foreign Subtrees of a React tree that never hydrates in `<eco-foreign-subtree>`: a view returned by `ctx.renderPartial()`, and a React Layout around another Integration's Page. A `<tr>` or `<option>` now stays in its table or select.
