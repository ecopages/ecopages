---
'@ecopages/kitajs': patch
---

**Breaking:** a finished Kita render, also in `ecopages build`, now has the 10-second time limit of Ecopages for content outside every boundary, and fails when it passes, instead of waiting until the client leaves. To migrate, put `AutoSuspense` around content that can be slower, and note that a boundary still pending at the limit keeps its fallback.
