---
'@ecopages/core': patch
---

Add `followRenderSignal()` to `@ecopages/core/integration`, which gives an Integration one `AbortSignal` for a render: it aborts when the client leaves or the render passes its time limit. `waitForContent()` uses it, and accepts the delivery's `clientSignal`.
