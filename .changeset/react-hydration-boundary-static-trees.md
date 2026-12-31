---
'@ecopages/react': patch
---

Stop wrapping the Foreign Children of a React tree that never hydrates in `<eco-foreign-subtree>`: a `partial` view, and a React Layout around another Integration's Page. A `<tr>` or `<option>` now stays in its table or select.
