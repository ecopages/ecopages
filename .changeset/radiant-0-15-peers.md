---
'@ecopages/dev-toolbar': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/image-processor': minor
---

`@ecopages/ecopages-jsx` now requires `@ecopages/jsx` and `@ecopages/radiant` `^0.15.0` as peer dependencies, `@ecopages/dev-toolbar` depends on them at `^0.15.0`, and `@ecopages/image-processor` accepts `@ecopages/jsx` `^0.15.0` as its optional peer, up from 0.11. Upgrade `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` to 0.15, and `@ecopages/radiant-ui` and `@ecopages/radiant-themes` to 0.8, with this release. Radiant 0.14 reads an `@agentTool` config as plain values: a function for `inputSchema` or `outputSchema`, a getter or promise for `parse`, and a getter on any other field no longer work, so write the JSON Schema at build time and validate on the server.

Radiant UI 0.8 and Radiant Themes 0.8 change forms and themes. A Number Field is a native `<input type="number">`: write its `name` on the field and its `value` on the input (or on the default view), and drop `defaultValue`, `locale` and the other removed props. A control owns its name and disabled state, so `RuiField` no longer takes them, and a checkbox group takes the `name` for its checkboxes. Themes follow the system's `color-scheme` unless `.dark` or `.light` sets it, so a light-only site sets `color-scheme: light`, and a theme switch that only removed `.dark` must add `.light`. See the `@ecopages/radiant` 0.15 and `@ecopages/radiant-ui` 0.8 changelogs for the rest.
