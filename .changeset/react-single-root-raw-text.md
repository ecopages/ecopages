---
'@ecopages/react': patch
---

Stop counting tag-like text in a script, style or comment when React checks that a component renders one root element. A declared Island with an inline script or JSON-LD that holds `</div>` no longer fails with "does not render one root element", and an implicit Island with such content now gets its Island Host and hydrates instead of staying static HTML.
