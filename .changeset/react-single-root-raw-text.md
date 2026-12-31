---
'@ecopages/react': patch
---

Stop counting tag-like text in a script, style or comment when React checks that a component renders one root element. A declared island with an inline script or JSON-LD that holds `</div>` no longer fails with "does not render one root element".
