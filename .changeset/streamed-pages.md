---
'@ecopages/core': minor
---

A Dynamic Page can set `stream: true` to send its layout and fallbacks first and its slow content as it becomes ready. An Integration supports it with the new `streamComponent` hook, and no released Integration does yet. `browser-router` and `react-router` request finished HTML, so a followed link shows no fallback.

`@ecopages/core/integration` exports the `RenderDelivery`, `StreamedRender` and `LateFrame` types the hook uses. `@ecopages/core/client` exports `FINISHED_HTML_HEADER`, which a custom client runtime sends when it fetches a page.
