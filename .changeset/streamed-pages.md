---
'@ecopages/core': minor
---

A Dynamic Page can set `stream: true` to send its layout and fallbacks first and its slow content as it becomes ready. An Integration supports it with the new `streamComponent` hook, and `@ecopages/kitajs`, `@ecopages/react` and `@ecopages/ecopages-jsx` do. `browser-router` and `react-router` request finished HTML, so a followed link shows no fallback. `ecopages dev` sends finished HTML too. See [Streaming](https://ecopages.app/docs/core/streaming).

`@ecopages/core/integration` exports the `RenderDelivery`, `StreamedRender` and `LateFrame` types the hook uses. `RenderDelivery.streams` says whether the document is sent while it renders, and core calls `LateFrame.onDropped` when it could not complete a frame and left it out. `@ecopages/core/client` exports `FINISHED_HTML_HEADER`, which a custom client runtime sends when it fetches a page.

Under a Content Security Policy that allows scripts by nonce, set `context.nonce` in middleware, or pass `nonce` to `ctx.render()` or `ctx.renderPartial()`. Core puts it on its inline scripts and gives it to `streamComponent` and `documentContributions`. A nonce on a Page whose HTML is stored is an error. `ctx.json()` and `ctx.html()` take the new `ResponseOptions` type.
