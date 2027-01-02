---
'@ecopages/core': minor
---

Core applies root attributes, such as the Island Host markers, only to HTML with a single root element, and checks that itself. A Component that renders `<p>a</p><p>b</p>` is no longer stamped on its first element, and neither is a root followed by a comment, a `<script>` or a `<style>`. An element carries at most one Island Host, so a Component whose root is another Component's Island Host is not one itself, and editing it in dev reloads the page.

`canAttachAttributes` is removed from `ComponentRenderResult` and from the result of `streamComponent`. Delete the field from a custom Integration. The result passed to `finalizeIslandComponentRender` needs its `html`.
